import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { assertEditionBundlesResolve, projectEdition, readDistributionFacts } from '../src/manifest.ts'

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
        dependencies: { 'dsh-better-sidebar': 'npm:@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.1', '@deepseek-ai/dsh-web-app': '0.2.2-alpha.2' },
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
  it('passes when the bundle row uses the alias directory and the runtime-closure row is a reviewed dependency', () => {
    // dsh-web-app (official runtime closure) is a reviewed profile dependency so the registry
    // install actually installs it; @sparkelf/dsh-plus (the profile anchor) is exempt; the alias
    // row matches its key.
    expect(() => assertEditionBundlesResolve(distribution('dsh-better-sidebar'))).not.toThrow()
  })

  it('refuses an official runtime-closure bundle mounted without a reviewed dependency', () => {
    // The pre-existing blind spot: a blanket exemption for @deepseek-ai/dsh rows let dsh-web-app
    // mount while no dependency installed it, so a registry install asserted a missing bundle.
    // Removing dsh-web-app from the reviewed dependencies must now red the projection.
    const directory = distribution('dsh-better-sidebar')
    const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as { dshPlus: { profile: { dependencies: Record<string, string> } } }
    delete manifest.dshPlus.profile.dependencies['@deepseek-ai/dsh-web-app']
    writeFileSync(join(directory, 'package.json'), JSON.stringify(manifest))
    expect(() => assertEditionBundlesResolve(directory)).toThrow(/mounts bundle @deepseek-ai\/dsh-web-app/u)
  })

  it('normalizes a scoped build row to its alias install key', () => {
    // The #553 defect (the row names @sparkelf/dsh-better-sidebar while the install directory is
    // dsh-better-sidebar, so the loader skipped it) is fixed by #561: projectEdition follows the
    // alias install key, so the scoped row resolves rather than mounting nothing.
    expect(() => assertEditionBundlesResolve(distribution('@sparkelf/dsh-better-sidebar'))).not.toThrow()
  })

  it('refuses a bundle row that no projected dependency key or alias resolves', () => {
    // The safety net still catches a scoped row that no alias targets and no key spells: it is
    // neither a runtime-closure row nor the profile anchor, so it would mount nothing.
    expect(() => assertEditionBundlesResolve(distribution('@sparkelf/dsh-ghost')))
      .toThrow(/mounts bundle @sparkelf\/dsh-ghost/u)
    expect(() => assertEditionBundlesResolve(distribution('@sparkelf/dsh-ghost')))
      .toThrow(/not a projected dependency key/u)
  })
})

/**
 * A distribution with a police edition mounting one file-source bundle row.
 * @param source - the file: specifier for the cert-login row.
 * @param options - `{publicSources}` adds sources to the personal edition too.
 * @returns the distribution directory.
 */
function policeDistribution(source: string, options: { publicSources?: boolean } = {}): string {
  const directory = join(scratch(), 'distribution')
  mkdirSync(directory, { recursive: true })
  const bundles = ['@deepseek-ai/dsh-base', '@sparkelf/dsh-plus', 'dsh-better-sidebar']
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
        dependencies: { 'dsh-better-sidebar': 'npm:@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.1', '@deepseek-ai/dsh-web-app': '0.2.2-alpha.2' },
        allowBuilds: {},
      },
      patchSet: {
        formatVersion: 1,
        entries: [
          { id: 'base', dsh: '>=0.2.2-alpha.2', file: './patches/base.patch', retireWhen: 'never', target: { kind: 'dsh-source', packages: ['@deepseek-ai/dsh-base'], paths: ['packages/bundle/base/'] } },
        ],
      },
      editions: {
        personal: {
          label: '个人版', profile: 'plus', bundles, packages: ['dsh-better-sidebar'], omit: [],
          ...options.publicSources ? { sources: { 'dsh-better-sidebar': 'file:../private/sidebar' } } : {},
        },
        police: {
          label: '警官版', profile: 'plus',
          bundles: [...bundles, '@sparkelf/dsh-cert-login'],
          packages: ['dsh-better-sidebar'], omit: [],
          sources: { '@sparkelf/dsh-cert-login': source },
        },
      },
    },
  }))
  return directory
}

