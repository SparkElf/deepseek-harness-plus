import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  baselineFromDistribution,
  detectProfileEdition,
  distributionPatchSetDigest,
  mergeBaselineDependencies,
  planDistributionUpgrade,
  readPlusBaseline,
  writeDistributionUpgrade,
  writePlusBaseline,
  PLUS_BASELINE_FILENAME,
} from '../src/baseline.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-baseline-'))
  roots.push(root)
  return root
}

function distribution(opts: { revision?: string; patch?: string; version?: string } = {}): string {
  const root = scratch()
  const directory = join(root, 'distribution')
  mkdirSync(join(directory, 'patches'), { recursive: true })
  writeFileSync(join(directory, 'patches', 'demo.patch'), opts.patch ?? 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n')
  writeFileSync(join(directory, 'package.json'), JSON.stringify({
    name: '@sparkelf/dsh-plus',
    version: opts.version ?? '0.2.9-alpha.290',
    dependencies: {
      '@sparkelf/dsh-foo': '^1.0.0',
      '@sparkelf/dsh-runtime': '^0.2.0',
      semver: '>=7.7.3',
    },
    dshPlus: {
      formatVersion: 1,
      compatibility: { dsh: '>=0.3.0-rc.1' },
      runtime: { version: '0.3.0-rc.1' },
      omission: { package: '@sparkelf/dsh-omitted', version: '0.1.0' },
      sourceBase: { revision: opts.revision ?? 'a'.repeat(40) },
      profile: {
        bundles: ['@deepseek-ai/dsh-base', '@sparkelf/dsh-foo'],
        dependencies: { '@sparkelf/dsh-team': '0.5.0' },
        allowBuilds: {},
      },
      patchSet: {
        formatVersion: 1,
        entries: [{
          id: 'demo',
          dsh: '>=0.3.0-rc.1',
          file: 'patches/demo.patch',
          retireWhen: 'never',
          target: { kind: 'dsh-source', baseRevision: opts.revision ?? 'a'.repeat(40), packages: ['@deepseek-ai/dsh-base'], paths: ['packages/bundle/base/'] },
        }],
      },
      editions: {
        personal: {
          label: '个人版',
          profile: 'plus',
          bundles: ['@deepseek-ai/dsh-base', '@sparkelf/dsh-foo'],
          packages: ['@sparkelf/dsh-foo'],
          omit: [],
        },
        team: {
          label: '团队版',
          profile: 'plus',
          bundles: ['@deepseek-ai/dsh-base', '@sparkelf/dsh-foo', '@sparkelf/dsh-team'],
          packages: ['@sparkelf/dsh-foo', '@sparkelf/dsh-team'],
          omit: [],
        },
      },
    },
  }, null, 2) + '\n')
  return directory
}

function profile(dependencies: Record<string, string>): string {
  const root = scratch()
  const directory = join(root, 'profile')
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'package.json'), JSON.stringify({
    name: 'dsh-profile-plus',
    private: true,
    type: 'module',
    dependencies,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@sparkelf/dsh-foo'], patchReload: 'live' } },
  }, null, 2) + '\n')
  return directory
}

describe('baseline dependency merge', () => {
  it('adds new baseline packages, drops matched old packages, and preserves user overrides', () => {
    const result = mergeBaselineDependencies(
      {
        '@sparkelf/dsh-plus': '1.0.0',
        '@sparkelf/dsh-foo': '^0.9.0',
        '@sparkelf/dsh-team': '0.5.0',
        '@sparkelf/dsh-user': '2.0.0',
        '@sparkelf/dsh-pinned': '1.0.0',
      },
      {
        '@sparkelf/dsh-foo': '^0.9.0',
        '@sparkelf/dsh-team': '0.5.0',
        '@sparkelf/dsh-pinned': '1.0.0',
      },
      {
        '@sparkelf/dsh-foo': '^1.0.0',
        '@sparkelf/dsh-new': '^3.0.0',
        '@sparkelf/dsh-pinned': '1.1.0',
      },
    )
    expect(result.changed).toBe(true)
    expect(result.dependencies).toEqual({
      '@sparkelf/dsh-plus': '1.0.0',
      '@sparkelf/dsh-foo': '^1.0.0',
      '@sparkelf/dsh-user': '2.0.0',
      '@sparkelf/dsh-pinned': '1.1.0',
      '@sparkelf/dsh-new': '^3.0.0',
    })
  })

  it('keeps a user override of a package the new baseline dropped', () => {
    const result = mergeBaselineDependencies(
      { '@sparkelf/dsh-team': '0.6.0' },
      { '@sparkelf/dsh-team': '0.5.0' },
      {},
    )
    expect(result).toEqual({ dependencies: { '@sparkelf/dsh-team': '0.6.0' }, changed: false })
  })
})

