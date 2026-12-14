import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// @ts-expect-error The generator is runtime JavaScript without declaration artifacts.
import { aliasStrip, generateAll, generateEdition, stripWorkspaceOverrides } from './generate-profile-lockfile.mjs'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
function scratch() { const d = mkdtempSync(join(tmpdir(), 'gen-lockfile-spec-')); dirs.push(d); return d }

/** A distribution fixture with a built CLI stub and two editions. */
function distributionFixture() {
  const dist = scratch()
  mkdirSync(join(dist, 'lib'), { recursive: true })
  writeFileSync(join(dist, 'lib/bin.js'), 'void 0\n')
  writeFileSync(join(dist, 'package.json'), JSON.stringify({
    name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.279',
    dshPlus: { runtime: { version: '0.3.0-rc.1' }, editions: { personal: {}, 'intranet-team': {} } },
  }))
  return dist
}

/** Mock CLI runner: writes the edition projection (alias pins + official redirects) into --out. */
function mockCli() {
  return (_command: string, args: string[]) => {
    const out = args[args.indexOf('--out') + 1]!
    const edition = args[args.indexOf('--edition') + 1]!
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'package.json'), JSON.stringify({
      name: 'dsh-profile-' + edition, private: true,
      dependencies: {
        '@sparkelf/dsh-plus': '0.2.9-alpha.279',
        '@deepseek-ai/dsh': '0.3.0-rc.1',
        '@deepseek-ai/dsh-tools': 'npm:@sparkelf/dsh-tools@0.3.0-rc.1-sparkelf.2',
        '@deepseek-ai/dsh-session': '0.3.0-rc.1',
        '@sparkelf/dsh-knowledge-base': '0.6.81',
      },
    }, null, 2))
    writeFileSync(join(out, 'pnpm-workspace.yaml'), [
      'packages:', '  - .', 'nodeLinker: hoisted', 'autoInstallPeers: false', '',
      'overrides:',
      '  "@deepseek-ai/dsh-tools": npm:@sparkelf/dsh-tools@0.3.0-rc.1-sparkelf.2',
      '  "@deepseek-ai/dsh-session": npm:@sparkelf/dsh-session@0.3.0-rc.1-sparkelf.2',
      '  "some-third-party": 1.2.3',
      '', 'allowBuilds:', '  "node-pty": true', '',
    ].join('\n'))
    return { status: 0, stdout: '', stderr: '' }
  }
}

/** Mock pnpm runner: writes a lockfile into the --dir it is given. */
function mockPnpm() {
  return (_command: string, args: string[]) => {
    const dir = args[args.indexOf('--dir') + 1]!
    writeFileSync(join(dir, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies: {}\n")
    return { status: 0, stdout: '', stderr: '' }
  }
}

describe('aliasStrip', () => {
  it('rewrites official republish aliases to the official base version, leaves others', () => {
    const deps: Record<string, string> = {
      '@deepseek-ai/dsh-tools': 'npm:@sparkelf/dsh-tools@0.3.0-rc.1-sparkelf.2',
      '@deepseek-ai/dsh-session': '0.3.0-rc.1',
      '@sparkelf/dsh-knowledge-base': '0.6.81',
      'semver': '7.7.3',
    }
    expect(aliasStrip(deps, '0.3.0-rc.1')).toBe(1)
    expect(deps['@deepseek-ai/dsh-tools']).toBe('0.3.0-rc.1')
    expect(deps['@deepseek-ai/dsh-session']).toBe('0.3.0-rc.1')
    expect(deps['@sparkelf/dsh-knowledge-base']).toBe('0.6.81')
    expect(deps.semver).toBe('7.7.3')
  })
})

describe('stripWorkspaceOverrides', () => {
  it('removes official→alias redirects, keeps third-party overrides and allowBuilds', () => {
    const dir = scratch()
    const path = join(dir, 'pnpm-workspace.yaml')
    writeFileSync(path, [
      'overrides:',
      '  "@deepseek-ai/dsh-tools": npm:@sparkelf/dsh-tools@0.3.0-rc.1-sparkelf.2',
      '  "some-third-party": 1.2.3',
      'allowBuilds:', '  "node-pty": true', '',
    ].join('\n'))
    expect(stripWorkspaceOverrides(path)).toBe(1)
    const text = readFileSync(path, 'utf8')
    expect(text).not.toContain('npm:@sparkelf/dsh-tools')
    expect(text).toContain('some-third-party')
    expect(text).toContain('node-pty')
  })
  it('is a no-op without an overrides block', () => {
    const dir = scratch()
    const path = join(dir, 'pnpm-workspace.yaml')
    writeFileSync(path, 'packages:\n  - .\n')
    expect(stripWorkspaceOverrides(path)).toBe(0)
  })
})

describe('generateEdition', () => {
  it('projects via the CLI, strips aliases+overrides, writes lockfile and manifest to out/<edition>', () => {
    const dist = distributionFixture()
    const out = scratch()
    const result = generateEdition({ distribution: dist, edition: 'intranet-team', outDir: out, runCli: mockCli(), runPnpm: mockPnpm(), log: () => {} })
    expect(result.stripped).toBe(1)
    expect(result.removedOverrides).toBe(2)
    const dest = join(out, 'intranet-team')
    expect(existsSync(join(dest, 'pnpm-lock.yaml'))).toBe(true)
    const manifest = JSON.parse(readFileSync(join(dest, 'package.json'), 'utf8'))
    expect(manifest.dependencies['@deepseek-ai/dsh-tools']).toBe('0.3.0-rc.1')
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
    const result = generateAll({ distribution: dist, outDir: out, runCli: mockCli(), runPnpm: mockPnpm(), log: () => {} })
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