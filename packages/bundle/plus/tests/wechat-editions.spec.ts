/**
 * Bare-install projection of the shipped editions over the real distribution manifest.
 *
 * The WeChat connector must ship with the personal edition by default (the user asked for
 * default install there). Team, intranet-team and police editions do not mount it:
 * they install the connector explicitly through the Connectors tab. Asserting the
 * materialized profile manifest proves the personal projection lands that shape.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureProfile, readDistributionProfile, type StandalonePaths } from '../src/profile.ts'

const DISTRIBUTION = fileURLToPath(new URL('..', import.meta.url))
const WECHAT = '@sparkelf/dsh-wechat'
const MOUNTED = ['personal'] as const
const OTHER = ['team', 'intranet-team', 'police'] as const

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** Materialize one edition's profile manifest without installing its tree. */
function project(editionId: string): { dependencies: Record<string, string>; bundles: string[] } {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-wechat-projection-'))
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

describe('wechat connector edition projection', () => {
  const expectedVersion = readDistributionProfile(DISTRIBUTION).dependencies[WECHAT]

  for (const id of MOUNTED) {
    it(`${id} installs the skill carrier at the pinned version and mounts it as a bundle`, () => {
      expect(expectedVersion).toBeTruthy()
      const { dependencies, bundles } = project(id)
      expect(dependencies[WECHAT]).toBe(expectedVersion)
      expect(bundles).toContain(WECHAT)
    })
  }

  it('declares the carrier in every mounted edition package list the projection reads', () => {
    const editions = readDistributionProfile(DISTRIBUTION).editions
    for (const id of MOUNTED) {
      expect(editions[id]?.packages, id).toContain(WECHAT)
      expect(editions[id]?.bundles, id).toContain(WECHAT)
    }
  })

  for (const id of OTHER) {
    it(`${id} does not mount the connector by default`, () => {
      const editions = readDistributionProfile(DISTRIBUTION).editions
      expect(editions[id]?.bundles ?? []).not.toContain(WECHAT)
      expect(editions[id]?.packages ?? []).not.toContain(WECHAT)
      const { dependencies, bundles } = project(id)
      expect(dependencies[WECHAT]).toBeUndefined()
      expect(bundles).not.toContain(WECHAT)
    })
  }
})