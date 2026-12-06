import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { assertEditionBundlesResolve } from '../src/manifest.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-bundles-resolve-'))
  roots.push(root)
  return root
}

/**
 * A distribution whose better-sidebar dependency is an npm alias installed under the
 * unscoped directory `dsh-better-sidebar`, with one bundle row whose spelling is the
 * parameter. The official `dsh-web-app` and the `@sparkelf/dsh-plus` anchor resolve from
 * the runtime closure and the profile anchor rather than the edition dependencies.
 * @param row - the better-sidebar bundle row spelling to project.
 * @returns the distribution directory.
 */
function distribution(row: string): string {
  const directory = join(scratch(), 'distribution')
  mkdirSync(directory, { recursive: true })
  const bundles = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@sparkelf/dsh-plus', row]
  writeFileSync(join(directory, 'package.json'), JSON.stringify({
    name: '@sparkelf/dsh-plus',
    version: '1.0.0',
    dshPlus: {
      compatibility: { dsh: '>=0.2.2-alpha.2' },
      runtime: { version: '0.2.2-alpha.2' },
      omission: { package: '@sparkelf/dsh-omitted', version: '0.2.1-alpha.48' },
      profile: {
        bundles,
        compatibility: [],
        dependencies: { 'dsh-better-sidebar': 'npm:@sparkelf/dsh-better-sidebar@0.30.1-sparkelf.25' },
        allowBuilds: {},
      },
      patchSet: {
        formatVersion: 1,
        entries: [
          { id: 'base', dsh: '>=0.2.2-alpha.2', file: './patches/base.patch', retireWhen: 'never', target: { kind: 'dsh-source', packages: ['@deepseek-ai/dsh-base'], paths: ['packages/bundle/base/'] } },
        ],
      },
      editions: {
        personal: { label: '个人版', profile: 'plus', bundles, packages: ['dsh-better-sidebar'], omit: [] },
      },
    },
  }))
  return directory
}

describe('assertEditionBundlesResolve', () => {
  it('passes when the bundle row uses the alias directory and exempts runtime-closure rows', () => {
    // dsh-web-app (official runtime closure) and @sparkelf/dsh-plus (the profile anchor)
    // are not edition dependency keys, yet resolve; the alias row matches its key.
    expect(() => assertEditionBundlesResolve(distribution('dsh-better-sidebar'))).not.toThrow()
  })

  it('refuses a bundle row that names the scoped build instead of its alias directory', () => {
    // The #553 defect: the row names @sparkelf/dsh-better-sidebar while the install
    // directory is dsh-better-sidebar, so the loader would skip the row silently.
    expect(() => assertEditionBundlesResolve(distribution('@sparkelf/dsh-better-sidebar')))
      .toThrow(/mounts bundle @sparkelf\/dsh-better-sidebar/u)
    expect(() => assertEditionBundlesResolve(distribution('@sparkelf/dsh-better-sidebar')))
      .toThrow(/the alias directory is dsh-better-sidebar/u)
  })
})
