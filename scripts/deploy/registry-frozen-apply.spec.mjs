/**
 * Registry frozen-apply gate: prove each rejection with a negative control.
 *
 * The gate's release-time path clones an official mirror, runs the full apply chain, and boots a
 * carrier; none of that runs here. These tests exercise the pure helpers the conductor and
 * publish-plus rely on, and prove a drifted lockfile, a forked pnpmfile template, an
 * unmaterialized patch, an unrestored carrier, an unresolved bundle row, and a stale or red
 * evidence file each turn the gate red. Every fixture lives in a per-test temp dir.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
// @ts-expect-error The gate is runtime JavaScript without declaration artifacts.
import {
  assertFrozenConsumption,
  editionProfileName,
  lockfilePnpmfileChecksum,
  pnpmfileChecksumOf,
  verifyFrozenApplyEvidence,
} from './registry-frozen-apply.mjs'

const CARRIER = '@sparkelf/dsh-plus'
const VERSION = '0.2.9-alpha.285'

function scratch() {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-frozen-apply-spec-'))
  onTestFinished(() => { rmSync(directory, { recursive: true, force: true }) })
  return directory
}

function checksumOf(bytes) {
  return 'sha256-' + createHash('sha256').update(bytes).digest('base64')
}

/**
 * An applied-profile fixture with a shipped lockfile directory. `mutate` adjusts the profile
 * before the assertions run, so each negative control breaks exactly one consumption fact.
 */
function consumptionFixture(mutate) {
  const root = scratch()
  const profile = join(root, 'profile')
  const shipped = join(root, 'shipped')
  mkdirSync(profile, { recursive: true })
  mkdirSync(shipped, { recursive: true })
  const pnpmfile = '// consumer pnpmfile bytes\nmodule.exports = { hooks: {} }\n'
  const lockText = "lockfileVersion: '9.0'\nsettings:\n  autoInstallPeers: false\npnpmfileChecksum: " + checksumOf(pnpmfile) + "\nimporters:\n  .:\n    dependencies: {}\n"
  writeFileSync(join(shipped, 'pnpm-lock.yaml'), lockText)
  writeFileSync(join(shipped, 'package.json'), JSON.stringify({ name: 'dsh-profile-plus', private: true, dependencies: { '@anysearch/anysearch-dsh': '0.1.8' } }))
  writeFileSync(join(profile, 'pnpm-lock.yaml'), lockText)
  writeFileSync(join(profile, '.pnpmfile.cjs'), pnpmfile)
  mkdirSync(join(profile, '.dsh-plus', 'patches'), { recursive: true })
  writeFileSync(join(profile, '.dsh-plus', 'patches', 'anysearch.patch'), 'diff --git a/x b/x\n')
  writeFileSync(join(profile, 'pnpm-workspace.yaml'), "autoInstallPeers: false\npatchedDependencies:\n  '@anysearch/anysearch-dsh@0.1.8': .dsh-plus/patches/anysearch.patch\n")
  mkdirSync(join(profile, 'node_modules', '@sparkelf', 'dsh-plus'), { recursive: true })
  writeFileSync(join(profile, 'node_modules', '@sparkelf', 'dsh-plus', 'package.json'), JSON.stringify({ name: CARRIER, version: VERSION }))
  mkdirSync(join(profile, '.dsh-plus'), { recursive: true })
  writeFileSync(join(profile, '.dsh-plus', 'patchset.lock.json'), JSON.stringify({
    profile: { bundles: [{ name: CARRIER, version: VERSION }] },
  }))
  if (mutate !== undefined) mutate({ root, profile, shipped, pnpmfile, lockText })
  return {
    profileDirectory: profile,
    shippedLockfileDirectory: shipped,
    carrierName: CARRIER,
    carrierVersion: VERSION,
    npmPatchTargets: ['@anysearch/anysearch-dsh'],
  }
}

describe('editionProfileName', () => {
  it('reads the edition profile fact and defaults to plus', () => {
    expect(editionProfileName({ dshPlus: { editions: { personal: {}, 'intranet-team': { profile: 'dataops-web' } } } }, 'personal')).toBe('plus')
    expect(editionProfileName({ dshPlus: { editions: { 'intranet-team': { profile: 'dataops-web' } } } }, 'intranet-team')).toBe('dataops-web')
  })
  it('rejects an edition the candidate does not declare', () => {
    expect(() => editionProfileName({ dshPlus: { editions: { personal: {} } } }, 'police')).toThrow(/declares no edition police/u)
  })
})

describe('pnpmfile checksum helpers', () => {
  it('computes the sha256-base64 spelling pnpm records and reads it back from a lockfile', () => {
    const profile = scratch()
    const bytes = '// roster hook\n'
    writeFileSync(join(profile, '.pnpmfile.cjs'), bytes)
    const checksum = pnpmfileChecksumOf(profile)
    expect(checksum).toBe(checksumOf(bytes))
    expect(lockfilePnpmfileChecksum("lockfileVersion: '9.0'\npnpmfileChecksum: " + checksum + '\n')).toBe(checksum)
  })
  it('reports no checksum when the lockfile records none', () => {
    expect(lockfilePnpmfileChecksum("lockfileVersion: '9.0'\n")).toBeUndefined()
  })
  it('refuses a profile without a .pnpmfile.cjs', () => {
    expect(() => pnpmfileChecksumOf(scratch())).toThrow(/no \.pnpmfile\.cjs/u)
  })
})

