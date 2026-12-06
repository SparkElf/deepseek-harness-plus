import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  isRedirectAlias,
  materializeOfficialPackageScope,
  parseOfficialWorkspacePackages,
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
    // directly. The third-party plugin still injects settingsScope, so it can never activate,
    // and a pending client entry fails the whole browser boot with "Failed to load plugins".
    // The package therefore stays published for consumers who pin it deliberately, while this
    // profile must no longer mount it.
    const manifest = JSON.parse(readFileSync(
      fileURLToPath(new URL('../package.json', import.meta.url)),
      'utf8',
    )) as { dependencies: Record<string, string>; dshPlus: { profile: { bundles: string[] } } }
    const subagentManifest = JSON.parse(readFileSync(
      fileURLToPath(new URL('../../../plus/subagent-settings/package.json', import.meta.url)),
      'utf8',
    )) as { dsh: { client: unknown } }
    const plusPatch = readFileSync(fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)), 'utf8')

    expect(manifest.dshPlus.profile.bundles).not.toContain('@sparkelf/dsh-plugin-subagent-settings')
    // Leaving the package in the dependency set is not enough on its own: the loader
    // assembles every installed package that declares a browser half, so an installed
    // plugin still contributes the pending entry that fails the boot even when no patch
    // row names it.
    expect(manifest.dependencies).not.toHaveProperty('@sparkelf/dsh-plugin-subagent-settings')
    expect(subagentManifest.dsh.client).toBeDefined()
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

describe('isRedirectAlias', () => {
  it('accepts the sparkelf redirect alias spelling of a plain version requirement', () => {
    expect(isRedirectAlias('npm:@sparkelf/dsh-timeline@0.2.3-alpha.4', '@deepseek-ai/dsh-timeline', '0.2.3-alpha.4')).toBe(true)
  })
  it('rejects a different version or unrelated alias', () => {
    expect(isRedirectAlias('npm:@sparkelf/dsh-timeline@0.2.3-alpha.3', '@deepseek-ai/dsh-timeline', '0.2.3-alpha.4')).toBe(false)
    expect(isRedirectAlias('npm:@sparkelf/dsh-other@0.2.3-alpha.4', '@deepseek-ai/dsh-timeline', '0.2.3-alpha.4')).toBe(false)
    expect(isRedirectAlias('0.2.3-alpha.4', '@deepseek-ai/dsh-timeline', '0.2.3-alpha.4')).toBe(false)
  })
})
