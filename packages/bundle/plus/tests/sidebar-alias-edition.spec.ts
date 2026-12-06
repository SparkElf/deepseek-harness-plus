/**
 * Edition bundle spelling over a redirect-aliased install.
 *
 * A redirect installs the reviewed package under its official-name key (`dsh-better-sidebar`)
 * while the edition may name the real package (`@sparkelf/dsh-better-sidebar`). A bundle row
 * resolves from the profile's installed tree, so it must spell the install key; a real-name row
 * finds no directory, the boot skips the bundle, and nothing mounts the plugin. For the sidebar
 * that silence also strands `dsh-video-preview`, whose client half injects the `betterSidebar`
 * service the skipped bundle never provides, leaving a permanent "waiting for activation" banner.
 *
 * The materialized-profile assertions prove an install lands the resolvable spelling; the synthetic
 * projection assertion proves the seam follows the alias even when an edition names the real package.
 */

import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureProfile, type StandalonePaths } from '../src/profile.ts'
import { projectEdition, readDistributionFacts } from '../src/manifest.ts'

const DISTRIBUTION = fileURLToPath(new URL('..', import.meta.url))
const SIDEBAR_KEY = 'dsh-better-sidebar'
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
        bundles: ['@deepseek-ai/dsh-base', SIDEBAR_KEY],
        dependencies: { [SIDEBAR_KEY]: 'npm:' + SIDEBAR_REAL + '@0.30.1-sparkelf.25' },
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
  it.each(['personal', 'team'])('%s mounts the sidebar under its install key', (editionId) => {
    const { dependencies, bundles } = project(editionId)
    expect(bundles).toContain(SIDEBAR_KEY)
    expect(bundles).not.toContain(SIDEBAR_REAL)
    expect(dependencies[SIDEBAR_KEY]).toBe('npm:' + SIDEBAR_REAL + '@0.30.1-sparkelf.25')
  })

  it('personal mounts the system patrol the guardian profile layer configures', () => {
    const { dependencies, bundles } = project('personal')
    expect(bundles).toContain(PATROL)
    expect(dependencies[PATROL]).toBe('0.1.0')
  })
})

describe('projectEdition follows the redirect alias for bundles', () => {
  it('spells a real-named edition bundle with its install key', () => {
    const facts = readDistributionFacts(aliasedDistribution())
    const projection = projectEdition(facts, 'personal')
    expect(projection.bundles).toContain(SIDEBAR_KEY)
    expect(projection.bundles).not.toContain(SIDEBAR_REAL)
    expect(projection.dependencies[SIDEBAR_KEY]).toBe('npm:' + SIDEBAR_REAL + '@0.30.1-sparkelf.25')
  })
})
