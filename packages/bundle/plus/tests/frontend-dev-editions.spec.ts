/**
 * Bare-install projection of the shipped editions over the real distribution manifest.
 *
 * The frontend development skill pack must reach every edition through its own carrier:
 * three bundled skills (modern-web-guidance, extract-design-md, design-md-spec) that the
 * skill center lists under "Built-in". Asserting the materialized profile manifest (dry
 * run, no dependency tree) is what proves an install from the registry lands that shape,
 * not just that the edition lists name the package.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureProfile, readDistributionProfile, type StandalonePaths } from '../src/profile.ts'

const DISTRIBUTION = fileURLToPath(new URL('..', import.meta.url))
const FRONTEND = '@sparkelf/dsh-frontend-dev'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** Materialize one edition's profile manifest without installing its tree. */
function project(editionId: string): { dependencies: Record<string, string>; bundles: string[] } {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-frontend-projection-'))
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

describe('frontend-dev edition projection', () => {
  const expectedVersion = readDistributionProfile(DISTRIBUTION).dependencies[FRONTEND]

  for (const id of ['personal', 'team', 'intranet-team']) {
    it(`${id} installs the skill carrier at the pinned version and mounts it as a bundle`, () => {
      expect(expectedVersion).toBeTruthy()
      const { dependencies, bundles } = project(id)
      expect(dependencies[FRONTEND]).toBe(expectedVersion)
      expect(bundles).toContain(FRONTEND)
    })
  }

  it('declares the carrier in every edition package list the projection reads', () => {
    const editions = readDistributionProfile(DISTRIBUTION).editions
    for (const id of ['personal', 'team', 'intranet-team']) {
      expect(editions[id]?.packages, id).toContain(FRONTEND)
      expect(editions[id]?.bundles, id).toContain(FRONTEND)
    }
  })
})