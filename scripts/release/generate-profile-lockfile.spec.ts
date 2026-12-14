import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// @ts-expect-error The generator is runtime JavaScript without declaration artifacts.
import { generateAll, generateEdition, readOfficialRoster, writeOmittedOfficialPnpmfile } from './generate-profile-lockfile.mjs'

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

/** Mock pnpm runner: answers the workspace roster query and writes a lockfile for --lockfile-only. */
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
    writeFileSync(join(dir, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies: {}\n")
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
  it('projects via the CLI (officials excluded), writes the pnpmfile and lockfile to out/<edition>', () => {
    const dist = distributionFixture()
    const out = scratch()
    const result = generateEdition({ distribution: dist, edition: 'intranet-team', outDir: out, root: '/repo', runCli: mockCli(), runPnpm: mockPnpm(), log: () => {} })
    expect(result.officials).toBe(2)
    const dest = join(out, 'intranet-team')
    expect(existsSync(join(dest, 'pnpm-lock.yaml'))).toBe(true)
    const manifest = JSON.parse(readFileSync(join(dest, 'package.json'), 'utf8'))
    expect(Object.keys(manifest.dependencies).some((n: string) => n.startsWith('@deepseek-ai/'))).toBe(false)
    expect(manifest.dependencies['@sparkelf/dsh-knowledge-base']).toBe('0.6.81')
  })
  it('refuses when the distribution CLI is not built', () => {
    const dist = scratch()
    writeFileSync(join(dist, 'package.json'), JSON.stringify({ dshPlus: { runtime: { version: '0.3.0-rc.1' }, editions: {} } }))
    expect(() => generateEdition({ distribution: dist, edition: 'personal', outDir: scratch(), runCli: mockCli(), runPnpm: mockPnpm(), log: () => {} })).toThrow(/lib\/bin\.js/)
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