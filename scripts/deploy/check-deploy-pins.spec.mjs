import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import semver from 'semver'
import { describe, expect, it, onTestFinished } from 'vitest'
import { bundlePinFor, evaluatePins, parseSpecifier } from './check-deploy-pins.mjs'

const scriptPath = resolve(import.meta.dirname, 'check-deploy-pins.mjs')
const repoNodeModules = resolve(import.meta.dirname, '..', '..', 'node_modules')

function scratch() {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-deploy-pins-spec-'))
  onTestFinished(() => { rmSync(directory, { recursive: true, force: true }) })
  return directory
}

function evaluate(overrides = {}) {
  const key = overrides.key ?? '@sparkelf/dsh-demo'
  const profileRaw = overrides.profileRaw ?? overrides.profilePin ?? '^1.2.0'
  const installed = 'installed' in overrides ? overrides.installed : '1.2.3'
  const bundleManifest = overrides.bundleManifest ?? {
    version: '0.2.9-alpha.291',
    dependencies: { [key]: overrides.bundleRaw ?? profileRaw },
  }
  const manifest = { dependencies: { [key]: profileRaw } }
  return evaluatePins({
    manifest,
    bundleManifest,
    semver,
    installedVersion: dir => dir === key ? installed : null,
  })
}

const CORDIS_PATCH = [
  '- insert:',
  '    - id: web-runtime-compat',
  '    - id: plus-session-query-tool',
  '    - id: plus-skill-center',
  '    - id: plus-bot-agent',
  '    - id: plus-backup',
  '    - id: web-search-mixed',
  '    - id: brand-occupant',
  "      name: '@deepseek-ai/dsh-client-ui-brand-official'",
  '- id: session-query-sqlite',
  '  config:',
  '    path: storages/session-query.sqlite',
  '    openAt: first-search',
  '- id: plus-session-query-tool',
  '  config:',
  '    searchTimeoutMs: 1000',
  '- id: time-context',
  '  disabled: false',
  '- id: schedule',
  '  disabled: false',
  '- id: ui-schedule',
  '  disabled: false',
  '',
].join('\n')

function profileFixture(installedOverrides = {}) {
  const root = scratch()
  const home = join(root, 'home')
  const profile = join(home, 'profiles', 'plus')
  mkdirSync(join(profile, 'node_modules'), { recursive: true })
  const installed = {
    '@sparkelf/dsh-demo': '1.2.3',
    '@sparkelf/dsh-exact': '3.4.5',
    'dsh-workbench': '0.6.0',
    ...installedOverrides,
  }
  for (const [dir, version] of Object.entries(installed)) {
    mkdirSync(join(profile, 'node_modules', dir), { recursive: true })
    writeFileSync(join(profile, 'node_modules', dir, 'package.json'), JSON.stringify({ name: dir, version }))
  }
  const dependencies = {
    '@sparkelf/dsh-demo': '^1.2.0',
    '@sparkelf/dsh-exact': '3.4.5',
    'dsh-workbench': 'npm:@sparkelf/dsh-workbench@^0.6.0',
    'semver': '>=7.7.3',
    'yaml': '>=2.9.0',
  }
  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-plus',
    private: true,
    type: 'module',
    dependencies,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-web-app'] } },
  }, null, 2))
  const carrier = join(profile, 'node_modules', '@sparkelf', 'dsh-plus')
  mkdirSync(carrier, { recursive: true })
  writeFileSync(join(carrier, 'package.json'), JSON.stringify({
    name: '@sparkelf/dsh-plus',
    version: '0.2.9-alpha.291',
    dependencies,
    dshPlus: { profile: { dependencies: {} } },
  }, null, 2))
  writeFileSync(join(carrier, 'cordis.patch.yml'), CORDIS_PATCH)
  for (const pkg of ['dsh-client-ui-brand-official', 'dsh-client-ui-layout', 'dsh-client-ui-sidebar']) {
    const directory = join(profile, 'node_modules', '@deepseek-ai', pkg, 'lib')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'client.js'), 'export {}\n')
  }
  for (const library of ['semver', 'yaml']) {
    symlinkSync(realpathSync(join(repoNodeModules, library)), join(profile, 'node_modules', library), 'dir')
  }
  return { root, home, profile }
}

function runGuard(fixture) {
  const { NODE_PATH: _nodePath, ...env } = process.env
  const result = spawnSync(process.execPath, [scriptPath, '--profile', fixture.profile, '--json'], {
    cwd: fixture.home,
    encoding: 'utf8',
    env: { ...env, DSH_HOME: fixture.home },
  })
  return { status: result.status, stderr: result.stderr, body: JSON.parse(result.stdout) }
}

describe('parseSpecifier', () => {
  it('accepts direct exact versions and caret ranges for @sparkelf packages', () => {
    expect(parseSpecifier('@sparkelf/dsh-demo', '1.2.3')).toEqual({ name: '@sparkelf/dsh-demo', version: '1.2.3', dir: '@sparkelf/dsh-demo' })
    expect(parseSpecifier('@sparkelf/dsh-demo', '^1.2.0')).toEqual({ name: '@sparkelf/dsh-demo', version: '^1.2.0', dir: '@sparkelf/dsh-demo' })
  })

  it('parses the npm alias target and keeps the alias key as the install directory', () => {
    expect(parseSpecifier('dsh-workbench', 'npm:@sparkelf/dsh-workbench@^0.6.0'))
      .toEqual({ name: '@sparkelf/dsh-workbench', version: '^0.6.0', dir: 'dsh-workbench' })
  })

  it('skips direct dependencies outside the @sparkelf scope', () => {
    expect(parseSpecifier('dsh-video-preview', '^0.1.4')).toBeNull()
  })
})

