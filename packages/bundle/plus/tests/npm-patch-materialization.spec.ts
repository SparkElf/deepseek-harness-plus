import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseDocument } from 'yaml'
import { materializeProfileNpmPatches } from '../src/apply.ts'

const fixtures: string[] = []
afterEach(() => { for (const f of fixtures.splice(0)) rmSync(f, { recursive: true, force: true }) })
function fixture(): string { const d = mkdtempSync(join(tmpdir(), 'dsh-plus-npm-patch-')); fixtures.push(d); return d }

const distributionDirectory = fileURLToPath(new URL('..', import.meta.url))
const distributionManifest = JSON.parse(readFileSync(join(distributionDirectory, 'package.json'), 'utf8')) as {
  version: string
  dshPlus: { runtime: { version: string }; thirdPartyPatches: Array<{ id: string; target: { kind: string; name: string; range: string } }> }
}
const runtimeVersion = distributionManifest.dshPlus.runtime.version
const npmPatch = distributionManifest.dshPlus.thirdPartyPatches.find(p => p.target.kind === 'npm')

/** A consumer directory whose node_modules resolves the real Plus distribution. */
function consumer(): string {
  const dir = fixture()
  mkdirSync(join(dir, 'node_modules', '@sparkelf'), { recursive: true })
  symlinkSync(distributionDirectory, join(dir, 'node_modules', '@sparkelf', 'dsh-plus'), 'dir')
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@sparkelf/dsh-plus', private: true }) + '\n')
  return dir
}

/** A profile projecting the npm patch target at a version satisfying its range. */
function profile(targetName: string, version: string): string {
  const dir = fixture()
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'dsh-profile-plus', private: true, dependencies: { [targetName]: version } }, null, 2) + '\n')
  writeFileSync(join(dir, 'pnpm-workspace.yaml'), 'packages:\n  - .\nautoInstallPeers: false\n')
  return dir
}

function patchedDependencies(dir: string): Record<string, string> {
  const doc = parseDocument(readFileSync(join(dir, 'pnpm-workspace.yaml'), 'utf8'))
  return (doc.toJS() as { patchedDependencies?: Record<string, string> }).patchedDependencies ?? {}
}

describe('materializeProfileNpmPatches (lockfile generation parity with apply)', () => {
  it.skipIf(npmPatch === undefined)('writes the npm patchedDependencies apply installs, copying the patch payload', () => {
    const target = npmPatch!.target
    const version = target.range.replace(/^[^\d]*/, '')
    const dir = profile(target.name, version)
    const changed = materializeProfileNpmPatches(dir, consumer(), runtimeVersion, { [target.name]: version })
    expect(changed).toBe(true)
    const patched = patchedDependencies(dir)
    const key = target.name + '@' + version
    const patchPath = patched[key]
    expect(patchPath).toBeDefined()
    expect(patchPath!.startsWith('.dsh-plus/patches/')).toBe(true)
    expect(existsSync(join(dir, patchPath!))).toBe(true)
  })

  it.skipIf(npmPatch === undefined)('negative control: a projection without materialization lacks patchedDependencies (the shipped-lockfile defect)', () => {
    const target = npmPatch!.target
    const version = target.range.replace(/^[^\d]*/, '')
    const dir = profile(target.name, version)
    // The pre-fix generator projected the manifest and pnpmfile but never materialized npm patches.
    expect(patchedDependencies(dir)).toEqual({})
  })

  it.skipIf(npmPatch === undefined)('is idempotent: a second materialization reports no change', () => {
    const target = npmPatch!.target
    const version = target.range.replace(/^[^\d]*/, '')
    const dir = profile(target.name, version)
    const dist = consumer()
    materializeProfileNpmPatches(dir, dist, runtimeVersion, { [target.name]: version })
    expect(materializeProfileNpmPatches(dir, dist, runtimeVersion, { [target.name]: version })).toBe(false)
  })

  it('writes no patchedDependencies when the distribution declares no npm patch', () => {
    const dir = profile('@anysearch/anysearch-dsh', '0.1.8')
    const empty = fixture()
    mkdirSync(join(empty, 'node_modules', '@sparkelf'), { recursive: true })
    const pkg = join(empty, 'pkg')
    mkdirSync(join(pkg, 'patches'), { recursive: true })
    writeFileSync(join(pkg, 'patches', 'demo.patch'), 'diff --git a/packages/web/web-frontend/x b/packages/web/web-frontend/x\n')
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({
      name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.282',
      dshPlus: { runtime: { version: runtimeVersion }, sourceBase: { revision: 'official-sourcebase-fixture' }, patchSet: { formatVersion: 1, entries: [{ id: 'demo', dsh: '>=0.2.0', file: './patches/demo.patch', retireWhen: 'never', target: { kind: 'dsh-source', paths: ['packages/web/web-frontend/'] } }] }, thirdPartyPatches: [] },
    }) + '\n')
    symlinkSync(pkg, join(empty, 'node_modules', '@sparkelf', 'dsh-plus'), 'dir')
    writeFileSync(join(empty, 'package.json'), JSON.stringify({ name: '@sparkelf/dsh-plus', private: true }) + '\n')
    expect(materializeProfileNpmPatches(dir, empty, runtimeVersion, { '@anysearch/anysearch-dsh': '0.1.8' })).toBe(false)
    expect(patchedDependencies(dir)).toEqual({})
  })

  it.skipIf(npmPatch === undefined)('resolves a range dependency spec before selecting the npm patch variant', () => {
    const target = npmPatch!.target
    const version = target.range.replace(/^[^\d]*/, '')
    const dir = profile(target.name, '^' + version)
    const calls: Array<[string, string]> = []
    const changed = materializeProfileNpmPatches(
      dir,
      consumer(),
      runtimeVersion,
      { [target.name]: '^' + version },
      (name, spec) => {
        calls.push([name, spec])
        return version
      },
    )
    expect(changed).toBe(true)
    expect(calls).toEqual([[target.name, '^' + version]])
    expect(patchedDependencies(dir)[target.name + '@' + version]).toBeDefined()
  })

  it.skipIf(npmPatch === undefined)('skips the variant when the resolved range version does not satisfy the patch target range', () => {
    const target = npmPatch!.target
    const version = target.range.replace(/^[^\d]*/, '')
    const dir = profile(target.name, '^' + version)
    const changed = materializeProfileNpmPatches(
      dir,
      consumer(),
      runtimeVersion,
      { [target.name]: '^' + version },
      () => '99.0.0',
    )
    expect(changed).toBe(false)
    expect(patchedDependencies(dir)).toEqual({})
  })
})
