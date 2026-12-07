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
  it('personal installs the analysis carrier without the managed integration', () => {
    const { dependencies, bundles } = project('personal')
    expect(dependencies[INSIGHT]).toBe('0.1.2')
    expect(bundles).toContain(INSIGHT)
    expect(dependencies[MANAGED]).toBeUndefined()
    expect(bundles).not.toContain(MANAGED)
  })

  it('team installs both the carrier and the managed integration', () => {
    const { dependencies, bundles } = project('team')
    expect(dependencies[INSIGHT]).toBe('0.1.2')
    expect(bundles).toContain(INSIGHT)
    expect(dependencies[MANAGED]).toBe('0.4.5')
    expect(bundles).toContain(MANAGED)
  })

  it('intranet-team installs both the carrier and the managed integration', () => {
    const { dependencies, bundles } = project('intranet-team')
    expect(dependencies[INSIGHT]).toBe('0.1.2')
    expect(bundles).toContain(INSIGHT)
    expect(dependencies[MANAGED]).toBe('0.4.5')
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

  it('installs brand-official in every edition without composing it as a bundle', () => {
    // brand-official declares only dsh.client (no dsh.bundle); the web-app patch layer
    // mounts its ui-brand-official row. A bundles entry would be skipped by the loader
    // ("declares no dsh.bundle"), so the package belongs in packages + dependencies —
    // installed and resolvable by the mirror source-build — but not in bundles. The patch
    // set republishes the official brand package, so the projected spec is the redirect alias.
    const brand = '@deepseek-ai/dsh-client-ui-brand-official'
    const editions = readDistributionProfile(DISTRIBUTION).editions
    for (const id of ['personal', 'team', 'intranet-team']) {
      expect(editions[id]?.packages, id).toContain(brand)
      expect(editions[id]?.bundles, id).not.toContain(brand)
      const { dependencies, bundles } = project(id)
      expect(dependencies[brand], id).toBe('npm:@sparkelf/dsh-client-ui-brand-official@0.2.3-alpha.4')
      expect(bundles, id).not.toContain(brand)
    }
  })
})
