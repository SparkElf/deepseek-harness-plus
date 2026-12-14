import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  materializeOfficialPackageScope,
  parseOfficialWorkspacePackages,
  projectBundleVersions,
  resolvePatchPackageNames,
} from '../src/apply.ts'

const fixtures: string[] = []

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-official-scope-'))
  fixtures.push(root)
  return root
}

describe('Plus official package scope', () => {
  it('keeps the retired Subagent Settings plugin out of the composed profile', () => {
    // DSH 0.1.7-rc.1 moved the browser settings service from settingsScope to configForms and
    // ships its own @deepseek-ai/dsh-client-ui-settings-subagent, which dsh-web-app mounts
    // directly. The third-party plugin injected settingsScope, so it could never activate,
    // and a pending client entry failed the whole browser boot with "Failed to load plugins".
    // The profile stopped mounting it then, and the package is retired from the tree; these
    // guards keep the name out of the composed profile.
    const manifest = JSON.parse(readFileSync(
      fileURLToPath(new URL('../package.json', import.meta.url)),
      'utf8',
    )) as { dependencies: Record<string, string>; dshPlus: { profile: { bundles: string[] } } }
    const plusPatch = readFileSync(fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)), 'utf8')

    expect(manifest.dshPlus.profile.bundles).not.toContain('@sparkelf/dsh-plugin-subagent-settings')
    // Leaving the package in the dependency set is not enough on its own: the loader
    // assembles every installed package that declares a browser half, so an installed
    // plugin still contributes the pending entry that fails the boot even when no patch
    // row names it.
    expect(manifest.dependencies).not.toHaveProperty('@sparkelf/dsh-plugin-subagent-settings')
    expect(plusPatch).not.toContain('plus-subagent-settings-client')
    expect(plusPatch).not.toContain('plus-subagent-settings')
    expect(plusPatch).not.toContain('plus-subagent-fork-settings')
  })

  it('parses, scopes, and sorts the official workspace roster', () => {
    const root = fixture()
    const attachment = join(root, 'packages/attachment/attachment')
    const timeout = join(root, 'packages/util/timeout')

    expect(parseOfficialWorkspacePackages(root, JSON.stringify([
      { name: '@deepseek-ai/dsh-timeout', path: timeout },
      { name: '@external/plugin', path: join(root, 'external/plugin') },
      { name: '@deepseek-ai/dsh-attachment', path: attachment },
    ]))).toEqual([
      { name: '@deepseek-ai/dsh-attachment', directory: attachment },
      { name: '@deepseek-ai/dsh-timeout', directory: timeout },
    ])
  })

  it('rejects workspace packages outside the exact official source root', () => {
    const root = fixture()

    expect(() => parseOfficialWorkspacePackages(root, JSON.stringify([
      { name: '@deepseek-ai/dsh-timeout', path: join(root, '../outside') },
    ]))).toThrow('escapes DSH root')
  })

  it('unions CLI dependencies with official workspaces and gives patched workspaces precedence', () => {
    const root = fixture()
    const cliScope = join(root, 'source/apps/cli/node_modules/@deepseek-ai')
    const cliTools = join(cliScope, 'dsh-tools')
    const workspaceTools = join(root, 'source/packages/core/tools')
    const workspaceAttachment = join(root, 'source/packages/attachment/attachment')
    const profile = join(root, 'profile')
    for (const directory of [cliTools, workspaceTools, workspaceAttachment, join(profile, 'node_modules')]) {
      mkdirSync(directory, { recursive: true })
    }

    materializeOfficialPackageScope(profile, cliScope, [
      { name: '@deepseek-ai/dsh-attachment', directory: workspaceAttachment },
      { name: '@deepseek-ai/dsh-tools', directory: workspaceTools },
    ])

    const scope = join(profile, 'node_modules/@deepseek-ai')
    expect(lstatSync(scope).isDirectory()).toBe(true)
    expect(realpathSync(join(scope, 'dsh-tools'))).toBe(realpathSync(workspaceTools))
    expect(realpathSync(join(scope, 'dsh-attachment'))).toBe(realpathSync(workspaceAttachment))
  })
})

