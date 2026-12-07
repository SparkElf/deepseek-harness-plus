import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { removeFixtureSafely } from '../../test-fixture-cleanup.ts'

const script = resolve(import.meta.dirname, 'repair-release-links.mjs')

// The gate repairs POSIX directory symlinks in a release tree; the deployment it serves is POSIX-only
// and Windows CI cannot create directory symlinks without elevation, so the fixture suite skips there.
const posixOnly = process.platform === 'win32'

/** Write a JSON manifest, creating parent directories. */
function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
}

/** Create a directory symlink (the link form the gate restores). */
function link(target: string, at: string): void {
  mkdirSync(dirname(at), { recursive: true })
  symlinkSync(target, at, 'dir')
}

/** Run the gate CLI against a fixture and return its observable result. */
function runGate(...args: string[]) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
  if (result.error !== undefined) throw result.error
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

/**
 * Build a healthy miniature release: two workspace packages, a vendored peer, an app, a registry
 * dependency in the root and the virtual store, and a profile-only dependency. Every declared link
 * is present, so the gate reports healthy before a test prunes it.
 */
function makeRelease(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-release-links-spec-'))
  onTestFinished(() => { removeFixtureSafely(root) })
  writeJson(join(root, 'package.json'), { name: 'repro-root', private: true })
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*/*\n')

  // Registry dependency present in the root, the virtual store, and the profile.
  writeJson(join(root, 'node_modules/ms/package.json'), { name: 'ms', version: '2.1.3' })
  writeJson(join(root, 'node_modules/.pnpm/ms@2.1.3/node_modules/ms/package.json'), { name: 'ms', version: '2.1.3' })
  writeJson(join(root, 'node_modules/commander/package.json'), { name: 'commander', version: '1.0.0' })
  writeJson(join(root, 'profiles/plus/node_modules/left-pad/package.json'), { name: 'left-pad', version: '1.0.0' })

  writeJson(join(root, 'packages/g/dep/package.json'), {
    name: '@deepseek-ai/dsh-dep', version: '0.0.1', dependencies: { ms: '2.1.3' },
  })
  writeJson(join(root, 'packages/g/consumer/package.json'), {
    name: '@deepseek-ai/dsh-consumer', version: '0.0.1',
    dependencies: { '@deepseek-ai/dsh-dep': 'workspace:*', ms: '2.1.3', 'left-pad': '1.0.0' },
    peerDependencies: { '@deepseek-ai/cordis': 'workspace:~' },
  })
  writeJson(join(root, 'vendor/cordis/package.json'), { name: '@deepseek-ai/cordis', version: '0.0.1' })
  writeJson(join(root, 'apps/cli/package.json'), {
    name: '@deepseek-ai/dsh-cli', version: '0.0.1', dependencies: { commander: '1.0.0' },
  })

  link(join(root, 'packages/g/dep'), join(root, 'packages/g/consumer/node_modules/@deepseek-ai/dsh-dep'))
  link(join(root, 'node_modules/ms'), join(root, 'packages/g/consumer/node_modules/ms'))
  link(join(root, 'profiles/plus/node_modules/left-pad'), join(root, 'packages/g/consumer/node_modules/left-pad'))
  link(join(root, 'vendor/cordis'), join(root, 'packages/g/consumer/node_modules/@deepseek-ai/cordis'))
  link(join(root, 'node_modules/ms'), join(root, 'packages/g/dep/node_modules/ms'))
  link(join(root, 'node_modules/commander'), join(root, 'apps/cli/node_modules/commander'))
  return root
}

/** Replace a workspace dependency symlink with an installed real-directory copy lacking its own links. */
function makeNestedCopy(root: string): string {
  const at = join(root, 'packages/g/consumer/node_modules/@deepseek-ai/dsh-dep')
  rmSync(at, { recursive: true, force: true })
  writeJson(join(at, 'package.json'), {
    name: '@deepseek-ai/dsh-dep', version: '0.0.1',
    dependencies: { ms: '2.1.3' }, peerDependencies: { '@deepseek-ai/cordis': 'workspace:~' },
  })
  return at
}

describe.skipIf(posixOnly)('repair-release-links healthy and check modes', () => {
  it('reports a healthy release without writing', () => {
    const root = makeRelease()
    const result = runGate('--release', root, '--check')
    expect(result.status, result.stdout + result.stderr).toBe(0)
    expect(result.stdout).toContain('RESULT: healthy')
    expect(result.stdout).toContain('nestedCopies=0')
  })

  it('--check names missing links and exits 1 without restoring them', () => {
    const root = makeRelease()
    rmSync(join(root, 'packages/g/dep/node_modules'), { recursive: true, force: true })
    const result = runGate('--release', root, '--check')
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('would link ms')
    expect(existsSync(join(root, 'packages/g/dep/node_modules/ms'))).toBe(false)
  })

  it('emits a machine-readable report with --json', () => {
    const root = makeRelease()
    const result = runGate('--release', root, '--check', '--json')
    const report = JSON.parse(result.stdout)
    expect(report.refused).toBe(false)
    expect(report.nestedCopies).toBe(0)
    expect(report.linksAdded).toBe(0)
  })

  it('exits 2 without a release argument', () => {
    const result = runGate('--check')
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('usage:')
  })
})

describe.skipIf(posixOnly)('repair-release-links auto-repair', () => {
  it('restores pruned workspace links and is idempotent', () => {
    const root = makeRelease()
    rmSync(join(root, 'packages/g/consumer/node_modules'), { recursive: true, force: true })
    rmSync(join(root, 'packages/g/dep/node_modules'), { recursive: true, force: true })
    rmSync(join(root, 'apps/cli/node_modules'), { recursive: true, force: true })
    const repaired = runGate('--release', root)
    expect(repaired.status, repaired.stdout + repaired.stderr).toBe(0)
    expect(repaired.stdout).toContain('RESULT: repaired')
    expect(existsSync(join(root, 'packages/g/consumer/node_modules/@deepseek-ai/dsh-dep/package.json'))).toBe(true)
    expect(existsSync(join(root, 'packages/g/consumer/node_modules/ms/package.json'))).toBe(true)
    expect(existsSync(join(root, 'packages/g/consumer/node_modules/left-pad/package.json'))).toBe(true)
    expect(existsSync(join(root, 'packages/g/dep/node_modules/ms/package.json'))).toBe(true)
    expect(existsSync(join(root, 'apps/cli/node_modules/commander/package.json'))).toBe(true)
    const again = runGate('--release', root)
    expect(again.status).toBe(0)
    expect(again.stdout).toContain('linksAdded=0')
    expect(again.stdout).toContain('RESULT: healthy')
  })

  it('gives a nested installed copy its own node_modules (the plus-134 defect)', () => {
    const root = makeRelease()
    const copy = makeNestedCopy(root)
    expect(existsSync(join(copy, 'node_modules'))).toBe(false)
    const result = runGate('--release', root)
    expect(result.status, result.stdout + result.stderr).toBe(0)
    expect(result.stdout).toContain('nestedCopies=1')
    expect(existsSync(join(copy, 'node_modules/ms/package.json'))).toBe(true)
    expect(existsSync(join(copy, 'node_modules/@deepseek-ai/cordis/package.json'))).toBe(true)
  })

  it('replaces a broken symlink with a resolving one', () => {
    const root = makeRelease()
    const broken = join(root, 'packages/g/dep/node_modules/ms')
    rmSync(broken, { force: true })
    symlinkSync(join(root, 'node_modules/.pnpm/ms@9.9.9/node_modules/ms'), broken, 'dir')
    const result = runGate('--release', root)
    expect(result.status, result.stdout + result.stderr).toBe(0)
    expect(result.stdout).toContain('linksReplaced=1')
    expect(existsSync(join(broken, 'package.json'))).toBe(true)
  })

  it('leaves a registry dependency the release does not ship to pnpm', () => {
    const root = makeRelease()
    const foreign = join(root, 'packages/g/consumer/node_modules/foreign-pkg')
    writeJson(join(foreign, 'package.json'), { name: 'foreign-pkg', version: '1.0.0', dependencies: { ms: '2.1.3' } })
    const result = runGate('--release', root)
    expect(result.status, result.stdout + result.stderr).toBe(0)
    expect(existsSync(join(foreign, 'node_modules'))).toBe(false)
  })
})

describe.skipIf(posixOnly)('repair-release-links REFUSED and soft absences', () => {
  it('REFUSES when a hard dependency has no source anywhere', () => {
    const root = makeRelease()
    const manifest = join(root, 'packages/g/consumer/package.json')
    const parsed = JSON.parse(readFileSync(manifest, 'utf8'))
    parsed.dependencies['@deepseek-ai/dsh-nonexistent'] = 'workspace:*'
    writeJson(manifest, parsed)
    const result = runGate('--release', root)
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('RESULT: REFUSED')
    expect(result.stdout).toContain('MISS @deepseek-ai/dsh-nonexistent')
    const checked = runGate('--release', root, '--check', '--json')
    expect(checked.status).toBe(1)
    expect(JSON.parse(checked.stdout).refused).toBe(true)
  })

  it('does not refuse an unresolvable optional or peer dependency', () => {
    const root = makeRelease()
    const manifest = join(root, 'packages/g/consumer/package.json')
    const parsed = JSON.parse(readFileSync(manifest, 'utf8'))
    parsed.optionalDependencies = { 'platform-only-pkg': '1.0.0' }
    parsed.peerDependencies['absent-peer'] = '1.0.0'
    writeJson(manifest, parsed)
    const result = runGate('--release', root, '--json')
    expect(result.status, result.stdout).toBe(0)
    const report = JSON.parse(result.stdout)
    expect(report.refused).toBe(false)
    expect(report.unresolvedSoft.map((entry: { name: string }) => entry.name).sort()).toEqual(['absent-peer', 'platform-only-pkg'])
  })

  it('skips a package whose os excludes this host instead of refusing its absent links', () => {
    const root = makeRelease()
    const other = process.platform === 'darwin' ? 'linux' : 'darwin'
    writeJson(join(root, 'packages/g/foreign-platform/package.json'), {
      name: '@deepseek-ai/dsh-foreign-platform', version: '0.0.1', os: [other],
      dependencies: { 'no-such-registry-pkg': '1.0.0' },
    })
    const result = runGate('--release', root, '--json')
    expect(result.status, result.stdout).toBe(0)
    const report = JSON.parse(result.stdout)
    expect(report.refused).toBe(false)
    expect(report.skippedPlatform).toBeGreaterThanOrEqual(1)
    expect(report.unresolvedHard).toEqual([])
  })
})
