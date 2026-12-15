/** Release rehearsal conductor: the known publication-order and frozen-consumption defects each surface as a finding. */

// @ts-expect-error The conductor is runtime JavaScript without declaration artifacts.
import { auditEditionManifest, auditPacksCompleteness, packFilename, rehearse } from './rehearse-release.mjs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, onTestFinished } from 'vitest'

const root = fileURLToPath(new URL('../..', import.meta.url))
const CARRIER = '@sparkelf/dsh-plus'

interface Finding { kind: string; name?: string; detail: string; phase?: string }
interface Phase { id: string; status: string; findings: Finding[] }

function scratch(): string {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-rehearse-spec-'))
  onTestFinished(() => { rmSync(directory, { recursive: true, force: true }) })
  return directory
}

/** Pack a fixture dist tarball carrying clean per-edition lockfile manifests. */
function distTarball(path: string, editions: string[], editionDeps: Record<string, string>): void {
  const staging = scratch()
  const pkgRoot = join(staging, 'package')
  mkdirSync(pkgRoot, { recursive: true })
  const manifest = { name: CARRIER, version: '0.0.0', dshPlus: { editions: Object.fromEntries(editions.map(e => [e, {}])) } }
  writeFileSync(join(pkgRoot, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  for (const edition of editions) {
    const dir = join(pkgRoot, 'profile-lockfile', edition)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: editionDeps }, null, 2) + '\n')
    writeFileSync(join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n')
  }
  mkdirSync(join(path, '..'), { recursive: true })
  execFileSync('tar', ['-czf', path, '-C', staging, 'package'])
}

/**
 * A command runner that fakes each phase; `boot` decides the boot-smoke outcome and `frozen`
 * decides the frozen-apply outcome. The runner records every call so a spec can prove a failed
 * precondition skipped the heavy downstream steps.
 */
function fakeRun(editions: string[], editionDeps: Record<string, string>, boot: 'pass' | '303' | 'workspace', frozen: 'pass' | 'fail' | 'inventory-fail' = 'pass') {
  const calls: string[][] = []
  const runner = Object.assign((_command: string, args: string[]): { status: number; stdout: string; stderr: string } => {
    calls.push(args)
    const script = basename(args[0] ?? '')
    const packOut = (): string => {
      const value = args[args.indexOf('--pack-out') + 1]
      if (value === undefined) throw new Error('fakeRun: --pack-out missing')
      return value
    }
    if (script === 'serial-heavy.sh') {
      // The gated inventory-spec run: bash serial-heavy.sh --light pnpm exec vitest run <files>.
      if (args.includes('vitest')) {
        if (frozen === 'inventory-fail') return { status: 1, stdout: '', stderr: 'FAIL registry-flow spec anchor dropped' }
        return { status: 0, stdout: '', stderr: '' }
      }
      throw new Error('fakeRun: unexpected gated command ' + args.join(' '))
    }
    if (script === 'publish-package.mjs') {
      mkdirSync(join(packOut(), '..'), { recursive: true })
      writeFileSync(packOut(), 'fixture')
      return { status: 0, stdout: '', stderr: '' }
    }
    if (script === 'publish-plus.mjs') {
      if (boot === 'workspace') {
        return { status: 1, stdout: '', stderr: 'publish-plus: unexpanded workspace range in dependencies.@deepseek-ai/cordis: workspace:*' }
      }
      distTarball(packOut(), editions, editionDeps)
      return { status: 0, stdout: '', stderr: '' }
    }
    if (script === 'registry-boot-smoke.mjs') {
      if (boot === '303') {
        return { status: 1, stdout: '', stderr: 'REGISTRY-BOOT-SMOKE-FAIL: carrier root answered 303, expected 200' }
      }
      return { status: 0, stdout: '', stderr: '' }
    }
    if (script === 'registry-frozen-apply.mjs') {
      if (frozen === 'fail') {
        return { status: 1, stdout: '', stderr: 'REGISTRY-FROZEN-APPLY-FAIL: pnpmfileChecksum mismatch (F1 double template)' }
      }
      const tarball = args[args.indexOf('--tarball') + 1]!
      const evidenceOut = args[args.indexOf('--evidence-out') + 1]!
      const digest = createHash('sha256').update(readFileSync(tarball)).digest('hex')
      mkdirSync(join(evidenceOut, '..'), { recursive: true })
      writeFileSync(evidenceOut, JSON.stringify({
        flow: 'registry-frozen-apply',
        tarballSha256: digest,
        edition: args[args.indexOf('--edition') + 1],
        assertions: {
          lockfileConsumed: true,
          pnpmfileChecksumMatch: true,
          patchedDependenciesMaterialized: true,
          carrierRestored: true,
          deployPinsOk: true,
          bundleLockCarrierVersion: '0.0.0',
        },
        bootHealthOk: true,
        recoveryOk: true,
        turn: 'skipped',
      }))
      return { status: 0, stdout: '', stderr: '' }
    }
    if (script === 'release-wave.mjs') return { status: 0, stdout: '', stderr: '' }
    throw new Error('fakeRun: unexpected script ' + script)
  }, { calls })
  return runner
}

