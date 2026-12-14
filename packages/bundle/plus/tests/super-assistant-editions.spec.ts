/**
 * Edition projection of the super-assistant pair over the real distribution manifest.
 *
 * The plus bundle's cordis.patch.yml mounts plus-bot-agent and plus-skill-center in every
 * edition, so each edition's package list must install both carriers. A missing package
 * turns the mount into a boot-time import failure ("Cannot find package") and the super
 * assistant never initializes; the bundle rows stay absent because the patch layer owns
 * the mount, exactly as for brand-official.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureProfile, readDistributionProfile, type StandalonePaths } from '../src/profile.ts'

const DISTRIBUTION = fileURLToPath(new URL('..', import.meta.url))
const BOT = '@sparkelf/dsh-bot-agent'
const SKILL_CENTER = '@sparkelf/dsh-client-ui-skill-center'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** Materialize one edition's profile manifest without installing its tree. */
function project(editionId: string): { dependencies: Record<string, string>; bundles: string[] } {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-super-projection-'))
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

describe('super-assistant edition projection', () => {
  it('declares both carriers in every edition package list without a bundle row', () => {
    const editions = readDistributionProfile(DISTRIBUTION).editions
    for (const id of ['personal', 'team', 'intranet-team']) {
      expect(editions[id]?.packages, id).toContain(BOT)
      expect(editions[id]?.packages, id).toContain(SKILL_CENTER)
      expect(editions[id]?.bundles, id).not.toContain(BOT)
      expect(editions[id]?.bundles, id).not.toContain(SKILL_CENTER)
    }
  })

  it('materializes the pinned carriers for every edition', () => {
    const profileDeps = readDistributionProfile(DISTRIBUTION).dependencies
    const expectedBot = profileDeps[BOT]
    const expectedSkillCenter = profileDeps[SKILL_CENTER]
    expect(expectedBot).toBeTruthy()
    expect(expectedSkillCenter).toBeTruthy()
    for (const id of ['personal', 'team', 'intranet-team']) {
      const { dependencies, bundles } = project(id)
      expect(dependencies[BOT], id).toBe(expectedBot)
      expect(dependencies[SKILL_CENTER], id).toBe(expectedSkillCenter)
      expect(bundles, id).not.toContain(BOT)
      expect(bundles, id).not.toContain(SKILL_CENTER)
    }
  })

  it('keeps the plus patch rows that mount the pair', () => {
    const patch = readFileSync(join(DISTRIBUTION, 'cordis.patch.yml'), 'utf8')
    expect(patch).toContain('id: plus-bot-agent')
    expect(patch).toContain('id: plus-skill-center')
  })
})
