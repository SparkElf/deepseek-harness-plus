import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applyProfileNpmPatches } from '../src/profile.ts'
import { readPatchSet } from '../src/patch-set.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** One throwaway directory removed after the test. */
function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-patch-'))
  roots.push(root)
  return root
}

/**
 * Build a distribution carrying one npm patch and the package it patches.
 *
 * The patch changes a marker line, which is what the assertions read: the point is
 * that a start applies the bytes, not that a particular file changed.
 * @returns the distribution and profile directories.
 */
function installation(): { distribution: string; profile: string; patched: string } {
  const root = scratch()
  const distribution = join(root, 'distribution')
  const profile = join(root, 'profile')
  const target = join(profile, 'node_modules', 'demo-target')

  mkdirSync(join(distribution, 'patches'), { recursive: true })
  mkdirSync(target, { recursive: true })
  // The patch set is embedded in the distribution: an npm patch is an entry whose target names
  // the installed package and whose payload lives beside the manifest.
  writeFileSync(join(distribution, 'package.json'), JSON.stringify({
    name: '@sparkelf/dsh-plus',
    version: '1.0.0',
    dshPlus: {
      sourceBase: { revision: 'a'.repeat(40) },
      patchSet: {
        formatVersion: 1,
        entries: [{
          id: 'demo',
          dsh: '>=0.1.0',
          file: './patches/demo.patch',
          retireWhen: 'the demo target ships this behavior',
          target: { kind: 'npm', name: 'demo-target', range: '1.0.0' },
        }],
      },
    },
  }))
  const file = join(target, 'index.js')
  writeFileSync(join(target, 'package.json'), JSON.stringify({ name: 'demo-target', version: '1.0.0' }))
  writeFileSync(file, 'const value = "original"\n')
  writeFileSync(join(distribution, 'patches', 'demo.patch'), [
    'diff --git a/index.js b/index.js',
    '--- a/index.js',
    '+++ b/index.js',
    '@@ -1 +1 @@',
    '-const value = "original"',
    '+const value = "patched"',
    '',
  ].join('\n'))
  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-plus',
    private: true,
    dependencies: { '@sparkelf/dsh-plus': '1.0.0' },
  }))
  return { distribution, profile, patched: file }
}

describe('applyProfileNpmPatches', () => {
  it('applies a declared npm patch to the installed package', () => {
    // A standalone installation runs no apply step, so this is the only owner the
    // npm half of the patch set has; without it a published patch never reaches the
    // copy the launcher loads.
    const { distribution, profile, patched } = installation()
    const applied = applyProfileNpmPatches(distribution, profile)
    expect(applied).toHaveLength(1)
    expect(readFileSync(patched, 'utf8')).toContain('patched')
  })

  it('leaves an already patched package alone', () => {
    // A start runs on every launch and a reinstall restores the published bytes, so
    // the second run must be a no-op rather than a failure.
    const { distribution, profile, patched } = installation()
    applyProfileNpmPatches(distribution, profile)
    expect(applyProfileNpmPatches(distribution, profile)).toHaveLength(0)
    expect(readFileSync(patched, 'utf8')).toContain('patched')
  })

  it('names an uninstalled target instead of failing silently', () => {
    const { distribution, profile } = installation()
    rmSync(join(profile, 'node_modules', 'demo-target'), { recursive: true, force: true })
    expect(() => applyProfileNpmPatches(distribution, profile))
      .toThrow(/demo-target is not installed under/u)
  })

  it('skips a source target, which needs an official checkout', () => {
    // The standalone installation has no DSH source tree, so a source variant is not
    // this function's work; treating it as npm work would fail every start.
    const { distribution, profile, patched } = installation()
    const manifestPath = join(distribution, 'package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      dshPlus: { patchSet: { entries: { target: { kind: string } }[] } }
    }
    Object.assign(manifest.dshPlus.patchSet.entries[0]!.target, {
      kind: 'dsh-source',
      packages: ['@deepseek-ai/dsh-demo'],
      paths: ['packages/demo/'],
    })
    writeFileSync(manifestPath, JSON.stringify(manifest))
    expect(applyProfileNpmPatches(distribution, profile)).toHaveLength(0)
    expect(readFileSync(patched, 'utf8')).toContain('original')
  })
})

describe('readPatchSet source target packages', () => {
  /** A distribution carrying one dsh-source entry with the given target. */
  function distributionWithSourceEntry(target: Record<string, unknown>): { distribution: string; manifest: Record<string, unknown> } {
    const root = scratch()
    const distribution = join(root, 'distribution')
    mkdirSync(join(distribution, 'patches'), { recursive: true })
    writeFileSync(join(distribution, 'patches', 'prose.patch'), [
      'diff --git a/packages/AGENTS.md b/packages/AGENTS.md',
      '--- a/packages/AGENTS.md',
      '+++ b/packages/AGENTS.md',
      '@@ -1 +1 @@',
      '-old',
      '+new',
      '',
    ].join('\n'))
    const manifest = {
      name: '@sparkelf/dsh-plus',
      version: '1.0.0',
      dshPlus: {
        sourceBase: { revision: 'a'.repeat(40) },
        patchSet: {
          formatVersion: 1,
          entries: [{
            id: 'prose',
            dsh: '>=0.1.0',
            file: './patches/prose.patch',
            retireWhen: 'upstream ships this prose',
            target,
          }],
        },
      },
    }
    writeFileSync(join(distribution, 'package.json'), JSON.stringify(manifest))
    return { distribution, manifest }
  }

  it('accepts a source-carried (republish:false) entry that names no workspace package', () => {
    const { distribution, manifest } = distributionWithSourceEntry({
      kind: 'dsh-source', paths: ['packages/'], republish: false, reason: 'group prose names no workspace package',
    })
    const patchSet = readPatchSet(distribution, manifest)
    expect(patchSet.entries[0]!.target.kind).toBe('dsh-source')
  })

  it('rejects a republishing entry with empty packages', () => {
    const { distribution, manifest } = distributionWithSourceEntry({
      kind: 'dsh-source', paths: ['packages/demo/'], packages: [],
    })
    expect(() => readPatchSet(distribution, manifest)).toThrow(/packages must be a non-empty array/)
  })
})
