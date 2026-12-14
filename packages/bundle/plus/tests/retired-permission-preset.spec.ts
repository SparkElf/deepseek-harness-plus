import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { dropRetiredPermissionPreset, ensureProfile, retireDelegatedPermissionPreset } from '../src/profile.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-retired-preset-'))
  roots.push(root)
  return root
}

/** A layer as a pre-retirement deployment wrote it: official presets plus the private entry. */
const DRIFT_LAYER = [
  '- id: agent-default-model',
  '  name: "@deepseek-ai/dsh-agent-default-model"',
  '  config:',
  '    provider: dashscope',
  '- id: permission',
  '  name: "@deepseek-ai/dsh-permission-presets"',
  '  config:',
  '    presets:',
  '      read-only:',
  '        sandbox: read-only',
  '        approval: ask',
  '      workspace-write:',
  '        sandbox: workspace-write',
  '        approval: ask',
  '      danger-full-access:',
  '        sandbox: danger-full-access',
  '        approval: allow',
  '      # 子代理会话被委派钉成 danger-full-access + approval=never；此条仅供显示。',
  '      delegated-full-access:',
  '        sandbox: danger-full-access',
  '        approval: never',
  '        selectable: false',
  '        name: 委托完全权限',
  '    defaultPreset: danger-full-access',
  '- id: ui-theme',
  '  name: "@deepseek-ai/dsh-client-ui-theme"',
  '  config:',
  '    preference: dark',
  '',
].join('\n')

describe('dropRetiredPermissionPreset', () => {
  it('removes the retired entry with its display-only fields and attached comment, keeping every other row', () => {
    const result = dropRetiredPermissionPreset(DRIFT_LAYER)
    expect(result.removed).toBe(true)
    expect(result.text).not.toContain('delegated-full-access')
    expect(result.text).not.toContain('委托完全权限')
    expect(result.text).not.toContain('selectable')
    expect(result.text).not.toContain('子代理会话')
    expect(result.text).toContain('read-only:')
    expect(result.text).toContain('workspace-write:')
    expect(result.text).toContain('danger-full-access:')
    expect(result.text).toContain('defaultPreset: danger-full-access')
    expect(result.text).toContain('agent-default-model')
    expect(result.text).toContain('preference: dark')
    expect(result.text.endsWith('\n')).toBe(true)
    expect(result.text.endsWith('\n\n')).toBe(false)
  })

  it('is idempotent: a cleaned layer is returned verbatim', () => {
    const once = dropRetiredPermissionPreset(DRIFT_LAYER)
    const twice = dropRetiredPermissionPreset(once.text)
    expect(twice.removed).toBe(false)
    expect(twice.text).toBe(once.text)
  })

  it('leaves a layer without a permission row untouched', () => {
    const layer = '- id: ui-theme\n  config:\n    preference: dark\n'
    expect(dropRetiredPermissionPreset(layer)).toEqual({ text: layer, removed: false })
  })

  it('leaves a permission row without the retired key untouched', () => {
    const layer = '- id: permission\n  config:\n    presets:\n      workspace-write:\n        sandbox: workspace-write\n        approval: ask\n'
    expect(dropRetiredPermissionPreset(layer)).toEqual({ text: layer, removed: false })
  })

  it('returns malformed YAML unchanged so launcher validation owns the error', () => {
    const layer = '- id: permission\n  config: [unclosed\n'
    expect(dropRetiredPermissionPreset(layer)).toEqual({ text: layer, removed: false })
  })

  it('removes the retired key from a permission row nested under insert', () => {
    const layer = '- insert:\n    - id: permission\n      config:\n        presets:\n          delegated-full-access:\n            sandbox: danger-full-access\n            approval: never\n'
    const result = dropRetiredPermissionPreset(layer)
    expect(result.removed).toBe(true)
    expect(result.text).not.toContain('delegated-full-access')
    expect(result.text).toContain('- insert:')
  })

  it('drops a defaultPreset naming the retired identity so load falls back to the composed default', () => {
    const layer = '- id: permission\n  config:\n    presets:\n      delegated-full-access:\n        sandbox: danger-full-access\n        approval: never\n    defaultPreset: delegated-full-access\n'
    const result = dropRetiredPermissionPreset(layer)
    expect(result.removed).toBe(true)
    expect(result.text).not.toContain('delegated-full-access')
    expect(result.text).not.toContain('defaultPreset')
  })

  it('keeps an official defaultPreset while removing the retired key', () => {
    const result = dropRetiredPermissionPreset(DRIFT_LAYER)
    expect(result.text).toContain('defaultPreset: danger-full-access')
  })
})

