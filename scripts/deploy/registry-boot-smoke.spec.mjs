/**
 * Registry boot-smoke gate: prove each rejection with a negative control.
 *
 * The gate's release-time path installs from a registry, boots a carrier, runs a real turn, and
 * restarts; none of that runs here. These tests exercise the pure helpers the orchestrator and
 * publish-plus rely on, and prove a bad bundle, an unclean boot, a lost session, and a stale
 * evidence file each turn the gate red. Every fixture lives in a per-test temp dir.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
// @ts-expect-error The gate is runtime JavaScript without declaration artifacts.
import {
  bootHealthOk,
  parseBootHealth,
  sessionRecoveryVerdict,
  verifyBootSmokeEvidence,
  verifyCandidateBundle,
} from './registry-boot-smoke.mjs'

function scratch() {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-registry-boot-smoke-spec-'))
  onTestFinished(() => { rmSync(directory, { recursive: true, force: true }) })
  return directory
}

/** Build a candidate tarball with the boot payload, overridable manifest and bin source. */
function candidateFixture({ manifest = {}, binSource = 'void 0\n', omit = [] } = {}) {
  const staging = scratch()
  const packageDir = join(staging, 'fixture', 'package')
  mkdirSync(packageDir, { recursive: true })
  const base = {
    name: '@sparkelf/dsh-plus',
    version: '0.0.0-fixture',
    dependencies: { '@deepseek-ai/dsh': '0.3.0' },
    dshPlus: { editions: { personal: { packages: [], bundles: [] } } },
    ...manifest,
  }
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify(base, null, 2) + '\n')
  const payload = {
    'lib/bin.js': binSource,
    'lib/index.js': 'void 0\n',
    'lib/apply.js': 'void 0\n',
    'cordis.patch.yml': '# fixture\n',
  }
  for (const [rel, content] of Object.entries(payload)) {
    if (omit.includes(rel)) continue
    const path = join(packageDir, rel)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, content)
  }
  const tarball = join(staging, 'candidate.tgz')
  execFileSync('tar', ['-czf', tarball, '-C', join(staging, 'fixture'), 'package'])
  return { tarball, staging }
}

describe('verifyCandidateBundle', () => {
  it('accepts a bundle with the boot payload, expanded ranges, and an edition', () => {
    const { tarball, staging } = candidateFixture()
    const manifest = verifyCandidateBundle(tarball, staging)
    expect(manifest.dshPlus.editions.personal).toBeDefined()
  })

  it('rejects a bundle missing its CLI boot entry', () => {
    const { tarball, staging } = candidateFixture({ omit: ['lib/bin.js'] })
    expect(() => verifyCandidateBundle(tarball, staging)).toThrow(/missing boot payload file lib\/bin\.js/u)
  })

  it('rejects an unexpanded workspace: range npm cannot install outside the monorepo', () => {
    const { tarball, staging } = candidateFixture({ manifest: { dependencies: { '@deepseek-ai/dsh': 'workspace:*' } } })
    expect(() => verifyCandidateBundle(tarball, staging)).toThrow(/unexpanded workspace range in dependencies/u)
  })

  it('rejects a bundle that declares no edition to install', () => {
    const { tarball, staging } = candidateFixture({ manifest: { dshPlus: { editions: {} } } })
    expect(() => verifyCandidateBundle(tarball, staging)).toThrow(/declares no dshPlus\.editions/u)
  })

  it('rejects a boot entry that does not parse', () => {
    const { tarball, staging } = candidateFixture({ binSource: 'const = ;\n' })
    expect(() => verifyCandidateBundle(tarball, staging)).toThrow()
  })
})

