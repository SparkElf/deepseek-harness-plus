import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
const { runApply } = await import('../src/apply.ts')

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
      '      "@sparkelf/dsh-foo":', '        specifier: ' + opts.fooSpec, '        version: 1.0.0', '',
    ].join('\n'))
  }
  return profile
}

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