describe('baseline record', () => {
  it('snapshots the projected edition ranges plus runtime dependencies', () => {
    const dir = distribution()
    const baseline = baselineFromDistribution(dir, 'personal')
    expect(baseline.plusVersion).toBe('0.2.9-alpha.290')
    expect(baseline.sourceBase).toBe('a'.repeat(40))
    expect(baseline.dependencies).toEqual({
      '@sparkelf/dsh-foo': '^1.0.0',
      '@sparkelf/dsh-runtime': '^0.2.0',
      semver: '>=7.7.3',
    })
    expect(baseline.patchSetDigest).toBe(distributionPatchSetDigest(dir))
  })

  it('changes the patch digest when a patch payload byte changes', () => {
    const before = distributionPatchSetDigest(distribution({ patch: 'diff --git a/x b/x\n' }))
    const after = distributionPatchSetDigest(distribution({ patch: 'diff --git a/x b/x\n@@ -1 +1 @@\n-a\n+b\n' }))
    expect(before).not.toBe(after)
  })

  it('writes and reads the profile baseline record', () => {
    const dir = profile({})
    const baseline = baselineFromDistribution(distribution(), 'personal')
    writePlusBaseline(dir, baseline)
    expect(existsSync(join(dir, PLUS_BASELINE_FILENAME))).toBe(true)
    expect(readPlusBaseline(dir)).toEqual(baseline)
  })
})

describe('whole-distribution upgrade plan', () => {
  it('detects the personal and team editions from the profile dependency set', () => {
    const dir = distribution()
    expect(detectProfileEdition(dir, { '@sparkelf/dsh-foo': '^1.0.0' })).toBe('personal')
    expect(detectProfileEdition(dir, { '@sparkelf/dsh-foo': '^1.0.0', '@sparkelf/dsh-team': '0.5.0' })).toBe('team')
  })

  it('needs apply only when sourceBase or the patch digest changed', () => {
    const dir = distribution()
    const profileDirectory = profile({
      '@sparkelf/dsh-foo': '^0.9.0',
      '@sparkelf/dsh-team': '0.5.0',
      '@sparkelf/dsh-plus': '0.2.9-alpha.289',
    })
    const previous = {
      ...baselineFromDistribution(dir, 'personal'),
      dependencies: { '@sparkelf/dsh-foo': '^0.9.0', '@sparkelf/dsh-team': '0.5.0', semver: '>=7.7.3' },
    }
    const same = planDistributionUpgrade(profileDirectory, dir, { previousBaseline: previous, editionId: 'personal' })
    expect(same.needsApply).toBe(false)
    const newPatch = distribution({ version: '0.2.9-alpha.291', patch: 'diff --git a/x b/x\n@@ -1 +1 @@\n-other\n+changed\n' })
    const patchPlan = planDistributionUpgrade(profileDirectory, newPatch, { previousBaseline: previous, editionId: 'personal' })
    expect(patchPlan.needsApply).toBe(true)
    expect(patchPlan.dependencies).toMatchObject({
      '@sparkelf/dsh-foo': '^1.0.0',
      '@sparkelf/dsh-runtime': '^0.2.0',
      '@sparkelf/dsh-plus': '0.2.9-alpha.289',
    })
    expect(patchPlan.dependencies['@sparkelf/dsh-team']).toBeUndefined()
    expect(patchPlan.bundles).toContain('@sparkelf/dsh-foo')
  })

  it('writes merged dependencies, new bundles, and optionally the baseline record', () => {
    const dir = distribution({ version: '0.2.9-alpha.291' })
    const profileDirectory = profile({
      '@sparkelf/dsh-foo': '^0.9.0',
      '@sparkelf/dsh-team': '0.5.0',
      '@sparkelf/dsh-plus': '0.2.9-alpha.290',
    })
    const previous = {
      ...baselineFromDistribution(distribution(), 'personal'),
      dependencies: { '@sparkelf/dsh-foo': '^0.9.0', '@sparkelf/dsh-team': '0.5.0', semver: '>=7.7.3' },
    }
    const plan = planDistributionUpgrade(profileDirectory, dir, { previousBaseline: previous, editionId: 'personal' })
    expect(writeDistributionUpgrade(profileDirectory, plan, { writeBaseline: false })).toBe(true)
    const manifest = JSON.parse(readFileSync(join(profileDirectory, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      dsh: { profile: { bundles: string[] } }
    }
    expect(manifest.dependencies['@sparkelf/dsh-foo']).toBe('^1.0.0')
    expect(manifest.dependencies['@sparkelf/dsh-plus']).toBe('0.2.9-alpha.290')
    expect(manifest.dsh.profile.bundles).toEqual(['@deepseek-ai/dsh-base', '@sparkelf/dsh-foo'])
    expect(existsSync(join(profileDirectory, PLUS_BASELINE_FILENAME))).toBe(false)
    writePlusBaseline(profileDirectory, plan.baseline)
    expect(readPlusBaseline(profileDirectory)?.plusVersion).toBe('0.2.9-alpha.291')
  })
})
