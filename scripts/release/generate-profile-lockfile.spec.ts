import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
// @ts-expect-error The generator is runtime JavaScript without declaration artifacts.
import { absolutizeFileSpecs, applyOfficialSourcePatches, excludeCarrierSelfPin, generateAll, generateEdition, materializeOfficialCheckout } from './generate-profile-lockfile.mjs'
import { readOfficialRoster, writeProfilePnpmfile } from '../../packages/bundle/plus/src/profile-pnpmfile.ts'
import { materializeProfileNpmPatches } from '../../packages/bundle/plus/src/apply.ts'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
function scratch(): string { const d = mkdtempSync(join(tmpdir(), 'gen-lockfile-spec-')); dirs.push(d); return d }

const OFFICIAL_ROSTER = ['@deepseek-ai/dsh-session', '@deepseek-ai/dsh-tools']
const PATCHED_OFFICIAL = '@deepseek-ai/dsh-residual-official'
const PATCHED_OFFICIAL_ROSTER = [...OFFICIAL_ROSTER, PATCHED_OFFICIAL].sort()

/** A distribution fixture with a built CLI stub, a pinned sourceBase, and two editions. */
function distributionFixture(): string {
  const dist = scratch()
  mkdirSync(join(dist, 'lib'), { recursive: true })
  writeFileSync(join(dist, 'lib/bin.js'), 'void 0\n')
  mkdirSync(join(dist, 'patches'), { recursive: true })
  writeFileSync(join(dist, 'patches', 'demo.patch'), [
    'diff --git a/packages/core/residual-official/package.json b/packages/core/residual-official/package.json',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/packages/core/residual-official/package.json',
    '@@ -0,0 +1,4 @@',
    '+{',
    '+  "name": "' + PATCHED_OFFICIAL + '",',
    '+  "version": "0.3.0-rc.1"',
    '+}',
    '',
  ].join('\n'))
  writeFileSync(join(dist, 'package.json'), JSON.stringify({
    name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.280',
    dshPlus: {
      runtime: { version: '0.3.0-rc.1' },
      sourceBase: { revision: 'official-sourcebase-revision-fixture' },
      patchSet: { formatVersion: 1, entries: [{ id: 'demo', dsh: '>=0.2.0', file: './patches/demo.patch', retireWhen: 'never', target: { kind: 'dsh-source', paths: ['packages/web/web-frontend/'] } }] },
      editions: { personal: {}, 'intranet-team': {} },
    },
  }))
  mkdirSync(join(dist, 'node_modules', '@sparkelf'), { recursive: true })
  symlinkSync(dist, join(dist, 'node_modules', '@sparkelf', 'dsh-plus'), 'dir')
  return dist
}

