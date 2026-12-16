import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { parseEntryYaml, type PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import { projectEdition, readDistributionFacts } from '../src/manifest.ts'
import { ensureProfile, seedMarketSidebarEntry } from '../src/profile.ts'
import type { ProfileEdition } from '../src/manifest.ts'

/** The shipped distribution under test, read from its own manifest rather than a fixture. */
const distributionDirectory = join(fileURLToPath(import.meta.url), '../..')

/**
 * Package names the Plus patch layer inserts. The layer also carries id-targeted rows that
 * reconfigure entries an earlier bundle layer supplies, so only its `insert` rows name the
 * packages Plus itself brings into the tree.
 */
function plusInsertNames(): string[] {
  const parsed: unknown = parseEntryYaml(readFileSync(join(distributionDirectory, 'cordis.patch.yml'), 'utf8'))
  if (!Array.isArray(parsed)) throw new Error('cordis.patch.yml must be a top-level list of patches')
  const names: string[] = []
  const walk = (rows: readonly { name?: unknown; group?: unknown; config?: unknown }[]): void => {
    for (const row of rows) {
      if (typeof row.name === 'string') names.push(row.name)
      if (row.group === true && Array.isArray(row.config)) walk(row.config as typeof rows)
    }
  }
  for (const patch of parsed as PatchOptions[]) {
    if (Array.isArray(patch.insert)) walk(patch.insert as { name?: unknown; group?: unknown; config?: unknown }[])
  }
  return names
}

describe('market edition composition', () => {
  const facts = readDistributionFacts(distributionDirectory)

  it('keeps the plugin market in the personal edition with its sidebar row seeded off', () => {
    const personal = facts.editions.personal
    expect(personal).toBeDefined()
    expect(personal?.bundles).toContain('dshmarket')
    expect(personal?.packages).toContain('dshmarket')
    expect(personal?.marketSidebarEntry).toBe(false)
    const projection = projectEdition(facts, 'personal')
    expect(projection.bundles).toContain('dshmarket')
    expect(projection.dependencies.dshmarket).toBe('^1.85.1')
  })

  it('keeps the plugin market in the team edition on the market default', () => {
    const team = facts.editions.team
    expect(team?.bundles).toContain('dshmarket')
    expect(team?.packages).toContain('dshmarket')
    // No edition fact: the team sidebar keeps the market's own default (on since 1.85.1).
    expect(team?.marketSidebarEntry).toBeUndefined()
    const projection = projectEdition(facts, 'team')
    expect(projection.bundles).toContain('dshmarket')
    expect(projection.dependencies.dshmarket).toBeDefined()
  })

  it('mounts the client-only Office preview through the Plus layer beside the restored market', () => {
    // Office native preview declares dsh.client and no dsh.bundle; source apply links it from
    // the patched checkout, so it stays out of npm profile dependencies and bundles while the
    // Plus cordis.patch.yml layer mounts it explicitly.
    expect(plusInsertNames()).toContain('@deepseek-ai/dsh-client-ui-office-frame-forwarding')
    const projection = projectEdition(facts, 'personal')
    expect(projection.dependencies['@deepseek-ai/dsh-client-ui-office-frame-forwarding']).toBeUndefined()
    expect(projection.bundles).not.toContain('@deepseek-ai/dsh-client-ui-office-frame-forwarding')
  })

  it('does not insert the market bundle into the Plus patch layer', () => {
    // dshmarket reaches an edition through its bundle row, never through a Plus insert.
    expect(plusInsertNames()).not.toContain('dshmarket')
  })
})

describe('market sidebar-entry seed', () => {
  const roots: string[] = []

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  function scratch(): string {
    const root = mkdtempSync(join(tmpdir(), 'dsh-plus-market-seed-'))
    roots.push(root)
    return root
  }

  /** One edition over the shipped shape; only the fields the seed reads vary. */
  function edition(overrides: Partial<ProfileEdition> = {}): ProfileEdition {
    return {
      label: '个人版',
      profile: 'plus',
      bundles: ['dshmarket'],
      packages: ['dshmarket'],
      omit: [],
      excludePackages: [],
      marketSidebarEntry: false,
      ...overrides,
    }
  }

  function statePath(profile: string): string {
    return join(profile, '.dsh-market', 'state.json')
  }

  function writeState(profile: string, text: string): void {
    mkdirSync(join(profile, '.dsh-market'), { recursive: true })
    writeFileSync(statePath(profile), text)
  }

  it('seeds a fresh profile with the off answer', () => {
    const profile = scratch()
    seedMarketSidebarEntry(profile, edition())
    expect(JSON.parse(readFileSync(statePath(profile), 'utf8'))).toEqual({ sidebarEntry: false })
  })

  it('merges into an existing state that carries no answer', () => {
    const profile = scratch()
    writeState(profile, JSON.stringify({ disabled: ['dsh-video-preview'], groups: { g: ['a'] }, groupOrder: ['g'] }))
    seedMarketSidebarEntry(profile, edition())
    expect(JSON.parse(readFileSync(statePath(profile), 'utf8'))).toEqual({
      disabled: ['dsh-video-preview'],
      groups: { g: ['a'] },
      groupOrder: ['g'],
      sidebarEntry: false,
    })
  })

  it('never overwrites a saved user answer, on or off', () => {
    for (const saved of [true, false]) {
      const profile = scratch()
      const text = JSON.stringify({ sidebarEntry: saved, disabled: [] }, null, 2) + '\n'
      writeState(profile, text)
      seedMarketSidebarEntry(profile, edition())
      expect(readFileSync(statePath(profile), 'utf8')).toBe(text)
    }
  })

  it('leaves an unreadable or non-object state file to the market recovery', () => {
    for (const text of ['not json', '[]', 'null']) {
      const profile = scratch()
      writeState(profile, text)
      seedMarketSidebarEntry(profile, edition())
      expect(readFileSync(statePath(profile), 'utf8')).toBe(text)
    }
  })

  it('does not seed an edition that leaves the market default', () => {
    const profile = scratch()
    // exactOptionalPropertyTypes forbids an explicit undefined override and the edition
    // facts are readonly; rest-destructuring omits the optional property, expressing the
    // same "market default" (absent) edition fact.
    const { marketSidebarEntry: seededOff, ...marketDefault } = edition()
    void seededOff
    seedMarketSidebarEntry(profile, marketDefault)
    seedMarketSidebarEntry(profile, undefined)
    expect(existsSync(join(profile, '.dsh-market'))).toBe(false)
  })

  it('does not seed an edition that does not install the market', () => {
    const profile = scratch()
    seedMarketSidebarEntry(profile, edition({ bundles: [], packages: ['@sparkelf/dsh-mineru'] }))
    expect(existsSync(join(profile, '.dsh-market'))).toBe(false)
  })
})

describe('market sidebar-entry materialization', () => {
  const roots: string[] = []

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  function paths(root: string): {
    home: string
    profileName: string
    profileDirectory: string
    distributionDirectory: string
    omittedPackages: Record<string, string>
  } {
    return {
      home: root,
      profileName: 'plus',
      profileDirectory: join(root, 'profiles', 'plus'),
      distributionDirectory,
      omittedPackages: {},
    }
  }

  it('seeds the personal answer while materializing the shipped edition', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-plus-market-materialize-'))
    roots.push(root)
    // A dry run writes the profile files without installing the tree; the seed is a profile
    // file, so it must land on this path exactly as a real install would write it.
    ensureProfile(paths(root), 'personal', [], true)
    const state = JSON.parse(readFileSync(join(paths(root).profileDirectory, '.dsh-market', 'state.json'), 'utf8')) as { sidebarEntry?: unknown }
    expect(state.sidebarEntry).toBe(false)
  })

  it('leaves the team answer to the market default', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-plus-market-materialize-'))
    roots.push(root)
    ensureProfile(paths(root), 'team', [], true)
    expect(existsSync(join(paths(root).profileDirectory, '.dsh-market'))).toBe(false)
  })
})
