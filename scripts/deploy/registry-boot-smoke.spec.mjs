/**
 * Registry boot-smoke gate: prove each rejection with a negative control.
 *
 * The gate's release-time path installs from a registry, boots a carrier, runs a real turn, and
 * restarts; none of that runs here. These tests exercise the pure helpers the orchestrator and
 * publish-plus rely on, and prove a bad bundle, an unclean boot, a lost session, and a stale
 * evidence file each turn the gate red. Every fixture lives in a per-test temp dir.
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
// @ts-expect-error The gate is runtime JavaScript without declaration artifacts.
import {
  bootHealthOk,
  carrierRootCode,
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

// The launch-token exchange answers 303 See Other (location ./, Set-Cookie dsh-auth); the
// authenticated root is the 200 reached after following the redirect with a cookie jar. A bare
// request stops at the 303, so carrierRootCode must follow with -L and a jar to read a healthy
// carrier as 200, while a genuine 403/500/401 still reads red.
describe('carrier root follows the launch-token exchange', () => {
  // The fixture server runs in a child process: carrierRootCode uses execFileSync, which blocks
  // this worker's event loop, so an in-process server could never accept the curl connection.
  async function carrierFixture() {
    const serverCode = `
      const { createServer } = require('node:http');
      const server = createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        const cookie = req.headers.cookie ?? '';
        const token = url.searchParams.get('token');
        if (token === 'valid') { res.writeHead(303, { location: './', 'set-cookie': 'dsh-auth=test; Path=/' }); res.end(); }
        else if (token === 'forbidden') { res.writeHead(403); res.end(); }
        else if (token === 'error') { res.writeHead(500); res.end(); }
        else if (cookie.includes('dsh-auth=test')) { res.writeHead(200); res.end('ok'); }
        else { res.writeHead(401); res.end(); }
      });
      server.listen(0, '127.0.0.1', () => { console.log(server.address().port); });
    `
    const child = spawn(process.execPath, ['-e', serverCode], { stdio: ['ignore', 'pipe', 'pipe'] })
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('fixture server start timeout')), 10000)
      child.stdout.once('data', data => { clearTimeout(timer); resolve(Number.parseInt(data.toString().trim(), 10)) })
      child.on('error', reject)
    })
    onTestFinished(() => { child.kill() })
    return port
  }

  it('reads 200 after following the 303 exchange and lands the session cookie in the jar', async () => {
    const port = await carrierFixture()
    const jar = join(scratch(), 'auth-jar.txt')
    expect(carrierRootCode(port, 'valid', jar)).toBe('200')
    expect(readFileSync(jar, 'utf8')).toContain('dsh-auth')
  })

  it('reads a genuine 403 as red', async () => {
    const port = await carrierFixture()
    expect(carrierRootCode(port, 'forbidden', join(scratch(), 'jar.txt'))).toBe('403')
  })

  it('reads a genuine 500 as red', async () => {
    const port = await carrierFixture()
    expect(carrierRootCode(port, 'error', join(scratch(), 'jar.txt'))).toBe('500')
  })

  it('reads an unauthenticated root (no valid token) as 401', async () => {
    const port = await carrierFixture()
    expect(carrierRootCode(port, 'invalid', join(scratch(), 'jar.txt'))).toBe('401')
  })
})