/** A bare official source tree whose workspace roster `pnpm -r list` enumerates without install. */
function officialWorkspaceFixture(dest: string): void {
  mkdirSync(dest, { recursive: true })
  writeFileSync(join(dest, 'package.json'), JSON.stringify({ name: 'official-fixture', version: '0.3.0-rc.1', private: true }) + '\n')
  writeFileSync(join(dest, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*/*\n')
  for (const [dir, name] of [['packages/core/tools', '@deepseek-ai/dsh-tools'], ['packages/core/session', '@deepseek-ai/dsh-session'], ['packages/bundle/plus', '@sparkelf/dsh-plus']] as const) {
    mkdirSync(join(dest, dir), { recursive: true })
    writeFileSync(join(dest, dir, 'package.json'), JSON.stringify({ name, version: '0.3.0-rc.1' }) + '\n')
  }
}

/**
 * Mock CLI runner: writes the edition projection — officials already excluded — and, when
 * `--official-roster-from` is present, writes the pnpmfile through the product's own writer and
 * roster enumeration, exactly as the real `manifest` command does. The sink captures the written
 * bytes for the checksum-parity assertions.
 */
function mockCli(sink?: { pnpmfile?: string }) {
  return (_command: string, args: string[]) => {
    const out = args[args.indexOf('--out') + 1]!
    const edition = args[args.indexOf('--edition') + 1]!
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'package.json'), JSON.stringify({
      name: 'dsh-profile-' + edition, private: true,
      dependencies: {
        '@sparkelf/dsh-plus': '0.2.9-alpha.280',
        '@sparkelf/dsh-knowledge-base': '0.6.81',
        semver: '7.7.3',
      },
    }, null, 2))
    writeFileSync(join(out, 'pnpm-workspace.yaml'), 'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\noverrides: {}\n')
    let officialRoster: number | undefined
    const rosterFrom = args.indexOf('--official-roster-from')
    if (rosterFrom !== -1) {
      const roster = readOfficialRoster(args[rosterFrom + 1]!)
      writeProfilePnpmfile(out, roster)
      officialRoster = roster.length
      if (sink) sink.pnpmfile = readFileSync(join(out, '.pnpmfile.cjs'), 'utf8')
    }
    materializeProfileNpmPatches(out, args[args.indexOf('--distribution') + 1]!, '0.3.0-rc.1', { '@sparkelf/dsh-plus': '0.2.9-alpha.280', '@sparkelf/dsh-knowledge-base': '0.6.81', semver: '7.7.3' })
    return { status: 0, stdout: JSON.stringify({ profile: 'dsh-profile-' + edition, ...(officialRoster === undefined ? {} : { officialRoster }) }), stderr: '' }
  }
}

/**
 * Mock pnpm runner: for --lockfile-only it simulates the self-pin chicken-egg — a manifest still
 * carrying the unpublished carrier self-pin fails with ERR_PNPM_NO_MATCHING_VERSION, otherwise it
 * writes a lockfile mirroring the manifest dependencies.
 */
function mockPnpm() {
  return (_command: string, args: string[]) => {
    const dir = args[args.indexOf('--dir') + 1]!
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }
    if (manifest.dependencies['@sparkelf/dsh-plus'] !== undefined) {
      return { status: 1, stdout: '', stderr: 'ERR_PNPM_NO_MATCHING_VERSION No matching version found for @sparkelf/dsh-plus@0.2.9-alpha.280' }
    }
    const deps = Object.keys(manifest.dependencies).map(n => '      ' + JSON.stringify(n) + ':\n        specifier: ' + manifest.dependencies[n] + '\n        version: ' + manifest.dependencies[n]).join('\n')
    writeFileSync(join(dir, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n" + deps + '\n')
    return { status: 0, stdout: '', stderr: '' }
  }
}

/** Mock git/tar runner: the archive probe succeeds and extraction materializes the official fixture. */
function mockGit(catFileStatus = 0) {
  return (command: string, args: string[], _opts: { input?: Buffer } = {}) => {
    if (command === 'git' && args.includes('cat-file')) return { status: catFileStatus, stdout: '', stderr: '' }
    if (command === 'git' && args.includes('archive')) return { status: 0, stdout: Buffer.from('official-archive-fixture'), stderr: '' }
    if (command === 'tar') {
      officialWorkspaceFixture(args[args.indexOf('-C') + 1]!)
      return { status: 0, stdout: '', stderr: '' }
    }
    if (command === 'git' && args.includes('apply')) {
      const result = spawnSync('git', args, { encoding: 'utf8' })
      if (result.status !== 0) throw new Error('mockGit apply failed: ' + result.stderr)
      return { status: 0, stdout: '', stderr: '' }
    }
    throw new Error('unexpected command in mockGit: ' + command)
  }
}

function sha256(text: string): string {
  return 'sha256-' + createHash('sha256').update(text).digest('base64')
}

describe('materializeOfficialCheckout', () => {
  it('extracts the pinned revision into a bare tree the roster enumeration reads', () => {
    const dest = scratch()
    materializeOfficialCheckout('/repo', 'official-sourcebase-revision-fixture', dest, mockGit())
    expect(readOfficialRoster(dest)).toEqual(OFFICIAL_ROSTER)
  }, 60_000)
  it('refuses when the fork repository does not hold the pinned revision', () => {
    expect(() => materializeOfficialCheckout('/repo', '0000000000000000000000000000000000000000', scratch(), mockGit(1)))
      .toThrow(/not present in \/repo/u)
  })
})

describe('applyOfficialSourcePatches', () => {
  it('applies the source patches to the materialized tree so added officials join the roster', () => {
    const dist = distributionFixture()
    const dest = scratch()
    officialWorkspaceFixture(dest)
    expect(readOfficialRoster(dest)).toEqual(OFFICIAL_ROSTER)
    expect(applyOfficialSourcePatches(dest, dist, mockGit())).toEqual(['demo'])
    expect(readOfficialRoster(dest)).toEqual(PATCHED_OFFICIAL_ROSTER)
  }, 60_000)
  it('skips source patches whose dsh range excludes the checkout version', () => {
    const dist = distributionFixture()
    const manifestPath = join(dist, 'package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    manifest.dshPlus.patchSet.entries[0].dsh = '>=9.0.0'
    writeFileSync(manifestPath, JSON.stringify(manifest))
    const dest = scratch()
    officialWorkspaceFixture(dest)
    expect(applyOfficialSourcePatches(dest, dist, mockGit())).toEqual([])
    expect(readOfficialRoster(dest)).toEqual(OFFICIAL_ROSTER)
  }, 60_000)
  it('fails loudly when a declared source patch is missing', () => {
    const dist = distributionFixture()
    rmSync(join(dist, 'patches', 'demo.patch'))
    const dest = scratch()
    officialWorkspaceFixture(dest)
    expect(() => applyOfficialSourcePatches(dest, dist, mockGit())).toThrow(/does not exist/u)
  }, 60_000)
})

describe('generation-time and apply-time pnpmfile checksum parity', () => {
  it('positive control: the shipped pnpmfile checksum equals the consumer checksum after source patches', () => {
    const dist = distributionFixture()
    const out = scratch()
    const sink: { pnpmfile?: string } = {}
    const result = generateEdition({ distribution: dist, edition: 'personal', outDir: out, root: '/repo', runCli: mockCli(sink), runPnpm: mockPnpm(), runGit: mockGit(), log: () => {} })
    expect(result.officials).toBe(PATCHED_OFFICIAL_ROSTER.length)
    expect(sink.pnpmfile).toBeDefined()
    // Consumer side: materialize the pinned revision, apply the distribution's source patches
    // (as `dsh-plus apply --source-only` does), then enumerate the patched official roster and
    // write the pnpmfile through the same product writer.
    const consumerRoot = scratch()
    officialWorkspaceFixture(consumerRoot)
    expect(applyOfficialSourcePatches(consumerRoot, dist, mockGit())).toEqual(['demo'])
    expect(readOfficialRoster(consumerRoot)).toEqual(PATCHED_OFFICIAL_ROSTER)
    const applySide = scratch()
    writeProfilePnpmfile(applySide, readOfficialRoster(consumerRoot))
    expect(sha256(sink.pnpmfile!)).toBe(sha256(readFileSync(join(applySide, '.pnpmfile.cjs'), 'utf8')))
  }, 60_000)

  it('negative control: the bare roster without source patches yields a different checksum', () => {
    const dist = distributionFixture()
    const sink: { pnpmfile?: string } = {}
    generateEdition({ distribution: dist, edition: 'personal', outDir: scratch(), root: '/repo', runCli: mockCli(sink), runPnpm: mockPnpm(), runGit: mockGit(), log: () => {} })
    const bareRoot = scratch()
    officialWorkspaceFixture(bareRoot)
    expect(readOfficialRoster(bareRoot)).toEqual(OFFICIAL_ROSTER)
    const bareSide = scratch()
    writeProfilePnpmfile(bareSide, readOfficialRoster(bareRoot))
    expect(sha256(sink.pnpmfile!)).not.toBe(sha256(readFileSync(join(bareSide, '.pnpmfile.cjs'), 'utf8')))
  }, 60_000)

  it('negative control: a roster superset (fork-roster drift) changes the checksum', () => {
    const dist = distributionFixture()
    const sink: { pnpmfile?: string } = {}
    generateEdition({ distribution: dist, edition: 'personal', outDir: scratch(), root: '/repo', runCli: mockCli(sink), runPnpm: mockPnpm(), runGit: mockGit(), log: () => {} })
    const drifted = scratch()
    writeProfilePnpmfile(drifted, [...OFFICIAL_ROSTER, '@deepseek-ai/dsh-extra'])
    expect(sha256(sink.pnpmfile!)).not.toBe(sha256(readFileSync(join(drifted, '.pnpmfile.cjs'), 'utf8')))
  }, 60_000)

  it('negative control: a second generator-owned template changes the checksum even with the same roster', () => {
    const dist = distributionFixture()
    const sink: { pnpmfile?: string } = {}
    generateEdition({ distribution: dist, edition: 'personal', outDir: scratch(), root: '/repo', runCli: mockCli(sink), runPnpm: mockPnpm(), runGit: mockGit(), log: () => {} })
    // The retired generator template: a different header and no runtime-resolved xlsx hook. A
    // shipped lockfile generated from these bytes refuses every frozen consumer install.
    const legacyTemplate = `// Generated by generate-profile-lockfile -- mirrors @sparkelf/dsh-plus profile-pnpmfile OMITTED_OFFICIAL.
const OMITTED_OFFICIAL = new Set(${JSON.stringify(OFFICIAL_ROSTER)})
const OMITTED_FIELDS = ['dependencies', 'optionalDependencies']
module.exports = {
  hooks: {
    readPackage(pkg) {
      if (OMITTED_OFFICIAL.size > 0) {
        for (const field of OMITTED_FIELDS) {
          const deps = pkg && pkg[field]
          if (!deps) continue
          for (const name of Object.keys(deps)) {
            if (OMITTED_OFFICIAL.has(name)) delete deps[name]
          }
        }
      }
      return pkg
    },
  },
}
`
    expect(sha256(sink.pnpmfile!)).not.toBe(sha256(legacyTemplate))
  }, 60_000)
})

describe('generateEdition', () => {
  it('excludes the carrier self-pin: lockfile and shipped manifest cover only plugins + third-party', () => {
    const dist = distributionFixture()
    const out = scratch()
    const result = generateEdition({ distribution: dist, edition: 'intranet-team', outDir: out, root: '/repo', runCli: mockCli(), runPnpm: mockPnpm(), runGit: mockGit(), log: () => {} })
    expect(result.officials).toBe(3)
    expect(result.carrierRemoved).toBe(true)
    const dest = join(out, 'intranet-team')
    expect(existsSync(join(dest, 'pnpm-lock.yaml'))).toBe(true)
    const manifest = JSON.parse(readFileSync(join(dest, 'package.json'), 'utf8'))
    expect(manifest.dependencies['@sparkelf/dsh-plus']).toBeUndefined()
    expect(Object.keys(manifest.dependencies).some((n: string) => n.startsWith('@deepseek-ai/'))).toBe(false)
    expect(manifest.dependencies['@sparkelf/dsh-knowledge-base']).toBe('0.6.81')
    expect(manifest.dependencies.semver).toBe('7.7.3')
    const lock = readFileSync(join(dest, 'pnpm-lock.yaml'), 'utf8')
    expect(lock).not.toContain('@sparkelf/dsh-plus')
    expect(lock).toContain('@sparkelf/dsh-knowledge-base')
  }, 60_000)
  it('negative control: a projection still carrying the unpublished carrier self-pin fails lockfile resolution', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      name: 'dsh-profile-personal', private: true,
      dependencies: { '@sparkelf/dsh-plus': '0.2.9-alpha.280', '@sparkelf/dsh-knowledge-base': '0.6.81' },
    }))
    const result = mockPnpm()('pnpm', ['install', '--lockfile-only', '--dir', dir])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('ERR_PNPM_NO_MATCHING_VERSION')
  })
  it('refuses when the distribution CLI is not built', () => {
    const dist = scratch()
    writeFileSync(join(dist, 'package.json'), JSON.stringify({ dshPlus: { runtime: { version: '0.3.0-rc.1' }, sourceBase: { revision: 'official-revision-fixture' }, editions: {} } }))
    expect(() => generateEdition({ distribution: dist, edition: 'personal', outDir: scratch(), runCli: mockCli(), runPnpm: mockPnpm(), runGit: mockGit(), log: () => {} })).toThrow(/lib\/bin\.js/)
  })
  it('refuses when the distribution declares no sourceBase revision', () => {
    const dist = scratch()
    mkdirSync(join(dist, 'lib'), { recursive: true })
    writeFileSync(join(dist, 'lib/bin.js'), 'void 0\n')
    writeFileSync(join(dist, 'package.json'), JSON.stringify({ dshPlus: { runtime: { version: '0.3.0-rc.1' }, editions: { personal: {} } } }))
    expect(() => generateEdition({ distribution: dist, edition: 'personal', outDir: scratch(), runCli: mockCli(), runPnpm: mockPnpm(), runGit: mockGit(), log: () => {} })).toThrow(/sourceBase\.revision/u)
  })
})

