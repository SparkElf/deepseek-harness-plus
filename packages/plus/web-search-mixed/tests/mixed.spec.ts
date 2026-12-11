/** Fallback routing behavior of the mixed search provider over the real web seam. */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import WebRuntime, { WebError, type WebSearchProvider, type WebSearchRequest, type WebSearchResult } from '@deepseek-ai/dsh-web'
import * as mixedPlugin from '@sparkelf/dsh-web-search-mixed'
import { MIXED_PROVIDER_ID, MixedSearchProvider } from '@sparkelf/dsh-web-search-mixed'

/** The scripted behavior of one delegate provider. */
interface DelegateBehavior {
  available?: boolean
  ready?: boolean
  search?: (request: WebSearchRequest, signal?: AbortSignal) => Promise<WebSearchResult>
}

/** A scripted search provider whose calls are recorded. */
function delegate(id: string, behavior: DelegateBehavior): WebSearchProvider & { calls: WebSearchRequest[] } {
  const calls: WebSearchRequest[] = []
  return {
    id,
    calls,
    available: () => behavior.available ?? true,
    ...behavior.ready === undefined ? {} : { ready: () => Promise.resolve(behavior.ready!) },
    search: (request, signal) => {
      calls.push(request)
      return (behavior.search ?? (() => Promise.resolve(result(id))))(request, signal)
    },
  }
}

function result(marker: string, sources: WebSearchResult['sources'] = []): WebSearchResult {
  return { content: marker, sources, truncated: false }
}

const failure = (code = 'WEB_PROVIDER_ERROR'): Promise<never> => Promise.reject(new WebError('delegate failed', code))

/** Mount the seam selecting the mixed provider, then the mixed plugin itself. */
async function mount(pluginConfig: { primaryId?: string; fallbackId?: string } = {}) {
  const ctx = new Context()
  await ctx.plugin(WebRuntime, { searchProvider: MIXED_PROVIDER_ID })
  const fiber = await ctx.plugin(mixedPlugin, pluginConfig)
  return { ctx, web: ctx.web, fiber }
}

