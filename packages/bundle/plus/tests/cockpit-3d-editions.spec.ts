/**
 * Bare-install projection of the shipped editions over the real distribution manifest.
 *
 * The cockpit 3D/2.5D skill pack must reach the personal, team, and intranet-team
 * editions through its own carrier (one bundled skill the skill center lists under
 * "Built-in"). The police edition is deliberately not mounted (literal scope: the
 * user named personal + team only; deferred). Asserting the materialized profile
 * manifest (dry run, no dependency tree) proves an install from the registry lands
 * that shape, not just that the edition lists name the package.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureProfile, readDistributionProfile, type StandalonePaths } from '../src/profile.ts'

const DISTRIBUTION = fileURLToPath(new URL('..', import.meta.url))
const COCKPIT = '@sparkelf/dsh-cockpit-3d-generator'
const MOUNTED = ['personal', 'team', 'intranet-team'] as const

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** Materialize one edition's profile manifest without installing its tree. */
function project(editionId: string): { dependencies: Record<string, string>; bundles: string[] } {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-cockpit-projection-'))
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

describe('cockpit-3d-generator edition projection', () => {
  const expectedVersion = readDistributionProfile(DISTRIBUTION).dependencies[COCKPIT]

  for (const id of MOUNTED) {
    it(`${id} installs the skill carrier at the pinned version and mounts it as a bundle`, () => {
      expect(expectedVersion).toBeTruthy()
      const { dependencies, bundles } = project(id)
      expect(dependencies[COCKPIT]).toBe(expectedVersion)
      expect(bundles).toContain(COCKPIT)
    })
  }

  it('declares the carrier in every mounted edition package list the projection reads', () => {
    const editions = readDistributionProfile(DISTRIBUTION).editions
    for (const id of MOUNTED) {
      expect(editions[id]?.packages, id).toContain(COCKPIT)
      expect(editions[id]?.bundles, id).toContain(COCKPIT)
    }
  })

  it('does not mount the carrier in the police edition (deferred, literal scope)', () => {
    const editions = readDistributionProfile(DISTRIBUTION).editions
    expect(editions.police?.bundles ?? []).not.toContain(COCKPIT)
    expect(editions.police?.packages ?? []).not.toContain(COCKPIT)
    const { dependencies, bundles } = project('police')
    expect(dependencies[COCKPIT]).toBeUndefined()
    expect(bundles).not.toContain(COCKPIT)
  })
})