describe('excludeCarrierSelfPin', () => {
  it('removes the distribution carrier self-pin from the projected manifest', () => {
    const dist = distributionFixture()
    const profile = scratch()
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'dsh-profile-personal', private: true,
      dependencies: { '@sparkelf/dsh-plus': '0.2.9-alpha.280', semver: '7.7.3' },
    }))
    expect(excludeCarrierSelfPin(profile, dist)).toBe(true)
    const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8'))
    expect(manifest.dependencies).toEqual({ semver: '7.7.3' })
  })
  it('promotes non-official, non-patch runtime dependencies while removing carrier self-pin', () => {
    const dist = scratch()
    writeFileSync(join(dist, 'package.json'), JSON.stringify({
      name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.280',
      dependencies: {
        '@sparkelf/dsh-plugin-backup': 'workspace:>=0.2.9-alpha.280',
        '@deepseek-ai/dsh-tools': 'workspace:*',
        semver: '>=7.7.3',
      },
      dshPlus: {
        runtime: { version: '0.3.0-rc.1' },
        patchSet: { entries: [{ target: { kind: 'npm', name: '@sparkelf/dsh-patch-x' } }] },
        editions: {},
      },
    }))
    const profile = scratch()
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'dsh-profile-personal', private: true,
      dependencies: { '@sparkelf/dsh-plus': '0.2.9-alpha.280', '@sparkelf/dsh-knowledge-base': '0.6.81' },
    }))
    expect(excludeCarrierSelfPin(profile, dist)).toBe(true)
    const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8'))
    expect(manifest.dependencies).toEqual({
      '@sparkelf/dsh-knowledge-base': '0.6.81',
      '@sparkelf/dsh-plugin-backup': '>=0.2.9-alpha.280',
      semver: '>=7.7.3',
    })
  })
  it('is a no-op when the projection carries no carrier self-pin', () => {
    const dist = distributionFixture()
    const profile = scratch()
    writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'dsh-profile-personal', private: true, dependencies: { semver: '7.7.3' } }))
    expect(excludeCarrierSelfPin(profile, dist)).toBe(false)
  })
})

