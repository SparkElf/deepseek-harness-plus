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
const EXEC_HOST_BUNDLE = '@deepseek-ai/dsh-client-ui-exec-host'
/** The bundle and the Host packages its patch inserts, source-linked from DSH checkout. */
const EXEC_HOST_FAMILY = [
  EXEC_HOST_BUNDLE,
  '@deepseek-ai/dsh-exec-host',
  '@deepseek-ai/dsh-exec-host-ssh',
  '@deepseek-ai/dsh-exec-host-ssh-config',
  '@deepseek-ai/dsh-tool-exec-host',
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

describe('review and exec-host edition defaults', () => {
  const facts = readDistributionFacts(distributionDirectory)

  it.each([undefined, ...EDITION_IDS])('mounts auto-review and exec-host in edition %s without pinning official npm deps', editionId => {
    const projection = projectEdition(facts, editionId)
    expect(projection.bundles).toContain(AUTO_REVIEW)
    expect(projection.bundles).toContain(EXEC_HOST_BUNDLE)
    expect(projection.dependencies[AUTO_REVIEW]).toBeUndefined()
    for (const name of EXEC_HOST_FAMILY) {
      expect(projection.dependencies[name]).toBeUndefined()
    }
    if (editionId !== undefined) {
      const edition = facts.editions[editionId]
      expect(edition?.bundles).toContain(AUTO_REVIEW)
      expect(edition?.bundles).toContain(EXEC_HOST_BUNDLE)
      expect(edition?.packages).toContain(AUTO_REVIEW)
      expect(edition?.packages).toContain(EXEC_HOST_BUNDLE)
    }
  })

  it('lets the exec-host bundle insert discovery and routing at their own defaults', () => {
    const rows = bundleInserts(join(distributionDirectory, '../../experimental/client-ui-exec-host/cordis.patch.yml'))
    expect(rows.map(row => row.name)).toEqual([
      '@deepseek-ai/dsh-exec-host',
      '@deepseek-ai/dsh-exec-host-ssh-config',
      '@deepseek-ai/dsh-tool-exec-host',
      EXEC_HOST_BUNDLE,
    ])
    for (const row of rows) expect(row.config).toBeUndefined()
  })

  it('carries the official-bundles-environment-visible patch as a normal dsh-source entry', () => {
    const manifest = JSON.parse(readFileSync(join(distributionDirectory, 'package.json'), 'utf8')) as {
      dshPlus: { patchSet: { entries: { id: string; target: { kind?: string; republish?: boolean } }[] } }
    }
    const entry = manifest.dshPlus.patchSet.entries.find(item => item.id === 'official-bundles-environment-visible')
    expect(entry?.target.kind).toBe('dsh-source')
    expect(entry?.target.republish).toBeUndefined()
    const payload = readFileSync(join(distributionDirectory, 'patches/official-bundles-environment-visible.patch'), 'utf8')
    expect(payload).toContain('packages/util/official-bundles/src/plugin-manager.ts')
  })
})
