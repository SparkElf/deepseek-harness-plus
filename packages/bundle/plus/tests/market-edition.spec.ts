import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseEntryYaml, type PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import { projectEdition, readDistributionFacts } from '../src/manifest.ts'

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

  it('keeps the plugin market out of the personal edition', () => {
    const personal = facts.editions.personal
    expect(personal).toBeDefined()
    expect(personal?.bundles).not.toContain('dshmarket')
    expect(personal?.packages).not.toContain('dshmarket')
    const projection = projectEdition(facts, 'personal')
    expect(projection.bundles).not.toContain('dshmarket')
    expect(projection.dependencies.dshmarket).toBeUndefined()
  })

  it('keeps the plugin market in the team edition', () => {
    const team = facts.editions.team
    expect(team?.bundles).toContain('dshmarket')
    expect(team?.packages).toContain('dshmarket')
    const projection = projectEdition(facts, 'team')
    expect(projection.bundles).toContain('dshmarket')
    expect(projection.dependencies.dshmarket).toBeDefined()
  })

  it('mounts the client-only Office preview the market no longer shims for personal', () => {
    // Office native preview declares dsh.client and no dsh.bundle, so no bundle row carries it.
    // The personal edition drops the market that auto-shimmed client-only dependencies, so the
    // Plus layer inserts it explicitly and the personal mount set stays whole.
    expect(plusInsertNames()).toContain('@deepseek-ai/dsh-client-ui-office-frame-forwarding')
    const projection = projectEdition(facts, 'personal')
    expect(projection.dependencies['@deepseek-ai/dsh-client-ui-office-frame-forwarding']).toBeDefined()
  })

  it('does not insert the market bundle into the Plus patch layer', () => {
    // dshmarket reaches an edition through its bundle row, never through a Plus insert.
    expect(plusInsertNames()).not.toContain('dshmarket')
  })
})
