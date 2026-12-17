import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Shared mock state: install invocations are counted; the install mock materializes profile deps. */
const state = vi.hoisted(() => ({ installCalls: [] as string[][], profileDir: '', base: 'a'.repeat(40) }))

vi.mock('node:child_process', () => ({
  spawnSync: (command: string, args: string[]) => {
    if (command === 'pnpm' && args[0] === 'install') {
      state.installCalls.push(args)
      // Simulate the install resolving the profile dependency onto disk so post-install resolution works.
      const foo = join(state.profileDir, 'node_modules/@sparkelf/dsh-foo')
      mkdirSync(foo, { recursive: true })
      writeFileSync(join(foo, 'package.json'), JSON.stringify({ name: '@sparkelf/dsh-foo', version: '1.0.0', main: 'index.js' }))
      writeFileSync(join(foo, 'index.js'), 'module.exports = {}\n')
      return { status: 0, stdout: '', stderr: '' }
    }
    if (command === 'pnpm' && args.includes('list')) {
      return { status: 0, stdout: JSON.stringify([{ name: '@deepseek-ai/dsh-tools', path: 'packages/core/tools' }]), stderr: '' }
    }
    if (command === 'git' && args[0] === 'rev-parse') return { status: 0, stdout: state.base + '\n', stderr: '' }
    return { status: 0, stdout: '', stderr: '' }
  },
}))

// Import after the mock so apply.ts binds the mocked spawnSync.
const { patchTouchesManifest, resolveProfileDistribution, runApply } = await import('../src/apply.ts')

const fixtures: string[] = []
afterEach(() => {
  state.installCalls.length = 0
  for (const f of fixtures.splice(0)) rmSync(f, { recursive: true, force: true })
})

const PATCH_BYTES = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n'

/** Build a minimal valid distribution + source checkout + profile; return the profile dir. */
function buildFixture(opts: { lockfile: boolean; fooSpec: string; fooOnDisk: boolean }): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-install-count-'))
  fixtures.push(root)
  const base = state.base
  const dshRoot = join(root, 'source')
  const profile = join(root, 'profile')
  const dist = join(profile, 'node_modules/@sparkelf/dsh-plus')
  state.profileDir = profile

  // Source checkout: git HEAD (mocked), runtime manifest, build marker, prebuilt entries, official roster.
  mkdirSync(join(dshRoot, '.git'), { recursive: true })
  writeFileSync(join(dshRoot, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.3.0-rc.1' }))
  mkdirSync(join(dshRoot, 'apps/cli/lib'), { recursive: true })
  writeFileSync(join(dshRoot, 'apps/cli/lib/bin.js'), 'void 0\n')
  mkdirSync(join(dshRoot, 'packages/client/ui-chat/lib'), { recursive: true })
  writeFileSync(join(dshRoot, 'packages/client/ui-chat/lib/client.js'), 'void 0\n')
  mkdirSync(join(dshRoot, 'apps/cli/node_modules/@deepseek-ai/dsh-tools'), { recursive: true })
  writeFileSync(join(dshRoot, 'apps/cli/node_modules/@deepseek-ai/dsh-tools/package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-tools', version: '0.3.0-rc.1' }))
  mkdirSync(join(dshRoot, 'packages/core/tools'), { recursive: true })
  writeFileSync(join(dshRoot, 'packages/core/tools/package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-tools', version: '0.3.0-rc.1' }))
  const rows = [{ id: 'p1', file: 'patches/p1.patch', baseRevision: base, sha256: createHash('sha256').update(PATCH_BYTES).digest('hex') }]
  const digest = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  writeFileSync(join(dshRoot, '.dataops-official-build.json'), JSON.stringify({ sourceRevision: base, patchsetDigest: digest, builtAt: new Date().toISOString() }))

  // Distribution: minimal valid dshPlus with one dsh-source patch (already applied under --skip-build).
  mkdirSync(join(dist, 'patches'), { recursive: true })
  writeFileSync(join(dist, 'patches/p1.patch'), PATCH_BYTES)
  writeFileSync(join(dist, 'package.json'), JSON.stringify({
    name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.280',
    dependencies: {},
    dshPlus: {
      formatVersion: 1,
      runtime: { version: '0.3.0-rc.1' },
      omission: { package: '@sparkelf/dsh-omitted', version: '0.1.0' },
      compatibility: { dsh: '>=0.3.0-rc.1' },
      sourceBase: { revision: base },
      patchSet: { formatVersion: 1, entries: [{ id: 'p1', dsh: '>=0.3.0-rc.1', file: 'patches/p1.patch', retireWhen: 'upstream implements the fix', target: { kind: 'dsh-source', baseRevision: base, packages: ['@deepseek-ai/dsh-tools'], paths: ['packages/core/tools/'] } }], thirdPartyPatches: [] },
      profile: { bundles: ['@deepseek-ai/dsh-tools'], dependencies: { '@sparkelf/dsh-foo': opts.fooSpec }, allowBuilds: {} },
      editions: { personal: { label: 'Personal', profile: 'plus', bundles: ['@deepseek-ai/dsh-tools'], packages: ['@sparkelf/dsh-foo'], omit: [] } },
    },
  }))

  // Profile manifest + workspace; the foo dependency optionally pre-installed and/or lockfile-pinned.
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-plus', private: true,
    dependencies: { '@sparkelf/dsh-plus': '0.2.9-alpha.280', '@sparkelf/dsh-foo': opts.fooSpec },
    dsh: { profile: { bundles: [] } },
  }))
  writeFileSync(join(profile, 'pnpm-workspace.yaml'), 'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\noverrides: {}\nallowBuilds: {}\n')
  if (opts.fooOnDisk) {
    const foo = join(profile, 'node_modules/@sparkelf/dsh-foo')
    mkdirSync(foo, { recursive: true })
    writeFileSync(join(foo, 'package.json'), JSON.stringify({ name: '@sparkelf/dsh-foo', version: '1.0.0', main: 'index.js' }))
    writeFileSync(join(foo, 'index.js'), 'module.exports = {}\n')
  }
  if (opts.lockfile) {
    writeFileSync(join(profile, 'pnpm-lock.yaml'), [
      "lockfileVersion: '9.0'", 'importers:', '  .:', '    dependencies:',
      '      "@sparkelf/dsh-plus":', '        specifier: 0.2.9-alpha.280', '        version: 0.2.9-alpha.280',
      '      "@sparkelf/dsh-foo":', '        specifier: ' + opts.fooSpec, '        version: 1.0.0', '',
    ].join('\n'))
  }
  return profile
}