describe('mixed search routing', () => {
  it('runs the primary when it is registered and usable, without asking the fallback', async () => {
    const { web } = await mount()
    const primary = delegate('anysearch', { search: () => Promise.resolve(result('primary')) })
    const fallback = delegate('deepseek-search-api', {})
    web.registerSearchProvider(primary)
    web.registerSearchProvider(fallback)
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'primary' })
    expect(primary.calls).toHaveLength(1)
    expect(fallback.calls).toHaveLength(0)
  })

  it('falls back when the primary search fails', async () => {
    const { web } = await mount()
    web.registerSearchProvider(delegate('anysearch', { search: () => failure() }))
    web.registerSearchProvider(delegate('deepseek-search-api', { search: () => Promise.resolve(result('fallback')) }))
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'fallback' })
  })

  it('reports the primary failure to the owner before the fallback attempt', async () => {
    const reported: unknown[] = []
    const primaryError = new WebError('anysearch down', 'WEB_PROVIDER_ERROR')
    const registry = new Map<string, WebSearchProvider>([
      ['anysearch', delegate('anysearch', { search: () => Promise.reject(primaryError) })],
      ['deepseek-search-api', delegate('deepseek-search-api', { search: () => Promise.resolve(result('fallback')) })],
    ])
    const provider = new MixedSearchProvider(
      id => registry.get(id),
      () => ({ primaryId: 'anysearch', fallbackId: 'deepseek-search-api' }),
      (error) => { reported.push(error) },
    )
    await expect(provider.search({ query: 'q' })).resolves.toMatchObject({ content: 'fallback' })
    expect(reported).toEqual([primaryError])
  })

  it('falls back when the primary is not registered', async () => {
    const { web } = await mount()
    web.registerSearchProvider(delegate('deepseek-search-api', { search: () => Promise.resolve(result('fallback')) }))
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'fallback' })
  })

  it('falls back without calling an unavailable primary', async () => {
    const { web } = await mount()
    const primary = delegate('anysearch', { available: false })
    web.registerSearchProvider(primary)
    web.registerSearchProvider(delegate('deepseek-search-api', { search: () => Promise.resolve(result('fallback')) }))
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'fallback' })
    expect(primary.calls).toHaveLength(0)
  })

  it('propagates the fallback error when both delegates fail', async () => {
    const { web } = await mount()
    web.registerSearchProvider(delegate('anysearch', { search: () => failure() }))
    web.registerSearchProvider(delegate('deepseek-search-api', { search: () => failure('WEB_PROVIDER_ERROR') }))
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })

  it('throws WEB_PROVIDER_UNAVAILABLE with the primary failure as cause when no fallback can run', async () => {
    const { web } = await mount()
    const primaryError = new WebError('anysearch down', 'WEB_PROVIDER_ERROR')
    web.registerSearchProvider(delegate('anysearch', { search: () => Promise.reject(primaryError) }))
    try {
      await web.search({ query: 'q' })
      throw new Error('expected the search to reject')
    } catch (error) {
      expect(error).toBeInstanceOf(WebError)
      expect((error as WebError).code).toBe('WEB_PROVIDER_UNAVAILABLE')
      expect((error as WebError).cause).toBe(primaryError)
    }
  })

  it('reports the configured provider as unavailable when neither delegate is registered', async () => {
    const { web } = await mount()
    // With no usable delegate the mixed provider answers available() false, so the seam's
    // selection fails before search() runs.
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_CONFIGURED_UNAVAILABLE' }))
  })

  it('does not retry a cancelled search on the fallback', async () => {
    const { web } = await mount()
    const controller = new AbortController()
    const fallback = delegate('deepseek-search-api', {})
    web.registerSearchProvider(delegate('anysearch', {
      search: (_request, signal) => {
        controller.abort()
        return Promise.reject(new WebError('aborted', 'WEB_ABORTED', { cause: signal?.reason }))
      },
    }))
    web.registerSearchProvider(fallback)
    await expect(web.search({ query: 'q' }, controller.signal)).rejects.toThrow(expect.objectContaining({ code: 'WEB_ABORTED' }))
    expect(fallback.calls).toHaveLength(0)
  })

  it('propagates a non-WebError failure without fallback once the signal is aborted', async () => {
    const { web } = await mount()
    const controller = new AbortController()
    const fallback = delegate('deepseek-search-api', {})
    web.registerSearchProvider(delegate('anysearch', {
      search: () => {
        controller.abort()
        return Promise.reject(new Error('socket closed'))
      },
    }))
    web.registerSearchProvider(fallback)
    await expect(web.search({ query: 'q' }, controller.signal)).rejects.toThrow('socket closed')
    expect(fallback.calls).toHaveLength(0)
  })

  it('does not fall back on WEB_ABORTED even without an aborted signal', async () => {
    const { web } = await mount()
    const fallback = delegate('deepseek-search-api', {})
    web.registerSearchProvider(delegate('anysearch', { search: () => failure('WEB_ABORTED') }))
    web.registerSearchProvider(fallback)
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_ABORTED' }))
    expect(fallback.calls).toHaveLength(0)
  })

  it('does not retry the same provider when both ids name it', async () => {
    const { web } = await mount({ fallbackId: 'anysearch' })
    const primary = delegate('anysearch', { search: () => failure() })
    web.registerSearchProvider(primary)
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_UNAVAILABLE' }))
    expect(primary.calls).toHaveLength(1)
  })

  it('honors configured delegate ids', async () => {
    const { web } = await mount({ primaryId: 'first', fallbackId: 'second' })
    web.registerSearchProvider(delegate('first', { search: () => failure() }))
    web.registerSearchProvider(delegate('second', { search: () => Promise.resolve(result('second')) }))
    web.registerSearchProvider(delegate('anysearch', {}))
    await expect(web.search({ query: 'q' })).resolves.toMatchObject({ content: 'second' })
  })

  it('forwards the request and signal to the serving delegate and lets the seam cap sources', async () => {
    const { web } = await mount()
    const seen: (AbortSignal | undefined)[] = []
    web.registerSearchProvider(delegate('anysearch', {
      search: (_request, signal) => {
        seen.push(signal)
        return Promise.resolve(result('primary', [{ url: 'https://1' }, { url: 'https://2' }, { url: 'https://3' }]))
      },
    }))
    const controller = new AbortController()
    const capped = await web.search({ query: 'q', maxResults: 2 }, controller.signal)
    expect(capped.sources).toHaveLength(2)
    expect(capped.truncated).toBe(true)
    expect(seen[0]).toBe(controller.signal)
  })
})