describe('packFilename', () => {
  it('matches the npm pack basename for scoped and unscoped names', () => {
    expect(packFilename('@sparkelf/dsh-knowledge-base', '0.6.81')).toBe('sparkelf-dsh-knowledge-base-0.6.81.tgz')
    expect(packFilename('semver', '7.6.0')).toBe('semver-7.6.0.tgz')
  })
})

describe('auditEditionManifest', () => {
  const distributionDir = '/repo/packages/bundle/plus'

  it('flags a carrier self-pin that is not on the registry at lockfile-generation time', () => {
    const findings = auditEditionManifest({ manifest: { dependencies: { [CARRIER]: '0.2.9' } }, carrierName: CARRIER, distributionDir })
    expect(findings.map((f: Finding) => f.kind)).toContain('carrier-self-pin')
  })

  it('flags a relative file: spec that would resolve from the install tmp dir', () => {
    const findings = auditEditionManifest({
      manifest: { dependencies: { '@sparkelf/dsh-cert-login': 'file:../../../deepseek-harness-plus-police/packages/cert-login' } },
      carrierName: CARRIER, distributionDir,
    })
    expect(findings.map((f: Finding) => f.kind)).toContain('relative-file-spec')
  })

  it('flags a dangling absolute file: target (broken police symlink)', () => {
    const findings = auditEditionManifest({
      manifest: { dependencies: { '@sparkelf/dsh-cert-login': 'file:/nonexistent/police/packages/cert-login' } },
      carrierName: CARRIER, distributionDir,
    })
    expect(findings.map((f: Finding) => f.kind)).toContain('dangling-file-target')
  })

  it('flags an unexpanded workspace range in a shipped manifest', () => {
    const findings = auditEditionManifest({ manifest: { dependencies: { '@deepseek-ai/cordis': 'workspace:*' } }, carrierName: CARRIER, distributionDir })
    expect(findings.map((f: Finding) => f.kind)).toContain('workspace-range')
  })

  it('passes a clean manifest with an existing absolute file: target', () => {
    const target = scratch()
    const findings = auditEditionManifest({
      manifest: { dependencies: { '@sparkelf/dsh-cert-login': 'file:' + target, semver: '^7.0.0' } },
      carrierName: CARRIER, distributionDir,
    })
    expect(findings).toEqual([])
  })
})

describe('auditPacksCompleteness', () => {
  it('flags an edition pin whose member tarball is absent from packs', () => {
    const packsDir = scratch()
    const findings = auditPacksCompleteness({
      editionManifests: { personal: { dependencies: { '@sparkelf/dsh-plugin-x': '1.0.0' } } },
      packsDir,
      memberNames: new Set(['@sparkelf/dsh-plugin-x']),
    })
    expect(findings.map((f: Finding) => f.kind)).toContain('missing-pack')
  })

  it('passes when the pinned member tarball is present', () => {
    const packsDir = scratch()
    writeFileSync(join(packsDir, packFilename('@sparkelf/dsh-plugin-x', '1.0.0')), 'fixture')
    const findings = auditPacksCompleteness({
      editionManifests: { personal: { dependencies: { '@sparkelf/dsh-plugin-x': '1.0.0' } } },
      packsDir,
      memberNames: new Set(['@sparkelf/dsh-plugin-x']),
    })
    expect(findings).toEqual([])
  })
})