describe('retireDelegatedPermissionPreset', () => {
  it('leaves an absent layer alone without creating one', () => {
    const root = scratch()
    expect(retireDelegatedPermissionPreset(root)).toBe(false)
    expect(existsSync(join(root, 'cordis.patch.yml'))).toBe(false)
  })

  it('rewrites a drift layer in place and reports false on the second pass', () => {
    const root = scratch()
    const layerPath = join(root, 'cordis.patch.yml')
    writeFileSync(layerPath, DRIFT_LAYER)
    expect(retireDelegatedPermissionPreset(root)).toBe(true)
    const cleaned = readFileSync(layerPath, 'utf8')
    expect(cleaned).not.toContain('delegated-full-access')
    expect(cleaned).toContain('defaultPreset: danger-full-access')
    expect(retireDelegatedPermissionPreset(root)).toBe(false)
    expect(readFileSync(layerPath, 'utf8')).toBe(cleaned)
  })

  it('leaves a malformed layer byte-for-byte untouched', () => {
    const root = scratch()
    const layerPath = join(root, 'cordis.patch.yml')
    const broken = '- id: permission\n  config: [unclosed\n'
    writeFileSync(layerPath, broken)
    expect(retireDelegatedPermissionPreset(root)).toBe(false)
    expect(readFileSync(layerPath, 'utf8')).toBe(broken)
  })
})

describe('ensureProfile retirement wiring', () => {
  function fixture(): { root: string; profileDirectory: string; paths: Parameters<typeof ensureProfile>[0] } {
    const root = scratch()
    const distributionDirectory = join(root, 'distribution')
    const profileDirectory = join(root, 'home', 'profiles', 'plus')
    mkdirSync(distributionDirectory, { recursive: true })
    writeFileSync(join(distributionDirectory, 'package.json'), JSON.stringify({
      name: '@sparkelf/dsh-plus',
      version: '0.2.9-alpha.174',
      dshPlus: {
        compatibility: { dsh: '>=0.2.3-alpha.4' },
        runtime: { version: '0.2.3-alpha.4' },
        omission: { package: '@sparkelf/dsh-omitted', version: '0.2.1-alpha.51' },
        profile: { bundles: ['@deepseek-ai/dsh-base'], dependencies: {}, allowBuilds: {} },
        patchSet: {
          formatVersion: 1,
          entries: [{
            id: 'demo',
            file: './patches/demo.patch',
            target: { kind: 'dsh-source', packages: ['@deepseek-ai/dsh-web-frontend'] },
          }],
        },
      },
    }))
    return {
      root,
      profileDirectory,
      paths: {
        home: join(root, 'home'),
        profileName: 'plus',
        omittedPackages: {},
        profileDirectory,
        distributionDirectory,
      },
    }
  }

  it('cleans a carried drift layer on the upgrade path and keeps the operator rows', () => {
    const { profileDirectory, paths } = fixture()
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(join(profileDirectory, 'package.json'), JSON.stringify({ name: 'dsh-profile-plus', private: true, type: 'module', dependencies: {} }))
    writeFileSync(join(profileDirectory, 'cordis.patch.yml'), DRIFT_LAYER)
    expect(ensureProfile(paths, undefined, [], true)).toBe(false)
    const layer = readFileSync(join(profileDirectory, 'cordis.patch.yml'), 'utf8')
    expect(layer).not.toContain('delegated-full-access')
    expect(layer).not.toContain('委托完全权限')
    expect(layer).toContain('agent-default-model')
    expect(layer).toContain('defaultPreset: danger-full-access')
  })

  it('cleans a drift layer present before a fresh materialization', () => {
    const { profileDirectory, paths } = fixture()
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(join(profileDirectory, 'cordis.patch.yml'), DRIFT_LAYER)
    expect(ensureProfile(paths, undefined, [], true)).toBe(true)
    expect(readFileSync(join(profileDirectory, 'cordis.patch.yml'), 'utf8')).not.toContain('delegated-full-access')
  })
})