describe('mixed availability and readiness', () => {
  it('is usable when either delegate is usable', async () => {
    const { web } = await mount()
    const mixed = web.getSearchProvider(MIXED_PROVIDER_ID)!
    expect(mixed.available()).toBe(false)
    const dispose = web.registerSearchProvider(delegate('anysearch', { available: false }))
    expect(mixed.available()).toBe(false)
    web.registerSearchProvider(delegate('deepseek-search-api', {}))
    expect(mixed.available()).toBe(true)
    dispose()
    expect(mixed.available()).toBe(true)
  })

  it('answers ready from the primary without asking the fallback', async () => {
    const { web } = await mount()
    const fallback = delegate('deepseek-search-api', { ready: false })
    web.registerSearchProvider(delegate('anysearch', { ready: true }))
    web.registerSearchProvider(fallback)
    await expect(web.searchReady('deepseek-official')).resolves.toBe(true)
  })

  it('asks the fallback when the primary is not ready', async () => {
    const { web } = await mount()
    web.registerSearchProvider(delegate('anysearch', { ready: false }))
    web.registerSearchProvider(delegate('deepseek-search-api', { ready: true }))
    await expect(web.searchReady('deepseek-official')).resolves.toBe(true)
  })

  it('answers false when no usable delegate can authenticate', async () => {
    const { web } = await mount()
    web.registerSearchProvider(delegate('anysearch', { available: false }))
    web.registerSearchProvider(delegate('deepseek-search-api', { ready: false }))
    await expect(web.searchReady('deepseek-official')).resolves.toBe(false)
  })

  it('treats a delegate without ready() as ready', async () => {
    const { web } = await mount()
    web.registerSearchProvider(delegate('anysearch', {}))
    await expect(web.searchReady(undefined)).resolves.toBe(true)
  })
})

describe('mixed plugin lifecycle', () => {
  it('applies a changed delegate id to the next search without remounting', async () => {
    const { liveConfig } = await import('../../../settings/settings/tests/live-config.ts')
    const ctx = new Context()
    try {
      await ctx.plugin(WebRuntime, { searchProvider: MIXED_PROVIDER_ID })
      const live = await liveConfig(ctx, mixedPlugin, {})
      ctx.web.registerSearchProvider(delegate('anysearch', { search: () => failure() }))
      ctx.web.registerSearchProvider(delegate('deepseek-search-api', { search: () => Promise.resolve(result('fallback')) }))
      ctx.web.registerSearchProvider(delegate('spare', { search: () => Promise.resolve(result('spare')) }))
      await expect(ctx.web.search({ query: 'q' })).resolves.toMatchObject({ content: 'fallback' })
      await live.update({ primaryId: 'spare' })
      await expect(ctx.web.search({ query: 'q' })).resolves.toMatchObject({ content: 'spare' })
    } finally { await ctx.fiber.dispose() }
  })

  it('unregisters the mixed provider when its fiber disposes (HMR safety)', async () => {
    const { web, fiber } = await mount()
    expect(web.getSearchProvider(MIXED_PROVIDER_ID)).toBeDefined()
    await fiber.dispose()
    expect(web.getSearchProvider(MIXED_PROVIDER_ID)).toBeUndefined()
    await expect(web.search({ query: 'q' })).rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_CONFIGURED_MISSING' }))
  })

  it('has no default export and keeps name/inject/Config through the real Loader unwrapExports', () => {
    expect('default' in mixedPlugin).toBe(false)
    const loader = Object.create(Loader.prototype) as Loader
    const unwrapped = loader.unwrapExports(mixedPlugin) as Record<string, unknown>
    expect(unwrapped).toBe(mixedPlugin)
    expect(unwrapped.name).toBe('web-search-mixed')
    expect(unwrapped.inject).toEqual(['web'])
    expect(typeof unwrapped.apply).toBe('function')
  })
})