describe('police file-source edition', () => {
  const previousEnv = process.env.DSH_POLICE_BUILD
  afterEach(() => {
    if (previousEnv === undefined) delete process.env.DSH_POLICE_BUILD
    else process.env.DSH_POLICE_BUILD = previousEnv
  })

  it('public CI accepts the file: specifier form without resolving the private path', () => {
    delete process.env.DSH_POLICE_BUILD
    expect(() => assertEditionBundlesResolve(policeDistribution('file:../../../deepseek-harness-plus-police/packages/cert-login'))).not.toThrow()
  })

  it('refuses a non-file source specifier and a source that is not a bundle row', () => {
    expect(() => assertEditionBundlesResolve(policeDistribution('npm:@sparkelf/dsh-cert-login@1.0.0')))
      .toThrow(/must be a non-empty file: specifier/u)
    expect(() => assertEditionBundlesResolve(policeDistribution('file:')))
      .toThrow(/must be a non-empty file: specifier/u)
    const directory = policeDistribution('file:../private/cert-login')
    const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as { dshPlus: { editions: { police: { sources: Record<string, string> } } } }
    manifest.dshPlus.editions.police.sources = { '@sparkelf/dsh-ghost': 'file:../private/ghost' }
    writeFileSync(join(directory, 'package.json'), JSON.stringify(manifest))
    expect(() => assertEditionBundlesResolve(directory)).toThrow(/is not a bundle row/u)
  })

  it('refuses file: sources on a public edition', () => {
    expect(() => assertEditionBundlesResolve(policeDistribution('file:../private/cert-login', { publicSources: true })))
      .toThrow(/only the police edition may mount private-checkout packages/u)
  })

  it('the police build environment resolves the private path to a package', () => {
    process.env.DSH_POLICE_BUILD = '1'
    const directory = policeDistribution('file:../private/cert-login')
    expect(() => assertEditionBundlesResolve(directory)).toThrow(/does not resolve to a package/u)
    const privatePackage = join(directory, '..', 'private', 'cert-login')
    mkdirSync(privatePackage, { recursive: true })
    writeFileSync(join(privatePackage, 'package.json'), JSON.stringify({ name: '@sparkelf/dsh-cert-login', version: '0.0.1' }))
    expect(() => assertEditionBundlesResolve(directory)).not.toThrow()
  })

  it('projects the police file: dependency and bundle row, and keeps public editions clean', () => {
    const directory = policeDistribution('file:../private/cert-login')
    const facts = readDistributionFacts(directory)
    const police = projectEdition(facts, 'police')
    expect(police.dependencies['@sparkelf/dsh-cert-login']).toBe('file:../private/cert-login')
    expect(police.bundles).toContain('@sparkelf/dsh-cert-login')
    const personal = projectEdition(facts, 'personal')
    expect(personal.dependencies['@sparkelf/dsh-cert-login']).toBeUndefined()
    expect(personal.bundles).not.toContain('@sparkelf/dsh-cert-login')
  })
})

describe('official runtime closure override', () => {
  const realDistribution = resolve(import.meta.dirname, '..')
  it('pins a nested official package that would drift to a newer prerelease', () => {
    // Upstream publishes 0.3.0-rc.1 after 0.3.0-alpha.1; dsh-base's ^0.3.0-alpha.1 range
    // admits it, so a registry install drifts nested tool-bash/spill-policy to rc.1 and mixes
    // the tree. The closure override pins every official runtime package to runtimeVersion,
    // intercepting the drift; the republish aliases still win for patched packages.
    const facts = readDistributionFacts(realDistribution)
    const projection = projectEdition(facts, 'personal')
    expect(projection.overrides['@deepseek-ai/dsh-tool-bash']).toBe(facts.runtimeVersion)
    expect(projection.overrides['@deepseek-ai/dsh-spill-policy']).toBe(facts.runtimeVersion)
    expect(projection.overrides['@deepseek-ai/dsh-plan-mode']).toBe(facts.runtimeVersion)
    // A republished package keeps its npm alias override, not the plain official pin.
    const aliased = Object.entries(projection.overrides).filter(([, v]) => v.startsWith('npm:@sparkelf/'))
    expect(aliased.length).toBeGreaterThan(0)
  })
})