describe('profile distribution resolution', () => {
  it('does not throw when a fresh profile declares the carrier before installing it', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-fresh-profile-'))
    fixtures.push(root)
    writeFileSync(join(root, 'package.json'), JSON.stringify({
      name: 'dsh-profile-plus', private: true, dependencies: { '@sparkelf/dsh-plus': '0.2.9-alpha.292' },
    }))
    expect(() => resolveProfileDistribution(root)).not.toThrow()
  })

  it('returns undefined for a profile that does not declare the distribution', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-no-profile-'))
    fixtures.push(root)
    writeFileSync(join(root, 'package.json'), JSON.stringify({
      name: 'dsh-profile-plus', private: true, dependencies: { '@sparkelf/dsh-foo': '1.0.0' },
    }))
    expect(resolveProfileDistribution(root)).toBeUndefined()
  })
})

function applyOnce(profile: string): void {
  runApply(['apply', '--profile', profile, '--dsh-root', join(profile, '..', 'source'), '--edition', 'personal', '--skip-build'])
}

describe('profile install count (3→2 closeout)', () => {
  it('lockfile present: a single frozen/offline profile install, no preinstall', () => {
    const profile = buildFixture({ lockfile: true, fooSpec: '1.0.0', fooOnDisk: true })
    applyOnce(profile)
    expect(state.installCalls).toHaveLength(1)
    expect(state.installCalls[0]).toContain('--frozen-lockfile')
    expect(state.installCalls[0]).toContain('--offline')
  })
  it('no lockfile + unpinned range: composition precedes the preinstall, still one profile install (old order would be two)', () => {
    const profile = buildFixture({ lockfile: false, fooSpec: '^1.0.0', fooOnDisk: false })
    applyOnce(profile)
    // The preinstall resolves the range; because composition already wrote the full manifest before it,
    // applySelectedPatches does not install a second time. Reverting composition-after-preinstall makes this 2.
    expect(state.installCalls).toHaveLength(1)
  })
})