/** Mock CLI runner whose projection carries a relative file: source (the police cert-login shape). */
function mockCliWithFile(fileSpec: string) {
  return (_command: string, args: string[]) => {
    const out = args[args.indexOf('--out') + 1]!
    const edition = args[args.indexOf('--edition') + 1]!
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'package.json'), JSON.stringify({
      name: 'dsh-profile-' + edition, private: true,
      dependencies: { '@sparkelf/dsh-plus': '0.2.9-alpha.280', '@sparkelf/dsh-cert-login': fileSpec, semver: '7.7.3' },
    }, null, 2))
    writeFileSync(join(out, 'pnpm-workspace.yaml'), 'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\noverrides: {}\n')
    let officialRoster: number | undefined
    const rosterFrom = args.indexOf('--official-roster-from')
    if (rosterFrom !== -1) {
      const roster = readOfficialRoster(args[rosterFrom + 1]!)
      writeProfilePnpmfile(out, roster)
      officialRoster = roster.length
    }
    materializeProfileNpmPatches(out, args[args.indexOf('--distribution') + 1]!, '0.3.0-rc.1', { '@sparkelf/dsh-plus': '0.2.9-alpha.280', '@sparkelf/dsh-cert-login': fileSpec, semver: '7.7.3' })
    return { status: 0, stdout: JSON.stringify({ profile: 'dsh-profile-' + edition, ...(officialRoster === undefined ? {} : { officialRoster }) }), stderr: '' }
  }
}