describe('rehearse conductor', () => {
  it('dry-run plans without running any command', async () => {
    const run = () => { throw new Error('dry-run must not run commands') }
    const result = await rehearse({ root, out: scratch(), dryRun: true, run })
    expect(result.status).toBe('dry-run')
  })

  it('surfaces a 303 carrier-root misread as a boot-smoke phase failure', async () => {
    const out = scratch()
    const editions = ['personal']
    const result = await rehearse({ root, out, editions, run: fakeRun(editions, { semver: '^7.0.0' }, '303'), log: () => {} })
    const boot = result.phases.find((p: Phase) => p.id === 'boot-smoke')!
    expect(boot.status).toBe('failed')
    expect(result.findings.some((f: Finding) => f.phase === 'boot-smoke' && f.detail.includes('303'))).toBe(true)
    expect(result.phases.find((p: Phase) => p.id === 'frozen-apply')!.status).toBe('passed')
    expect(result.status).toBe('failed')
  })

  it('surfaces an unexpanded workspace range as a pack-dist failure and blocks downstream phases', async () => {
    const out = scratch()
    const editions = ['personal']
    const result = await rehearse({ root, out, editions, run: fakeRun(editions, { semver: '^7.0.0' }, 'workspace'), log: () => {} })
    const dist = result.phases.find((p: Phase) => p.id === 'pack-dist')!
    expect(dist.status).toBe('failed')
    expect(result.findings.some((f: Finding) => f.phase === 'pack-dist' && f.detail.includes('workspace'))).toBe(true)
    expect(result.phases.find((p: Phase) => p.id === 'lockfile-audit')!.status).toBe('blocked')
    expect(result.phases.find((p: Phase) => p.id === 'frozen-apply')!.status).toBe('blocked')
    expect(result.phases.find((p: Phase) => p.id === 'boot-smoke')!.status).toBe('blocked')
    expect(result.phases.find((p: Phase) => p.id === 'publish-plan')!.status).toBe('blocked')
    expect(result.status).toBe('failed')
  })

  it('a frozen-apply failure blocks boot-smoke and publish-plan downstream', async () => {
    const out = scratch()
    const editions = ['personal']
    const result = await rehearse({ root, out, editions, run: fakeRun(editions, { semver: '^7.0.0' }, 'pass', 'fail'), log: () => {} })
    const frozen = result.phases.find((p: Phase) => p.id === 'frozen-apply')!
    expect(frozen.status).toBe('failed')
    expect(result.findings.some((f: Finding) => f.phase === 'frozen-apply' && f.detail.includes('pnpmfileChecksum'))).toBe(true)
    expect(result.phases.find((p: Phase) => p.id === 'boot-smoke')!.status).toBe('blocked')
    expect(result.phases.find((p: Phase) => p.id === 'publish-plan')!.status).toBe('blocked')
    expect(result.status).toBe('failed')
  })

  it('an inventory spec failure fails frozen-apply without the heavy per-edition rehearsal', async () => {
    const out = scratch()
    const editions = ['personal']
    const run = fakeRun(editions, { semver: '^7.0.0' }, 'pass', 'inventory-fail')
    const result = await rehearse({ root, out, editions, run, log: () => {} })
    const frozen = result.phases.find((p: Phase) => p.id === 'frozen-apply')!
    expect(frozen.status).toBe('failed')
    expect(result.findings.some((f: Finding) => f.kind === 'inventory-spec-failed')).toBe(true)
    expect(run.calls.some(args => basename(args[0] ?? '') === 'registry-frozen-apply.mjs')).toBe(false)
    expect(result.phases.find((p: Phase) => p.id === 'boot-smoke')!.status).toBe('blocked')
  })

  it('--skip-frozen-apply records the phase skipped and the boot rehearsal proceeds', async () => {
    const out = scratch()
    const editions = ['personal']
    const run = fakeRun(editions, { semver: '^7.0.0' }, 'pass')
    const result = await rehearse({ root, out, editions, skipFrozenApply: true, run, log: () => {} })
    expect(result.phases.find((p: Phase) => p.id === 'frozen-apply')!.status).toBe('skipped')
    expect(run.calls.some(args => basename(args[0] ?? '') === 'registry-frozen-apply.mjs')).toBe(false)
    expect(result.phases.find((p: Phase) => p.id === 'boot-smoke')!.status).toBe('passed')
    expect(result.status).toBe('passed')
  })

  it('passes every phase when packs, lockfiles, and boots are clean', async () => {
    const out = scratch()
    const editions = ['personal', 'team']
    const result = await rehearse({ root, out, editions, run: fakeRun(editions, { semver: '^7.0.0' }, 'pass'), log: () => {} })
    expect(result.status).toBe('passed')
    expect(result.phases.every((p: Phase) => p.status === 'passed')).toBe(true)
    expect(existsSync(join(out, 'packs'))).toBe(true)
    expect(existsSync(join(out, 'frozen-apply-personal.json'))).toBe(true)
    expect(existsSync(join(out, 'frozen-apply-team.json'))).toBe(true)
  })
})