describe('bundle lock versions', () => {
  it('locks an undeclared bundle from its workspace roster manifest', () => {
    // No profile tree and no CLI dependency declaration exist: the roster directory is the
    // only resolution authority for a bundle the source checkout supplies.
    const root = fixture()
    const workspace = join(root, 'packages/client/ui-brand-official')
    mkdirSync(workspace, { recursive: true })
    writeFileSync(join(workspace, 'package.json'), JSON.stringify({
      name: '@deepseek-ai/dsh-client-ui-brand-official',
      version: '0.1.7-rc.1',
    }))

    expect(projectBundleVersions(
      ['@deepseek-ai/dsh-client-ui-brand-official'],
      {},
      join(root, 'profile'),
      [{ name: '@deepseek-ai/dsh-client-ui-brand-official', directory: workspace }],
    )).toEqual([{ name: '@deepseek-ai/dsh-client-ui-brand-official', version: '0.1.7-rc.1' }])
  })

  it('refuses a bundle absent from the profile dependencies and the roster', () => {
    const root = fixture()

    expect(() => projectBundleVersions(
      ['@deepseek-ai/dsh-not-in-checkout'],
      {},
      join(root, 'profile'),
      [{ name: '@deepseek-ai/dsh-other', directory: join(root, 'packages/other') }],
    )).toThrow('bundle @deepseek-ai/dsh-not-in-checkout is neither a profile dependency nor an official workspace package')
  })

  it('locks the staged distribution carrier from node_modules when the manifest excludes its self-pin', () => {
    // The registry shipped lockfile excludes the carrier self-pin; the builder stages the carrier
    // and apply restores it from .ignored. The bundle lock resolves its version from the staged
    // manifest, not the profile dependencies (absent) nor the official roster (not an official).
    const root = fixture()
    const profile = join(root, 'profile')
    const staged = join(profile, 'node_modules/@sparkelf/dsh-plus')
    mkdirSync(staged, { recursive: true })
    writeFileSync(join(staged, 'package.json'), JSON.stringify({ name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.285' }))

    expect(projectBundleVersions(
      ['@sparkelf/dsh-plus'],
      {},
      profile,
      [],
    )).toEqual([{ name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.285' }])
  })

  it('apply restores the staged carrier after the install pass and before the bundle lock', () => {
    const applySource = readFileSync(fileURLToPath(new URL('../src/apply.ts', import.meta.url)), 'utf8')
    const install = applySource.indexOf('applySelectedPatches(')
    const restore = applySource.indexOf('restoreStagedCarrier(profileDirectory)')
    const link = applySource.indexOf('linkOfficialPackages(profileDirectory, dshRoot')
    expect(install).toBeGreaterThan(-1)
    expect(restore).toBeGreaterThan(install)
    expect(link).toBeGreaterThan(restore)
    // The restore moves the carrier back from .ignored only when absent (idempotent).
    expect(applySource).toContain("resolve(profileDirectory, 'node_modules', '.ignored', '@sparkelf', 'dsh-plus')")
    expect(applySource).toMatch(/existsSync\(ignored\) && !existsSync\(target\)/u)
  })

  it('locks a declared bundle from the profile install, not the roster version', () => {
    const root = fixture()
    const profile = join(root, 'profile')
    const installed = join(profile, 'node_modules/@deepseek-ai/dsh-timeline')
    mkdirSync(installed, { recursive: true })
    writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'dsh-plus-profile', private: true }))
    writeFileSync(join(installed, 'package.json'), JSON.stringify({
      name: '@deepseek-ai/dsh-timeline',
      version: '0.2.3-alpha.4',
      main: 'index.js',
    }))
    writeFileSync(join(installed, 'index.js'), 'module.exports = {}\n')
    const workspace = join(root, 'packages/experimental/timeline')
    mkdirSync(workspace, { recursive: true })
    writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-timeline', version: '0.1.7-rc.1' }))

    expect(projectBundleVersions(
      ['@deepseek-ai/dsh-timeline'],
      { '@deepseek-ai/dsh-timeline': '0.2.3-alpha.4' },
      profile,
      [{ name: '@deepseek-ai/dsh-timeline', directory: workspace }],
    )).toEqual([{ name: '@deepseek-ai/dsh-timeline', version: '0.2.3-alpha.4' }])
  })

  it('projects declared and roster bundles in mount order', () => {
    const root = fixture()
    const profile = join(root, 'profile')
    const installed = join(profile, 'node_modules/dshmarket')
    mkdirSync(installed, { recursive: true })
    writeFileSync(join(installed, 'package.json'), JSON.stringify({ name: 'dshmarket', version: '1.45.1', main: 'index.js' }))
    writeFileSync(join(installed, 'index.js'), 'module.exports = {}\n')
    const workspace = join(root, 'packages/bundle/base')
    mkdirSync(workspace, { recursive: true })
    writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-base', version: '0.1.7-rc.1' }))

    expect(projectBundleVersions(
      ['@deepseek-ai/dsh-base', 'dshmarket'],
      { dshmarket: '1.45.1' },
      profile,
      [{ name: '@deepseek-ai/dsh-base', directory: workspace }],
    )).toEqual([
      { name: '@deepseek-ai/dsh-base', version: '0.1.7-rc.1' },
      { name: 'dshmarket', version: '1.45.1' },
    ])
  })

  it('rejects a roster manifest without a semantic version', () => {
    const root = fixture()
    const workspace = join(root, 'packages/bundle/base')
    mkdirSync(workspace, { recursive: true })
    writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-base', version: 'latest' }))

    expect(() => projectBundleVersions(
      ['@deepseek-ai/dsh-base'],
      {},
      join(root, 'profile'),
      [{ name: '@deepseek-ai/dsh-base', directory: workspace }],
    )).toThrow('@deepseek-ai/dsh-base workspace version is not a semantic version: latest')
  })
})

describe('patch package names', () => {
  it('returns no patch carriers when every patch targets the DSH source', () => {
    const names = resolvePatchPackageNames({
      patchSet: {
        formatVersion: 1,
        entries: [
          { id: 'a', target: { kind: 'dsh-source', packages: ['@deepseek-ai/dsh-base'] } },
          { id: 'b', target: { kind: 'dsh-source', packages: ['@sparkelf/x'] } },
        ],
      },
    } as never)
    expect(names).toEqual([])
  })

  it('collects the npm targets that carry dshPatch variants', () => {
    const names = resolvePatchPackageNames({
      patchSet: {
        entries: [
          { id: 'a', target: { kind: 'dsh-source', packages: ['@deepseek-ai/dsh-base'] } },
          { id: 'b', target: { kind: 'npm', name: '@sparkelf/dsh-patch-better-locale-peer-range' } },
          { id: 'c', target: { kind: 'npm', name: '@sparkelf/dsh-patch-better-locale-peer-range' } },
        ],
      },
    } as never)
    expect(names).toEqual(['@sparkelf/dsh-patch-better-locale-peer-range'])
  })

  it('prefers the flat list when an older tarball still carries it', () => {
    const names = resolvePatchPackageNames({
      patchPackages: ['@sparkelf/legacy'],
      patchSet: { entries: [{ id: 'a', target: { kind: 'npm', name: '@sparkelf/new' } }] },
    } as never)
    expect(names).toEqual(['@sparkelf/legacy'])
  })

  it('returns an empty list when the patch set declares no entries', () => {
    expect(resolvePatchPackageNames({ patchSet: { entries: [] } } as never)).toEqual([])
  })
})

describe('materializeOfficialPackageScope omissions', () => {
  it('skips omitted official capabilities when symlinking from the DSH checkout', () => {
    const root = fixture()
    const profile = join(root, 'profile')
    const cliScope = join(root, 'dsh/apps/cli/node_modules/@deepseek-ai')
    const cua = join(root, 'dsh/packages/computer-use/computer-use')
    const webApp = join(root, 'dsh/packages/bundle/web-app')
    mkdirSync(join(cliScope, 'dsh-computer-use'), { recursive: true })
    mkdirSync(cua, { recursive: true })
    mkdirSync(webApp, { recursive: true })
    materializeOfficialPackageScope(
      profile,
      cliScope,
      [
        { name: '@deepseek-ai/dsh-computer-use', directory: cua },
        { name: '@deepseek-ai/dsh-web-app', directory: webApp },
      ],
      new Set(['@deepseek-ai/dsh-computer-use']),
    )
    expect(existsSync(join(profile, 'node_modules/@deepseek-ai/dsh-computer-use'))).toBe(false)
    expect(realpathSync(join(profile, 'node_modules/@deepseek-ai/dsh-web-app'))).toBe(realpathSync(webApp))
  })
})
