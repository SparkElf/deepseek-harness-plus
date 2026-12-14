/**
 * Bare-install projection of the shipped editions over the real distribution manifest.
 *
 * The analysis skill must reach personal editions through its own carrier while the
 * managed DataOps integration stays out of them; team editions keep both. Asserting the
 * materialized profile manifest (dry run, no dependency tree) is what proves an install
 * from the registry lands that shape, not just that the edition lists name the package.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureProfile, readDistributionProfile, type StandalonePaths } from '../src/profile.ts'

const DISTRIBUTION = fileURLToPath(new URL('..', import.meta.url))
const INSIGHT = '@sparkelf/dsh-data-insight'
const MANAGED = '@sparkelf/dsh-dataops-managed'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** Materialize one edition's profile manifest without installing its tree. */
function project(editionId: string): { dependencies: Record<string, string>; bundles: string[] } {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-insight-projection-'))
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

describe('data-insight edition projection', () => {
  const profileDeps = readDistributionProfile(DISTRIBUTION).dependencies
  const expectedInsight = profileDeps[INSIGHT]
  const expectedManaged = profileDeps[MANAGED]

  it('personal installs the analysis carrier without the managed integration', () => {
    expect(expectedInsight).toBeTruthy()
    const { dependencies, bundles } = project('personal')
    expect(dependencies[INSIGHT]).toBe(expectedInsight)
    expect(bundles).toContain(INSIGHT)
    expect(dependencies[MANAGED]).toBeUndefined()
    expect(bundles).not.toContain(MANAGED)
  })

  it('team installs both the carrier and the managed integration', () => {
    expect(expectedInsight).toBeTruthy()
    expect(expectedManaged).toBeTruthy()
    const { dependencies, bundles } = project('team')
    expect(dependencies[INSIGHT]).toBe(expectedInsight)
    expect(bundles).toContain(INSIGHT)
    expect(dependencies[MANAGED]).toBe(expectedManaged)
    expect(bundles).toContain(MANAGED)
  })

  it('intranet-team installs both the carrier and the managed integration', () => {
    expect(expectedInsight).toBeTruthy()
    expect(expectedManaged).toBeTruthy()
    const { dependencies, bundles } = project('intranet-team')
    expect(dependencies[INSIGHT]).toBe(expectedInsight)
    expect(bundles).toContain(INSIGHT)
    expect(dependencies[MANAGED]).toBe(expectedManaged)
    expect(bundles).toContain(MANAGED)
  })

  it('declares the carrier in every edition package list the projection reads', () => {
    const editions = readDistributionProfile(DISTRIBUTION).editions
    for (const id of ['personal', 'team', 'intranet-team']) {
      expect(editions[id]?.packages, id).toContain(INSIGHT)
      expect(editions[id]?.bundles, id).toContain(INSIGHT)
    }
    expect(editions.personal?.packages).not.toContain(MANAGED)
    expect(editions.personal?.bundles).not.toContain(MANAGED)
  })

  it('declares brand-official in every edition without pinning or composing it as a bundle', () => {
    // brand-official declares only dsh.client (no dsh.bundle); source apply links it directly
    // from the patched DSH checkout rather than pinning an npm republish alias.
    const brand = '@deepseek-ai/dsh-client-ui-brand-official'
    const editions = readDistributionProfile(DISTRIBUTION).editions
    for (const id of ['personal', 'team', 'intranet-team']) {
      expect(editions[id]?.packages, id).toContain(brand)
      expect(editions[id]?.bundles, id).not.toContain(brand)
      const { dependencies, bundles } = project(id)
      expect(dependencies[brand], id).toBeUndefined()
      expect(bundles, id).not.toContain(brand)
    }
  })
})