describe('absolutizeFileSpecs', () => {
  it('resolves a relative file: spec against the distribution dir, independent of cwd', () => {
    const dist = distributionFixture()
    const target = resolve(dist, '../cert-login')
    mkdirSync(target, { recursive: true })
    dirs.push(target)
    const profile = scratch()
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'dsh-profile-police', private: true,
      dependencies: { '@sparkelf/dsh-cert-login': 'file:../cert-login' },
    }))
    expect(absolutizeFileSpecs(profile, dist)).toBe(true)
    const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8'))
    expect(manifest.dependencies['@sparkelf/dsh-cert-login']).toBe('file:' + target)
  })
  it('fails loudly when the file: source directory does not exist (no silent lockfile)', () => {
    const dist = distributionFixture()
    const profile = scratch()
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'dsh-profile-police', private: true,
      dependencies: { '@sparkelf/dsh-cert-login': 'file:../missing-cert-login' },
    }))
    expect(() => absolutizeFileSpecs(profile, dist)).toThrow(/does not exist/u)
  })
  it('police edition generates green: the relative cert-login file: source is absolutized before lockfile-only', () => {
    const dist = distributionFixture()
    const target = resolve(dist, '../cert-login')
    mkdirSync(target, { recursive: true })
    dirs.push(target)
    const out = scratch()
    const result = generateEdition({ distribution: dist, edition: 'police', outDir: out, root: '/repo', runCli: mockCliWithFile('file:../cert-login'), runPnpm: mockPnpm(), runGit: mockGit(), log: () => {} })
    expect(result.carrierRemoved).toBe(true)
    const manifest = JSON.parse(readFileSync(join(out, 'police/package.json'), 'utf8'))
    expect(manifest.dependencies['@sparkelf/dsh-cert-login']).toBe('file:' + target)
    expect(manifest.dependencies['@sparkelf/dsh-plus']).toBeUndefined()
    expect(existsSync(join(out, 'police/pnpm-lock.yaml'))).toBe(true)
  }, 60_000)
})

describe('generateAll', () => {
  it('defaults to every declared edition', () => {
    const dist = distributionFixture()
    const out = scratch()
    const result = generateAll({ distribution: dist, outDir: out, root: '/repo', runCli: mockCli(), runPnpm: mockPnpm(), runGit: mockGit(), log: () => {} })
    expect(result.editions).toEqual(['personal', 'intranet-team'])
  }, 120_000)
  it('dry run resolves the plan without generating', () => {
    const dist = distributionFixture()
    const result = generateAll({ distribution: dist, dryRun: true, log: () => {} })
    expect(result.dryRun).toBe(true)
    expect(result.editions).toEqual(['personal', 'intranet-team'])
    expect(existsSync(join(dist, 'profile-lockfile'))).toBe(false)
  })
})
