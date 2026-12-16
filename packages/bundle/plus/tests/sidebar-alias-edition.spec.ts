/**
 * Edition bundle spelling for the sidebar package.
 *
 * Shipped profiles install the real scoped package name (`@sparkelf/dsh-better-sidebar`) under its
 * own dependency key. The client module system requires that key to equal the manifest name, so
 * the bundle row must use the same real name; an alias row would leave the client half out of the
 * boot graph and strand `dsh-video-preview` on its `betterSidebar` service.
 *
 * `projectEdition` still maps older distributions whose dependency table keeps the unscoped
 * `dsh-better-sidebar` npm alias, proven by the synthetic projection test. Existing profiles that
 * still carry the legacy alias dependency lose it when the distribution owns the real package.
 */

import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureProfile, type StandalonePaths } from '../src/profile.ts'
import { projectEdition, readDistributionFacts } from '../src/manifest.ts'

const DISTRIBUTION = fileURLToPath(new URL('..', import.meta.url))
const SIDEBAR_ALIAS = 'dsh-better-sidebar'
const SIDEBAR_REAL = '@sparkelf/dsh-better-sidebar'
const PATROL = '@sparkelf/dsh-system-patrol'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** Materialize one edition's profile manifest without installing its tree. */
function project(editionId: string): { dependencies: Record<string, string>; bundles: string[] } {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-sidebar-projection-'))
  roots.push(root)
  const profileDirectory = join(root, 'profile')
  const paths: StandalonePaths = {
    home: root,
    profileName: 'plus',
    omittedPackages: {},
    profileDirectory,
    distributionDirectory: DISTRIBUTION,
  }
  expect(ensureProfile(paths, editionId, [], true)).toBe(true)
  const manifest = JSON.parse(readFileSync(join(profileDirectory, 'package.json'), 'utf8')) as {
    dependencies: Record<string, string>
    dsh: { profile: { bundles: string[] } }
  }
  return { dependencies: manifest.dependencies, bundles: manifest.dsh.profile.bundles }
}

/** A distribution whose edition names the real package while the install key is an alias. */
function aliasedDistribution(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-sidebar-alias-'))
  roots.push(root)
  const directory = join(root, 'distribution')
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'package.json'), JSON.stringify({
    name: '@sparkelf/dsh-plus',
    version: '1.0.0',
    dshPlus: {
      compatibility: { dsh: '>=0.2.3-alpha.4' },
      runtime: { version: '0.2.3-alpha.4' },
      omission: { package: '@sparkelf/dsh-omitted', version: '0.2.1-alpha.48' },
      profile: {
        bundles: ['@deepseek-ai/dsh-base', SIDEBAR_ALIAS],
        dependencies: { [SIDEBAR_ALIAS]: 'npm:' + SIDEBAR_REAL + '@0.33.0-sparkelf.2' },
        allowBuilds: {},
      },
      patchSet: {
        formatVersion: 1,
        entries: [
          { id: 'base', target: { kind: 'dsh-source', packages: ['@deepseek-ai/dsh-base'] } },
        ],
      },
      editions: {
        personal: {
          label: '个人版',
          profile: 'plus',
          bundles: ['@deepseek-ai/dsh-base', SIDEBAR_REAL],
          packages: [SIDEBAR_REAL],
          omit: [],
        },
      },
    },
  }))
  return directory
}

describe('shipped edition bundle spelling', () => {
  it.each(['personal', 'team', 'intranet-team', 'police'])('%s mounts the sidebar under its real package name', (editionId) => {
    const { dependencies, bundles } = project(editionId)
    expect(bundles).toContain(SIDEBAR_REAL)
    expect(bundles).not.toContain(SIDEBAR_ALIAS)
    expect(dependencies[SIDEBAR_REAL]).toBe('^0.35.2-sparkelf.1')
    expect(dependencies[SIDEBAR_ALIAS]).toBeUndefined()
  })

  it('drops the legacy unscoped alias dependency from an existing profile', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-plus-sidebar-migration-'))
    roots.push(root)
    const profileDirectory = join(root, 'profile')
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(join(profileDirectory, 'package.json'), JSON.stringify({
      name: 'dsh-profile-plus',
      private: true,
      type: 'module',
      dependencies: {
        '@deepseek-ai/dsh-base': '0.3.0-rc.2',
        [SIDEBAR_ALIAS]: 'npm:' + SIDEBAR_REAL + '@0.35.1-sparkelf.1',
      },
      dsh: { profile: { bundles: [SIDEBAR_ALIAS] } },
    }))
    const paths: StandalonePaths = {
      home: root,
      profileName: 'plus',
      omittedPackages: {},
      profileDirectory,
      distributionDirectory: DISTRIBUTION,
    }
    expect(ensureProfile(paths, 'personal', [], true)).toBe(false)
    const manifest = JSON.parse(readFileSync(join(profileDirectory, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }
    expect(manifest.dependencies[SIDEBAR_ALIAS]).toBeUndefined()
    expect(manifest.dependencies[SIDEBAR_REAL]).toBe('^0.35.2-sparkelf.1')
  })

  it('personal mounts the system patrol the guardian profile layer configures', () => {
    const { dependencies, bundles } = project('personal')
    expect(bundles).toContain(PATROL)
    expect(dependencies[PATROL]).toBe('^0.1.0')
  })
})

describe('projectEdition follows the redirect alias for bundles', () => {
  it('spells a real-named edition bundle with its install key', () => {
    const facts = readDistributionFacts(aliasedDistribution())
    const projection = projectEdition(facts, 'personal')
    expect(projection.bundles).toContain(SIDEBAR_ALIAS)
    expect(projection.bundles).not.toContain(SIDEBAR_REAL)
    expect(projection.dependencies[SIDEBAR_ALIAS]).toBe('npm:' + SIDEBAR_REAL + '@0.33.0-sparkelf.2')
  })
})