describe('parseBootHealth / bootHealthOk', () => {
  const cleanLog = 'dsh web: http://127.0.0.1:3080/?token=abc123_-DEF\napp ready\n'

  it('reads a clean boot as healthy', () => {
    const health = parseBootHealth(cleanLog)
    expect(health.token).toBe('abc123_-DEF')
    expect(health.typertErrors).toBe(0)
    expect(health.pluginSkips).toBe(0)
    expect(bootHealthOk(health)).toBe(true)
  })

  it('rejects a boot that never printed a launch token', () => {
    const health = parseBootHealth('app ready\n')
    expect(health.token).toBeNull()
    expect(bootHealthOk(health)).toBe(false)
  })

  it('rejects a typert ownership error', () => {
    const health = parseBootHealth(cleanLog + 'typert registry ownership conflict for dsh-typert-registry\n')
    expect(health.typertErrors).toBeGreaterThan(0)
    expect(bootHealthOk(health)).toBe(false)
  })

  it('rejects each form of a plugin that did not mount', () => {
    for (const line of [
      'skipping profile bundle "@sparkelf/dsh-quant"',
      'module @deepseek-ai/dsh-video-preview waiting for activation',
      'disabling profile plugin row "auto-review"',
      'plugin @sparkelf/dsh-dataops-managed without inject declaration',
      '2 entries did not activate',
      '@sparkelf/dsh-knowledge-base: failed to import',
    ]) {
      const health = parseBootHealth(cleanLog + line + '\n')
      expect(health.pluginSkips, line).toBeGreaterThan(0)
      expect(bootHealthOk(health), line).toBe(false)
    }
  })
})

describe('sessionRecoveryVerdict', () => {
  it('accepts a restart that keeps every session', () => {
    expect(sessionRecoveryVerdict(['session-a', 'session-b'], ['session-a', 'session-b', 'session-c'])).toEqual({ ok: true, lost: [] })
  })

  it('rejects a restart that lost a session and names it', () => {
    expect(sessionRecoveryVerdict(['session-a', 'session-b'], ['session-a'])).toEqual({ ok: false, lost: ['session-b'] })
  })
})

describe('verifyBootSmokeEvidence', () => {
  function evidenceFixture(overrides = {}) {
    const staging = scratch()
    const tarball = join(staging, 'candidate.tgz')
    writeFileSync(tarball, 'tarball-bytes')
    const digest = createHash('sha256').update(readFileSync(tarball)).digest('hex')
    const evidence = {
      tarballSha256: digest,
      bootHealthOk: true,
      recoveryOk: true,
      turn: 'pass',
      ...overrides,
    }
    const evidencePath = join(staging, 'evidence.json')
    writeFileSync(evidencePath, JSON.stringify(evidence))
    return { evidencePath, tarball }
  }

  it('accepts evidence naming this tarball with a clean boot, turn, and recovery', () => {
    const { evidencePath, tarball } = evidenceFixture()
    expect(verifyBootSmokeEvidence(evidencePath, tarball).turn).toBe('pass')
  })

  it('accepts an explicitly skipped turn (keyless subset)', () => {
    const { evidencePath, tarball } = evidenceFixture({ turn: 'skipped' })
    expect(verifyBootSmokeEvidence(evidencePath, tarball).turn).toBe('skipped')
  })

  it('rejects evidence for a different tarball', () => {
    const { evidencePath, tarball } = evidenceFixture({ tarballSha256: 'stale-digest' })
    expect(() => verifyBootSmokeEvidence(evidencePath, tarball)).toThrow(/different tarball/u)
  })

  it('rejects evidence recording an unclean boot', () => {
    const { evidencePath, tarball } = evidenceFixture({ bootHealthOk: false })
    expect(() => verifyBootSmokeEvidence(evidencePath, tarball)).toThrow(/boot that was not clean/u)
  })

  it('rejects evidence recording a lost session', () => {
    const { evidencePath, tarball } = evidenceFixture({ recoveryOk: false })
    expect(() => verifyBootSmokeEvidence(evidencePath, tarball)).toThrow(/recovery that lost a session/u)
  })

  it('rejects evidence with no passing or skipped turn', () => {
    const { evidencePath, tarball } = evidenceFixture({ turn: 'fail' })
    expect(() => verifyBootSmokeEvidence(evidencePath, tarball)).toThrow(/no passing or explicitly skipped turn/u)
  })
})