describe('bundlePinFor', () => {
  it('reads ranges from the bundle dependencies table', () => {
    const manifest = { dependencies: { '@sparkelf/dsh-demo': '^1.2.0', 'dsh-workbench': 'npm:@sparkelf/dsh-workbench@^0.6.0' } }
    expect(bundlePinFor(manifest, '@sparkelf/dsh-demo', '@sparkelf/dsh-demo')).toBe('^1.2.0')
    expect(bundlePinFor(manifest, '@sparkelf/dsh-workbench', 'dsh-workbench')).toBe('^0.6.0')
  })

  it('keeps reading exact pins from dshPlus.profile.dependencies', () => {
    const manifest = { dshPlus: { profile: { dependencies: { '@sparkelf/dsh-exact': '3.4.5' } } } }
    expect(bundlePinFor(manifest, '@sparkelf/dsh-exact', '@sparkelf/dsh-exact')).toBe('3.4.5')
  })
})

describe('evaluatePins', () => {
  it('accepts an installed version matching an exact pin', () => {
    const [result] = evaluate({ profileRaw: '1.2.3', installed: '1.2.3' })
    expect(result).toMatchObject({ package: '@sparkelf/dsh-demo', profilePin: '1.2.3', installed: '1.2.3', bundlePin: '1.2.3', ok: true, problems: [] })
  })

  it('rejects an installed version that differs from an exact pin', () => {
    const [result] = evaluate({ profileRaw: '1.2.3', installed: '1.2.4' })
    expect(result.ok).toBe(false)
    expect(result.problems).toContain('lib 1.2.4 != profile pin 1.2.3')
  })

  it('accepts a caret range satisfied by the installed version and checks the bundle range', () => {
    const [result] = evaluate({ profileRaw: '^1.2.0', installed: '1.2.3' })
    expect(result).toMatchObject({ profilePin: '^1.2.0', installed: '1.2.3', bundlePin: '^1.2.0', ok: true, problems: [] })
  })

  it('rejects a caret range the installed version does not satisfy', () => {
    const [result] = evaluate({ profileRaw: '^1.2.0', installed: '2.0.0' })
    expect(result.ok).toBe(false)
    expect(result.problems).toContain('lib 2.0.0 不满足 profile pin ^1.2.0')
    expect(result.problems).toContain('lib 2.0.0 不满足 bundle pin ^1.2.0')
  })

  it('accepts an npm alias range satisfied by the installed version', () => {
    const [result] = evaluate({
      key: 'dsh-workbench',
      profileRaw: 'npm:@sparkelf/dsh-workbench@^0.6.0',
      installed: '0.6.0',
    })
    expect(result).toMatchObject({
      package: '@sparkelf/dsh-workbench',
      dir: 'dsh-workbench',
      profilePin: '^0.6.0',
      installed: '0.6.0',
      bundlePin: '^0.6.0',
      ok: true,
      problems: [],
    })
  })

  it('rejects an npm alias range the installed version does not satisfy', () => {
    const [result] = evaluate({
      key: 'dsh-workbench',
      profileRaw: 'npm:@sparkelf/dsh-workbench@^0.6.0',
      installed: '0.7.0',
    })
    expect(result.ok).toBe(false)
    expect(result.problems).toContain('lib 0.7.0 不满足 profile pin ^0.6.0')
  })

  it('flags a profile pin that differs from the bundle pin', () => {
    const [result] = evaluate({ profileRaw: '^1.2.0', bundleRaw: '^1.0.0', installed: '1.2.3' })
    expect(result.ok).toBe(false)
    expect(result.problems).toContain('profile pin ^1.2.0 != bundle pin ^1.0.0')
  })

  it('flags an npm alias whose installed package is missing', () => {
    const [result] = evaluate({
      key: 'dsh-workbench',
      profileRaw: 'npm:@sparkelf/dsh-workbench@^0.6.0',
      installed: null,
    })
    expect(result.ok).toBe(false)
    expect(result.problems).toContain('lib 缺失')
  })
})

describe('CLI', () => {
  it('passes on a profile with exact, range, and npm alias pins', () => {
    const run = runGuard(profileFixture())
    expect(run.status, run.stderr).toBe(0)
    expect(run.body.checked).toBe(3)
    expect(run.body.mismatches).toBe(0)
    expect(run.body.extra).toEqual([])
    expect(run.body.results.every(result => result.ok && result.bundlePin !== null)).toBe(true)
  })

  it('fails when an installed package leaves its alias range', () => {
    const run = runGuard(profileFixture({ 'dsh-workbench': '0.7.0' }))
    expect(run.status).toBe(1)
    expect(run.body.mismatches).toBe(1)
    expect(run.body.extra).toEqual([])
    const [bad] = run.body.results.filter(result => result.dir === 'dsh-workbench')
    expect(bad.ok).toBe(false)
    expect(bad.problems).toContain('lib 0.7.0 不满足 profile pin ^0.6.0')
  })
})
