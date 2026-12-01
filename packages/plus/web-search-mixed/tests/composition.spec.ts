/**
 * Real Loader composition of the web seam, the mixed provider, and two scripted delegate
 * backends: the profile's `searchProvider` pin routes each search through the mixed
 * provider, and a delegate failing or unregistering changes the next search without a
 * remount.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Include from '@deepseek-ai/cordis-plugin-include'
import Loader, { type ModuleLoaderV2 } from '@deepseek-ai/cordis-plugin-loader'
import WebRuntime, { WebError, type WebSearchProvider } from '@deepseek-ai/dsh-web'
import * as mixedPlugin from '@sparkelf/dsh-web-search-mixed'
import { MIXED_PROVIDER_ID } from '@sparkelf/dsh-web-search-mixed'
import { profileComposition } from '../../../settings/settings/tests/profile-composition.ts'

const cleanup: Array<() => Promise<unknown>> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()!()
  vi.unstubAllEnvs()
})

/** The scripted delegate state one boot owns. */
interface DelegateState {
  primaryFails: boolean
  disposePrimary: (() => void) | undefined
}

/** A function plugin registering one scripted search provider under `id`. */
function stubBackend(id: string, marker: string, state: DelegateState, role: 'primary' | 'fallback') {
  return {
    name: `web-search-stub-${role}`,
    inject: ['web'],
    apply(ctx: Context): void {
      const provider: WebSearchProvider = {
        id,
        available: () => true,
        search: () => {
          if (role === 'primary' && state.primaryFails) {
            return Promise.reject(new WebError('stub primary down', 'WEB_PROVIDER_ERROR'))
          }
          return Promise.resolve({ content: marker, sources: [{ url: `https://${role}.test` }], truncated: false })
        },
      }
      const dispose = ctx.web.registerSearchProvider(provider)
      if (role === 'primary') state.disposePrimary = dispose
    },
  }
}

/** Boot the profile through the Loader with the seam, the mixed provider, and both stubs. */
async function boot() {
  const home = await mkdtemp(join(tmpdir(), 'dsh-web-mixed-'))
  cleanup.push(() => rm(home, { recursive: true, force: true }))
  vi.stubEnv('DSH_HOME', home)
  const ctx = new Context()
  cleanup.push(() => ctx.fiber.dispose())
  const state: DelegateState = { primaryFails: false, disposePrimary: undefined }
  const modules = new Map<string, { module: unknown; config?: object }>([
    ['@deepseek-ai/dsh-web', { module: WebRuntime, config: { searchProvider: MIXED_PROVIDER_ID } }],
    ['@sparkelf/dsh-web-search-mixed', { module: mixedPlugin }],
    ['@test/dsh-web-search-stub-primary', { module: stubBackend('anysearch', 'primary', state, 'primary') }],
    ['@test/dsh-web-search-stub-fallback', { module: stubBackend('deepseek-search-api', 'fallback', state, 'fallback') }],
  ])
  await writeFile(join(home, 'cordis.yml'), JSON.stringify(
    [...modules].map(([name, { config }]) => ({ name, ...config === undefined ? {} : { config } })),
  ))
  // The importer supplies source modules while Loader still owns configuration and effects.
  for (const name of modules.keys()) {
    const directory = join(home, 'node_modules', name)
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, 'package.json'), JSON.stringify({ name, version: '0.1.0', type: 'module' }))
  }
  ctx.baseUrl = pathToFileURL(home).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  ctx.loader.internal = {
    version: 'v2',
    import: (specifier: string) => {
      const found = modules.get(specifier)
      if (found === undefined) throw new Error(`unexpected module ${specifier}`)
      return Promise.resolve(found.module)
    },
    loadCache: new Map(),
    register(): never { throw new Error('unexpected module hook registration') },
    getOrCreateModuleJob(): never { throw new Error('unexpected module job creation') },
    resolveSync(): never { throw new Error('unexpected synchronous module resolution') },
    load(): never { throw new Error('unexpected module load') },
  } satisfies ModuleLoaderV2
  await profileComposition(ctx, home, join(home, 'cordis.yml'))
  return { ctx, state }
}

describe('web-search-mixed real Loader composition', () => {
  it('serves the pinned mixed provider with the primary backend', async () => {
    const { ctx } = await boot()
    expect(ctx.web.listProviders().search.map(provider => provider.id)).toEqual(
      expect.arrayContaining([MIXED_PROVIDER_ID, 'anysearch', 'deepseek-search-api']),
    )
    await expect(ctx.web.search({ query: 'q' })).resolves.toMatchObject({
      content: 'primary',
      sources: [{ url: 'https://primary.test' }],
    })
  })

  it('routes the next search to the fallback after the primary starts failing', async () => {
    const { ctx, state } = await boot()
    await expect(ctx.web.search({ query: 'q' })).resolves.toMatchObject({ content: 'primary' })
    state.primaryFails = true
    await expect(ctx.web.search({ query: 'q' })).resolves.toMatchObject({ content: 'fallback' })
  })

  it('routes the next search to the fallback after the primary registration is disposed', async () => {
    const { ctx, state } = await boot()
    await expect(ctx.web.search({ query: 'q' })).resolves.toMatchObject({ content: 'primary' })
    state.disposePrimary!()
    expect(ctx.web.getSearchProvider('anysearch')).toBeUndefined()
    await expect(ctx.web.search({ query: 'q' })).resolves.toMatchObject({ content: 'fallback' })
  })
})