describe('assertFrozenConsumption', () => {
  it('accepts a profile whose frozen consumption facts all hold', () => {
    const result = assertFrozenConsumption(consumptionFixture())
    expect(result).toEqual({
      lockfileConsumed: true,
      pnpmfileChecksumMatch: true,
      patchedDependenciesMaterialized: true,
      patchedDependenciesCount: 1,
      carrierRestored: true,
      bundleLockCarrierVersion: VERSION,
    })
  })

  it('rejects a profile lockfile the apply chain rewrote (frozen install did not consume the shipped bytes)', () => {
    const opts = consumptionFixture(({ profile }) => {
      writeFileSync(join(profile, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n# re-resolved\n")
    })
    expect(() => assertFrozenConsumption(opts)).toThrow(/differs from the shipped lockfile/u)
  })

  it('rejects a profile with no lockfile after apply', () => {
    const opts = consumptionFixture(({ profile }) => { rmSync(join(profile, 'pnpm-lock.yaml')) })
    expect(() => assertFrozenConsumption(opts)).toThrow(/no pnpm-lock\.yaml after apply/u)
  })

  it('negative control F1: a consumer pnpmfile whose bytes differ from the recorded checksum is refused', () => {
    const opts = consumptionFixture(({ profile }) => {
      writeFileSync(join(profile, '.pnpmfile.cjs'), '// a second generator-owned template\nmodule.exports = { hooks: {} }\n')
    })
    expect(() => assertFrozenConsumption(opts)).toThrow(/pnpmfileChecksum mismatch \(F1 double template\)/u)
  })

  it('rejects a shipped lockfile that records no pnpmfileChecksum', () => {
    const opts = consumptionFixture(({ profile, shipped }) => {
      const bare = "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies: {}\n"
      writeFileSync(join(shipped, 'pnpm-lock.yaml'), bare)
      writeFileSync(join(profile, 'pnpm-lock.yaml'), bare)
    })
    expect(() => assertFrozenConsumption(opts)).toThrow(/records no pnpmfileChecksum/u)
  })

  it('negative control F3: a patchedDependencies table missing the edition npm patch target is refused', () => {
    const opts = consumptionFixture(({ profile }) => {
      writeFileSync(join(profile, 'pnpm-workspace.yaml'), 'autoInstallPeers: false\n')
    })
    expect(() => assertFrozenConsumption(opts)).toThrow(/missing npm patch target @anysearch\/anysearch-dsh \(F3/u)
  })

  it('negative control F4: a patchedDependencies entry whose payload is not materialized is refused', () => {
    const opts = consumptionFixture(({ profile }) => {
      rmSync(join(profile, '.dsh-plus', 'patches', 'anysearch.patch'))
    })
    expect(() => assertFrozenConsumption(opts)).toThrow(/payload missing for @anysearch\/anysearch-dsh@0\.1\.8/u)
  })

  it('negative control F5: a carrier left in .ignored (absent from node_modules) is refused', () => {
    const opts = consumptionFixture(({ profile }) => {
      rmSync(join(profile, 'node_modules', '@sparkelf', 'dsh-plus'), { recursive: true, force: true })
    })
    expect(() => assertFrozenConsumption(opts)).toThrow(/carrier @sparkelf\/dsh-plus missing after apply \(F5/u)
  })

  it('rejects a restored carrier whose version is not the tarball version', () => {
    const opts = consumptionFixture(({ profile }) => {
      writeFileSync(join(profile, 'node_modules', '@sparkelf', 'dsh-plus', 'package.json'), JSON.stringify({ name: CARRIER, version: '0.2.9-alpha.284' }))
    })
    expect(() => assertFrozenConsumption(opts)).toThrow(/restored carrier version 0\.2\.9-alpha\.284 != tarball/u)
  })

  it('negative control F6: a bundle lock without the carrier row is refused', () => {
    const opts = consumptionFixture(({ profile }) => {
      writeFileSync(join(profile, '.dsh-plus', 'patchset.lock.json'), JSON.stringify({ profile: { bundles: [] } }))
    })
    expect(() => assertFrozenConsumption(opts)).toThrow(/no carrier row for @sparkelf\/dsh-plus \(F6/u)
  })

  it('rejects a bundle lock whose carrier row names a different version', () => {
    const opts = consumptionFixture(({ profile }) => {
      writeFileSync(join(profile, '.dsh-plus', 'patchset.lock.json'), JSON.stringify({ profile: { bundles: [{ name: CARRIER, version: '0.0.0-stale' }] } }))
    })
    expect(() => assertFrozenConsumption(opts)).toThrow(/bundle lock carrier version 0\.0\.0-stale != tarball/u)
  })

  it('rejects a profile whose apply wrote no patchset lock', () => {
    const opts = consumptionFixture(({ profile }) => {
      rmSync(join(profile, '.dsh-plus', 'patchset.lock.json'))
    })
    expect(() => assertFrozenConsumption(opts)).toThrow(/no patchset\.lock\.json/u)
  })
})

describe('verifyFrozenApplyEvidence', () => {
  function evidenceFixture(overrides = {}) {
    const staging = scratch()
    const tarball = join(staging, 'candidate.tgz')
    writeFileSync(tarball, 'tarball-bytes')
    const digest = createHash('sha256').update(readFileSync(tarball)).digest('hex')
    const evidence = {
      flow: 'registry-frozen-apply',
      tarballSha256: digest,
      edition: 'personal',
      assertions: {
        lockfileConsumed: true,
        pnpmfileChecksumMatch: true,
        patchedDependenciesMaterialized: true,
        carrierRestored: true,
        deployPinsOk: true,
        bundleLockCarrierVersion: VERSION,
      },
      bootHealthOk: true,
      recoveryOk: true,
      turn: 'pass',
      ...overrides,
    }
    const evidencePath = join(staging, 'evidence.json')
    writeFileSync(evidencePath, JSON.stringify(evidence))
    return { evidencePath, tarball }
  }

  it('accepts evidence naming this tarball with every assertion green', () => {
    const { evidencePath, tarball } = evidenceFixture()
    expect(verifyFrozenApplyEvidence(evidencePath, tarball).flow).toBe('registry-frozen-apply')
  })

  it('accepts an explicitly skipped turn (keyless subset)', () => {
    const { evidencePath, tarball } = evidenceFixture({ turn: 'skipped' })
    expect(verifyFrozenApplyEvidence(evidencePath, tarball).turn).toBe('skipped')
  })

  it('rejects evidence for a different tarball', () => {
    const { evidencePath, tarball } = evidenceFixture({ tarballSha256: 'stale-digest' })
    expect(() => verifyFrozenApplyEvidence(evidencePath, tarball)).toThrow(/different tarball/u)
  })

  it('rejects a boot-smoke evidence presented as a frozen-apply run', () => {
    const { evidencePath, tarball } = evidenceFixture({ flow: undefined })
    expect(() => verifyFrozenApplyEvidence(evidencePath, tarball)).toThrow(/not a frozen-apply run/u)
  })

  it('rejects evidence with any failed or missing consumption assertion', () => {
    const baseAssertions = {
      lockfileConsumed: true,
      pnpmfileChecksumMatch: true,
      patchedDependenciesMaterialized: true,
      carrierRestored: true,
      deployPinsOk: true,
      bundleLockCarrierVersion: VERSION,
    }
    for (const key of ['lockfileConsumed', 'pnpmfileChecksumMatch', 'patchedDependenciesMaterialized', 'carrierRestored', 'deployPinsOk']) {
      const { evidencePath, tarball } = evidenceFixture({ assertions: { ...baseAssertions, [key]: false } })
      expect(() => verifyFrozenApplyEvidence(evidencePath, tarball), key).toThrow(new RegExp('failed or missing assertion ' + key, 'u'))
    }
  })

  it('rejects evidence with no resolved carrier bundle version', () => {
    const base = evidenceFixture()
    const evidence = JSON.parse(readFileSync(base.evidencePath, 'utf8'))
    delete evidence.assertions.bundleLockCarrierVersion
    writeFileSync(base.evidencePath, JSON.stringify(evidence))
    expect(() => verifyFrozenApplyEvidence(base.evidencePath, base.tarball)).toThrow(/no resolved carrier bundle version/u)
  })

  it('rejects evidence recording an unclean boot', () => {
    const { evidencePath, tarball } = evidenceFixture({ bootHealthOk: false })
    expect(() => verifyFrozenApplyEvidence(evidencePath, tarball)).toThrow(/boot that was not clean/u)
  })

  it('rejects evidence recording a lost session', () => {
    const { evidencePath, tarball } = evidenceFixture({ recoveryOk: false })
    expect(() => verifyFrozenApplyEvidence(evidencePath, tarball)).toThrow(/recovery that lost a session/u)
  })

  it('rejects evidence with no passing or skipped turn', () => {
    const { evidencePath, tarball } = evidenceFixture({ turn: 'fail' })
    expect(() => verifyFrozenApplyEvidence(evidencePath, tarball)).toThrow(/no passing or explicitly skipped turn/u)
  })
})

describe('registry-frozen-apply gate: two-phase apply', () => {
  it('runs --source-only before --skip-build so the profile pnpmfile enumerates the patched official roster', () => {
    const source = readFileSync(new URL('./registry-frozen-apply.mjs', import.meta.url), 'utf8')
    const sourceAt = source.indexOf("'--source-only'")
    const skipAt = source.indexOf("'--skip-build'")
    expect(sourceAt).toBeGreaterThan(-1)
    expect(skipAt).toBeGreaterThan(sourceAt)
  })
})
