/**
 * Regression coverage for the plus release bump: only the distribution and the members whose
 * sources changed since the previous release get a new version. Unchanged members and their
 * profile pins stay on their own version line.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { bumpPlus, syncProfileMemberPins } from './bump-plus.mjs'

/** A minimal repository root with the distribution and two plus members. */
function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-bump-plus-spec-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const write = (rel: string, value: unknown): void => {
    const path = join(root, rel)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
  }
  write('packages/bundle/plus/package.json', {
    name: '@sparkelf/dsh-plus',
    version: '0.2.9-alpha.285',
    dependencies: {
      '@sparkelf/dsh-bot-agent': 'workspace:>=0.2.9-alpha.285',
      '@sparkelf/dsh-web-runtime-compat': 'workspace:>=0.2.9-alpha.285',
    },
    dshPlus: {
      profile: {
        dependencies: {
          '@sparkelf/dsh-bot-agent': '0.2.9-alpha.285',
          '@sparkelf/dsh-web-runtime-compat': '0.2.9-alpha.285',
          '@sparkelf/dsh-knowledge-base': '0.6.81',
        },
      },
    },
  })
  write('packages/plus/bot-agent/package.json', { name: '@sparkelf/dsh-bot-agent', version: '0.2.9-alpha.285' })
  write('packages/plus/web-runtime-compat/package.json', { name: '@sparkelf/dsh-web-runtime-compat', version: '0.2.9-alpha.285' })
  return root
}

describe('syncProfileMemberPins', () => {
  it('moves only the pins of the members bumped this release', () => {
    const deps: Record<string, string> = {
      '@sparkelf/dsh-bot-agent': '0.2.9-alpha.272',
      '@sparkelf/dsh-web-runtime-compat': '0.2.9-alpha.272',
      '@sparkelf/dsh-knowledge-base': '0.6.81',
    }
    const changed = syncProfileMemberPins(deps, new Set(['@sparkelf/dsh-bot-agent']), '0.2.9-alpha.274')
    expect(changed).toBe(1)
    expect(deps['@sparkelf/dsh-bot-agent']).toBe('0.2.9-alpha.274')
    expect(deps['@sparkelf/dsh-web-runtime-compat']).toBe('0.2.9-alpha.272')
    expect(deps['@sparkelf/dsh-knowledge-base']).toBe('0.6.81')
  })
})

describe('bumpPlus', () => {
  it('bumps the distribution and only the changed member, leaving the other member and pin alone', () => {
    const root = fixture()
    const changed = bumpPlus('0.2.9-alpha.286', false, { root, changedMembers: ['bot-agent'] })
    const bundle = JSON.parse(readFileSync(join(root, 'packages/bundle/plus/package.json'), 'utf8'))
    const bot = JSON.parse(readFileSync(join(root, 'packages/plus/bot-agent/package.json'), 'utf8'))
    const compat = JSON.parse(readFileSync(join(root, 'packages/plus/web-runtime-compat/package.json'), 'utf8'))
    expect(bundle.version).toBe('0.2.9-alpha.286')
    expect(bot.version).toBe('0.2.9-alpha.286')
    expect(compat.version).toBe('0.2.9-alpha.285')
    expect(bundle.dependencies['@sparkelf/dsh-bot-agent']).toBe('workspace:>=0.2.9-alpha.286')
    expect(bundle.dependencies['@sparkelf/dsh-web-runtime-compat']).toBe('workspace:>=0.2.9-alpha.285')
    expect(bundle.dshPlus.profile.dependencies['@sparkelf/dsh-bot-agent']).toBe('0.2.9-alpha.286')
    expect(bundle.dshPlus.profile.dependencies['@sparkelf/dsh-web-runtime-compat']).toBe('0.2.9-alpha.285')
    expect(bundle.dshPlus.profile.dependencies['@sparkelf/dsh-knowledge-base']).toBe('0.6.81')
    expect(changed.some((entry: { path: string }) => entry.path === 'packages/bundle/plus/package.json')).toBe(true)
  })

  it('bumps only the distribution when no member changed', () => {
    const root = fixture()
    bumpPlus('0.2.9-alpha.286', false, { root, changedMembers: [] })
    const bundle = JSON.parse(readFileSync(join(root, 'packages/bundle/plus/package.json'), 'utf8'))
    expect(bundle.version).toBe('0.2.9-alpha.286')
    expect(bundle.dshPlus.profile.dependencies['@sparkelf/dsh-bot-agent']).toBe('0.2.9-alpha.285')
    const compat = JSON.parse(readFileSync(join(root, 'packages/plus/web-runtime-compat/package.json'), 'utf8'))
    expect(compat.version).toBe('0.2.9-alpha.285')
  })

  it('dry run reports changes without writing', () => {
    const root = fixture()
    const before = readFileSync(join(root, 'packages/bundle/plus/package.json'), 'utf8')
    bumpPlus('0.2.9-alpha.286', true, { root, changedMembers: ['bot-agent'] })
    expect(readFileSync(join(root, 'packages/bundle/plus/package.json'), 'utf8')).toBe(before)
  })

  it('rejects a changed member name that does not exist (negative control)', () => {
    const root = fixture()
    expect(() => bumpPlus('0.2.9-alpha.286', true, { root, changedMembers: ['missing-member'] })).toThrow(/names no packages\/plus member/u)
  })
})
