import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
// @ts-expect-error The generator is runtime JavaScript without declaration artifacts.
import { absolutizeFileSpecs, excludeCarrierSelfPin, generateAll, generateEdition, readOfficialRoster, writeOmittedOfficialPnpmfile } from './generate-profile-lockfile.mjs'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
function scratch(): string { const d = mkdtempSync(join(tmpdir(), 'gen-lockfile-spec-')); dirs.push(d); return d }

/** A distribution fixture with a built CLI stub and two editions. */
function distributionFixture(): string {
  const dist = scratch()
  mkdirSync(join(dist, 'lib'), { recursive: true })
  writeFileSync(join(dist, 'lib/bin.js'), 'void 0\n')
  writeFileSync(join(dist, 'package.json'), JSON.stringify({
    name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.280',
    dshPlus: { runtime: { version: '0.3.0-rc.1' }, editions: { personal: {}, 'intranet-team': {} } },
  }))
  return dist
}

/** Mock CLI runner: writes the #931 edition projection — officials already excluded. */
function mockCli() {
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
    return { status: 0, stdout: '', stderr: '' }
  }
}

/**
 * Mock pnpm runner: answers the workspace roster query; for --lockfile-only it simulates the
 * self-pin chicken-egg — a manifest still carrying the unpublished carrier self-pin fails with
 * ERR_PNPM_NO_MATCHING_VERSION, otherwise it writes a lockfile mirroring the manifest dependencies.
 */
function mockPnpm() {
  return (_command: string, args: string[]) => {
    if (args.includes('list')) {
      return { status: 0, stdout: JSON.stringify([
        { name: '@deepseek-ai/dsh-tools', path: '/repo/packages/core/tools' },
        { name: '@deepseek-ai/dsh-session', path: '/repo/packages/core/session' },
        { name: '@sparkelf/dsh-plus', path: '/repo/packages/bundle/plus' },
      ]), stderr: '' }
    }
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

describe('readOfficialRoster', () => {
  it('collects only @deepseek-ai/* workspace names, sorted', () => {
    const roster = readOfficialRoster('/repo', mockPnpm())
    expect(roster).toEqual(['@deepseek-ai/dsh-session', '@deepseek-ai/dsh-tools'])
  })
})

describe('writeOmittedOfficialPnpmfile', () => {
  it('writes a hook that strips source-linked official edges from third-party deps', () => {
    const dir = scratch()
    writeOmittedOfficialPnpmfile(dir, ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-session'])
    const content = readFileSync(join(dir, '.pnpmfile.cjs'), 'utf8')
    expect(content).toContain('OMITTED_OFFICIAL')
    expect(content).toContain('@deepseek-ai/dsh-tools')
    // Load the generated CommonJS hook and exercise it: an official dependency edge is removed,
    // a third-party edge and a peer are kept.
    const require = createRequire(import.meta.url)
    const hook = require(join(dir, '.pnpmfile.cjs')) as { hooks: { readPackage: (pkg: Record<string, unknown>) => Record<string, unknown> } }
    const pkg = {
      dependencies: { '@deepseek-ai/dsh-tools': '0.3.0-rc.1', semver: '7.7.3' },
      optionalDependencies: { '@deepseek-ai/dsh-session': '0.3.0-rc.1' },
      peerDependencies: { '@deepseek-ai/dsh-tools': '0.3.0-rc.1' },
    }
    const result = hook.hooks.readPackage(pkg) as typeof pkg
    expect(result.dependencies).toEqual({ semver: '7.7.3' })
    expect(result.optionalDependencies).toEqual({})
    expect(result.peerDependencies).toEqual({ '@deepseek-ai/dsh-tools': '0.3.0-rc.1' })
  })
})

describe('generateEdition', () => {
  it('excludes the carrier self-pin: lockfile and shipped manifest cover only plugins + third-party', () => {
    const dist = distributionFixture()
    const out = scratch()
    const result = generateEdition({ distribution: dist, edition: 'intranet-team', outDir: out, root: '/repo', runCli: mockCli(), runPnpm: mockPnpm(), log: () => {} })
    expect(result.officials).toBe(2)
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
  })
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
    writeFileSync(join(dist, 'package.json'), JSON.stringify({ dshPlus: { runtime: { version: '0.3.0-rc.1' }, editions: {} } }))
    expect(() => generateEdition({ distribution: dist, edition: 'personal', outDir: scratch(), runCli: mockCli(), runPnpm: mockPnpm(), log: () => {} })).toThrow(/lib\/bin\.js/)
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
    return { status: 0, stdout: '', stderr: '' }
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
    const result = generateEdition({ distribution: dist, edition: 'police', outDir: out, root: '/repo', runCli: mockCliWithFile('file:../cert-login'), runPnpm: mockPnpm(), log: () => {} })
    expect(result.carrierRemoved).toBe(true)
    const manifest = JSON.parse(readFileSync(join(out, 'police/package.json'), 'utf8'))
    expect(manifest.dependencies['@sparkelf/dsh-cert-login']).toBe('file:' + target)
    expect(manifest.dependencies['@sparkelf/dsh-plus']).toBeUndefined()
    expect(existsSync(join(out, 'police/pnpm-lock.yaml'))).toBe(true)
  })
})

describe('generateAll', () => {
  it('defaults to every declared edition', () => {
    const dist = distributionFixture()
    const out = scratch()
    const result = generateAll({ distribution: dist, outDir: out, root: '/repo', runCli: mockCli(), runPnpm: mockPnpm(), log: () => {} })
    expect(result.editions).toEqual(['personal', 'intranet-team'])
  })
  it('dry run resolves the plan without generating', () => {
    const dist = distributionFixture()
    const result = generateAll({ distribution: dist, dryRun: true, log: () => {} })
    expect(result.dryRun).toBe(true)
    expect(result.editions).toEqual(['personal', 'intranet-team'])
    expect(existsSync(join(dist, 'profile-lockfile'))).toBe(false)
  })
})