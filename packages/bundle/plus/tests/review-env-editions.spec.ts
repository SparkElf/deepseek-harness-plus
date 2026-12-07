import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseEntryYaml, type PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import { projectEdition, readDistributionFacts } from '../src/manifest.ts'

/** The shipped distribution under test, read from its own manifest rather than a fixture. */
const distributionDirectory = join(fileURLToPath(import.meta.url), '../..')

/** Every product edition plus the unselected full distribution. */
const EDITION_IDS = ['personal', 'team', 'intranet-team'] as const

const AUTO_REVIEW = '@deepseek-ai/dsh-experimental-auto-review'
const ENVIRONMENT_BUNDLE = '@deepseek-ai/dsh-client-ui-environment'
/** The bundle and the Host packages its patch inserts, pinned as one reviewed family. */
const ENVIRONMENT_FAMILY = [
  ENVIRONMENT_BUNDLE,
  '@deepseek-ai/dsh-environment',
  '@deepseek-ai/dsh-environment-ssh',
  '@deepseek-ai/dsh-environment-ssh-config',
  '@deepseek-ai/dsh-tool-environment',
] as const

/** One inserted row of a bundle patch, as far as this spec reads it. */
interface InsertRow {
  readonly id?: unknown
  readonly name?: unknown
  readonly config?: unknown
}

/** The rows one bundle patch inserts, in its declared order. */
function bundleInserts(patchPath: string): InsertRow[] {
  const parsed: unknown = parseEntryYaml(readFileSync(patchPath, 'utf8'))
  if (!Array.isArray(parsed)) throw new Error(patchPath + ' must be a top-level list of patches')
  const rows: InsertRow[] = []
  for (const patch of parsed as PatchOptions[]) {
    if (Array.isArray(patch.insert)) rows.push(...patch.insert as InsertRow[])
  }
  return rows
}

describe('review and environment edition defaults', () => {
  const facts = readDistributionFacts(distributionDirectory)

  it.each([undefined, ...EDITION_IDS])('mounts auto-review and the environment option in edition %s', editionId => {
    const projection = projectEdition(facts, editionId)
    expect(projection.bundles).toContain(AUTO_REVIEW)
    expect(projection.bundles).toContain(ENVIRONMENT_BUNDLE)
    if (editionId !== undefined) {
      const edition = facts.editions[editionId]
      expect(edition?.bundles).toContain(AUTO_REVIEW)
      expect(edition?.bundles).toContain(ENVIRONMENT_BUNDLE)
      expect(edition?.packages).toContain(AUTO_REVIEW)
      expect(edition?.packages).toContain(ENVIRONMENT_BUNDLE)
    }
  })

  it.each([undefined, ...EDITION_IDS])('pins the review and environment family at the reviewed runtime in edition %s', editionId => {
    const projection = projectEdition(facts, editionId)
    expect(projection.dependencies[AUTO_REVIEW]).toBe(facts.runtimeVersion)
    for (const name of ENVIRONMENT_FAMILY) {
      expect(projection.dependencies[name]).toBe(facts.runtimeVersion)
    }
  })

  it('lets the environment bundle insert discovery and routing at their own defaults', () => {
    // The bundle patch carries no config overrides: environment-ssh-config discovers every
    // concrete Host alias of the user's SSH configuration, and tool-environment keeps its
    // switch style with allowHostSwitch off, so the model has no change_host tool.
    const rows = bundleInserts(join(distributionDirectory, '../../experimental/client-ui-environment/cordis.patch.yml'))
    expect(rows.map(row => row.name)).toEqual([
      '@deepseek-ai/dsh-environment',
      '@deepseek-ai/dsh-environment-ssh-config',
      '@deepseek-ai/dsh-tool-environment',
      ENVIRONMENT_BUNDLE,
    ])
    for (const row of rows) expect(row.config).toBeUndefined()
  })

  it('source-links official-bundles with the environment option listed', () => {
    // official-bundles is source-linked (republish:false): the mirror builds it from the patched
    // source through linkOfficialPackages, so it carries no npm redirect. The Plus patch still
    // removes the environment bundle from HIDDEN_BUNDLES so the experimental plugins page lists
    // its card even while the official plugin manager hides it.
    expect(facts.redirectIds['@deepseek-ai/dsh-official-bundles']).toBeUndefined()
    expect(facts.redirects['@deepseek-ai/dsh-official-bundles']).toBeUndefined()
    const manifest = JSON.parse(readFileSync(join(distributionDirectory, 'package.json'), 'utf8')) as {
      dshPlus: { patchSet: { entries: { id: string; target: { republish?: boolean; reason?: string } }[] } }
    }
    const entry = manifest.dshPlus.patchSet.entries.find(item => item.id === 'official-bundles-environment-visible')
    expect(entry?.target.republish).toBe(false)
    expect(typeof entry?.target.reason).toBe('string')
    const payload = readFileSync(join(distributionDirectory, 'patches/official-bundles-environment-visible.patch'), 'utf8')
    expect(payload).toContain("-  '@deepseek-ai/dsh-client-ui-environment',")
  })
})