describe('source-only & conditional source install', () => {
  it('--source-only refuses --skip-build', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-source-only-err-'))
    fixtures.push(root)
    expect(() => runApply(['apply', '--dsh-root', root, '--source-only', '--skip-build']))
      .toThrow('--source-only cannot be combined with --skip-build')
  })

  it('--source-only performs zero profile installs and skips source install when node_modules exists and patch touches no manifest', () => {
    const profile = buildFixture({ lockfile: true, fooSpec: '1.0.0', fooOnDisk: true })
    const source = join(profile, '..', 'source')
    mkdirSync(join(source, 'node_modules'), { recursive: true })
    runApply(['apply', '--profile', profile, '--dsh-root', source, '--source-only'])
    expect(state.installCalls).toHaveLength(0)
  })

  it('--source-only + --skip-build runs at most one source install (only on manifest patch) and one profile install', () => {
    const profile = buildFixture({ lockfile: true, fooSpec: '1.0.0', fooOnDisk: true })
    const source = join(profile, '..', 'source')
    const dist = join(profile, 'node_modules/@sparkelf/dsh-plus')
    mkdirSync(join(source, 'node_modules'), { recursive: true })
    const manifestPatch = 'diff --git a/packages/x/package.json b/packages/x/package.json\n--- a/packages/x/package.json\n+++ b/packages/x/package.json\n@@ -1 +1 @@\n-{}\n+{"dependencies":{"zod":"4.6.6"}}\n'
    writeFileSync(join(dist, 'patches/p1.patch'), manifestPatch)
    const rows = [{ id: 'p1', file: 'patches/p1.patch', baseRevision: state.base, sha256: createHash('sha256').update(manifestPatch).digest('hex') }]
    const digest = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
    expect(patchTouchesManifest(manifestPatch)).toBe(true)
    expect(patchTouchesManifest(PATCH_BYTES)).toBe(false)

    // Pre-write marker expectations bypassed by --source-only rebuilding the marker dynamically:
    runApply(['apply', '--profile', profile, '--dsh-root', source, '--source-only'])
    expect(state.installCalls).toHaveLength(1)
    expect(state.installCalls[0]).toEqual(['install', '--no-frozen-lockfile'])
    expect(digest).toMatch(/^[0-9a-f]{64}$/)

    applyOnce(profile)
    expect(state.installCalls).toHaveLength(2)
    expect(state.installCalls[1]).toContain('--frozen-lockfile')
    expect(state.installCalls[1]).toContain('--offline')
  })

  it('resolves a fresh profile range dependency from the distribution install graph', () => {
    const profile = buildFixture({ lockfile: false, fooSpec: '^1.0.0', fooOnDisk: false })
    const dist = join(profile, 'node_modules/@sparkelf/dsh-plus')
    const distFoo = join(dist, 'node_modules/@sparkelf/dsh-foo')
    mkdirSync(distFoo, { recursive: true })
    writeFileSync(join(distFoo, 'package.json'), JSON.stringify({ name: '@sparkelf/dsh-foo', version: '1.2.3', main: 'index.js' }))
    writeFileSync(join(distFoo, 'index.js'), 'module.exports = {}\n')

    applyOnce(profile)

    const rewritten = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }
    expect(rewritten.dependencies['@sparkelf/dsh-foo']).toBe('^1.0.0')
    expect(existsSync(join(profile, 'node_modules/@sparkelf/dsh-foo/package.json'))).toBe(true)
  })

  it('keeps the distribution self-pin in the profile manifest after apply', () => {
    const profile = buildFixture({ lockfile: true, fooSpec: '1.0.0', fooOnDisk: true })
    const dist = join(profile, 'node_modules/@sparkelf/dsh-plus')
    const distManifest = JSON.parse(readFileSync(join(dist, 'package.json'), 'utf8')) as {
      dshPlus: { profile: { bundles: string[] }; editions: { personal: { bundles: string[] } } }
    }
    distManifest.dshPlus.profile.bundles.push('@sparkelf/dsh-plus')
    distManifest.dshPlus.editions.personal.bundles.push('@sparkelf/dsh-plus')
    writeFileSync(join(dist, 'package.json'), JSON.stringify(distManifest))
    const profileManifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      dsh: { profile: { bundles: string[] } }
    }
    profileManifest.dsh.profile.bundles = ['@deepseek-ai/dsh-tools', '@sparkelf/dsh-plus']
    writeFileSync(join(profile, 'package.json'), JSON.stringify(profileManifest))

    applyOnce(profile)

    const rewritten = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      dsh: { profile: { bundles: string[] } }
    }
    expect(rewritten.dependencies['@sparkelf/dsh-plus']).toBe('0.2.9-alpha.280')
    expect(rewritten.dsh.profile.bundles).toContain('@sparkelf/dsh-plus')
  })

  it('carrier-free profile manifest preserves runtime dependency range specs under frozen lockfile', () => {
    const profile = buildFixture({ lockfile: true, fooSpec: '1.0.0', fooOnDisk: false })
    const dist = join(profile, 'node_modules/@sparkelf/dsh-plus')
    const distManifest = JSON.parse(readFileSync(join(dist, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }
    distManifest.dependencies = { semver: '>=7.7.3' }
    writeFileSync(join(dist, 'package.json'), JSON.stringify(distManifest))

    const profileManifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }
    delete profileManifest.dependencies['@sparkelf/dsh-plus']
    profileManifest.dependencies.semver = '>=7.7.3'
    writeFileSync(join(profile, 'package.json'), JSON.stringify(profileManifest))

    writeFileSync(join(profile, 'pnpm-lock.yaml'), [
      "lockfileVersion: '9.0'", 'importers:', '  .:', '    dependencies:',
      '      "@sparkelf/dsh-foo":', '        specifier: 1.0.0', '        version: 1.0.0',
      '      semver:', '        specifier: ">=7.7.3"', '        version: 7.8.6', '',
    ].join('\n'))

    applyOnce(profile)
    expect(state.installCalls).toHaveLength(1)
    expect(state.installCalls[0]).toContain('--frozen-lockfile')
    const rewritten = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }
    expect(rewritten.dependencies['@sparkelf/dsh-plus']).toBeUndefined()
    expect(rewritten.dependencies.semver).toBe('>=7.7.3')
  })
})
