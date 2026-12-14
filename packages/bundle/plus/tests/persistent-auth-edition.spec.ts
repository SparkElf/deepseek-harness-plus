import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { capabilityPatchLayer } from '../src/capabilities.ts'
import { readDistributionFacts, type ProfileEdition } from '../src/manifest.ts'
import { readPatchSet } from '../src/patch-set.ts'
import { seedEditionAuthenticationToken } from '../src/profile.ts'

const distributionDirectory = join(fileURLToPath(import.meta.url), '../..')

describe('personal edition persistent authentication-token policy', () => {
  const roots: string[] = []

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  function scratch(): string {
    const root = mkdtempSync(join(tmpdir(), 'dsh-plus-auth-seed-'))
    roots.push(root)
    return root
  }

  function personalEdition(overrides: Partial<ProfileEdition> = {}): ProfileEdition {
    return {
      label: '个人版',
      profile: 'plus',
      bundles: [],
      packages: [],
      omit: [],
      excludePackages: [],
      authenticationToken: { cookieMaxAgeDays: 36500, launchTokenMode: 'persistent' },
      ...overrides,
    }
  }

  it('enables persistent launchTokenMode and long cookie lifetime only on personal edition', () => {
    const facts = readDistributionFacts(distributionDirectory)
    expect(facts.editions.personal?.authenticationToken).toEqual({
      cookieMaxAgeDays: 36500,
      launchTokenMode: 'persistent',
    })
    expect(facts.editions.team?.authenticationToken).toBeUndefined()
    expect(facts.editions['intranet-team']?.authenticationToken).toBeUndefined()
    expect(facts.editions.police?.authenticationToken).toBeUndefined()
  })

  it('declares the source patch entry for host-authentication-token', () => {
    const manifest = JSON.parse(readFileSync(join(distributionDirectory, 'package.json'), 'utf8')) as Record<string, unknown>
    const patchSet = readPatchSet(distributionDirectory, manifest)
    const entry = patchSet.entries.find(item => item.id === 'host-authentication-token-persistent-launch-token')
    expect(entry).toMatchObject({
      scope: 'plus',
      file: 'patches/host-authentication-token-persistent-launch-token.patch',
      target: {
        kind: 'dsh-source',
        packages: ['@deepseek-ai/dsh-host-authentication-token'],
        paths: ['packages/host/authentication-token/'],
      },
    })
  })

  it('rejects malformed authenticationToken edition declarations', () => {
    for (const bad of [
      { cookieMaxAgeDays: 0, launchTokenMode: 'persistent' },
      { cookieMaxAgeDays: 1.5, launchTokenMode: 'persistent' },
      { cookieMaxAgeDays: 36500, launchTokenMode: 'forever' },
      'invalid',
    ]) {
      const root = scratch()
      mkdirSync(join(root, 'patches'), { recursive: true })
      writeFileSync(join(root, 'patches', 'p.patch'), 'diff --git a/x b/x\n')
      writeFileSync(join(root, 'package.json'), JSON.stringify({
        name: '@sparkelf/dsh-plus',
        version: '1.0.0',
        dshPlus: {
          sourceBase: { revision: 'a'.repeat(40) },
          compatibility: { dsh: '>=0.3.0-rc.1' },
          runtime: { version: '0.3.0-rc.1' },
          omission: { package: '@sparkelf/dsh-omitted', version: '0.1.0' },
          patchSet: {
            formatVersion: 1,
            entries: [{ id: 'p', dsh: '>=0.3.0-rc.1', file: './patches/p.patch', retireWhen: 'later', target: { kind: 'dsh-source', paths: ['packages/'] } }],
          },
          profile: { bundles: [], dependencies: {}, allowBuilds: {} },
          editions: {
            personal: { label: 'P', profile: 'plus', bundles: [], packages: [], authenticationToken: bad },
          },
        },
      }))
      expect(() => readDistributionFacts(root)).toThrow(/authenticationToken/u)
    }
  })

  it('seeds cordis.patch.yml when absent or empty and preserves capability & user edits', () => {
    const fresh = scratch()
    seedEditionAuthenticationToken(fresh, personalEdition())
    const seeded = readFileSync(join(fresh, 'cordis.patch.yml'), 'utf8')
    expect(seeded).toContain('- id: authentication-token')
    expect(seeded).toContain('cookieMaxAgeDays: 36500')
    expect(seeded).toContain('launchTokenMode: persistent')

    const withCapabilities = capabilityPatchLayer({ enabled: ['officecli'] }, seeded)
    expect(withCapabilities).toContain('- id: officecli')
    expect(withCapabilities).toContain('- id: authentication-token')
    expect(withCapabilities).toContain('launchTokenMode: persistent')

    const emptyArrayDir = scratch()
    writeFileSync(join(emptyArrayDir, 'cordis.patch.yml'), '# header comment\n[]\n')
    seedEditionAuthenticationToken(emptyArrayDir, personalEdition())
    const replaced = readFileSync(join(emptyArrayDir, 'cordis.patch.yml'), 'utf8')
    expect(replaced).toContain('# header comment')
    expect(replaced).not.toContain('[]')
    expect(replaced).toContain('- id: authentication-token')
  })

  it('appends cleanly alongside !!js entries without mutating them and leaves custom config intact', () => {
    const existingDir = scratch()
    const before = [
      '- id: connection',
      '  config:',
      '    trustedHosts: !!js ctx.webStartup.trustedHosts',
      '',
    ].join('\n')
    writeFileSync(join(existingDir, 'cordis.patch.yml'), before)
    seedEditionAuthenticationToken(existingDir, personalEdition())
    const after = readFileSync(join(existingDir, 'cordis.patch.yml'), 'utf8')
    expect(after).toContain('trustedHosts: !!js ctx.webStartup.trustedHosts')
    expect(after).toContain('- id: authentication-token')

    const customDir = scratch()
    const custom = [
      '- id: authentication-token',
      '  config:',
      '    cookieMaxAgeDays: 7',
      '    launchTokenMode: ephemeral',
      '',
    ].join('\n')
    writeFileSync(join(customDir, 'cordis.patch.yml'), custom)
    seedEditionAuthenticationToken(customDir, personalEdition())
    expect(readFileSync(join(customDir, 'cordis.patch.yml'), 'utf8')).toBe(custom)

    const nonPersonal = scratch()
    const { authenticationToken: _omitted, ...editionWithoutAuth } = personalEdition()
    seedEditionAuthenticationToken(nonPersonal, editionWithoutAuth)
    expect(existsSync(join(nonPersonal, 'cordis.patch.yml'))).toBe(false)
  })
})
