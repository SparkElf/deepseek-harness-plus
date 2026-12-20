/**
 * Regression inventory for the session-query performance optimizations.
 *
 * The 2026-12-14 IO storm root cause was a re-fork silently dropping five
 * optimizations that lived only in bare source, never registered in the patch
 * set, so the next materialization from official source rebuilt without them.
 * This guard pins each optimization marker in BOTH the committed source and the
 * registered patch payload that carries it into the serving build: a re-fork or
 * base upgrade that drops a marker from either plane fails here instead of
 * shipping a regression. The serving build is official source plus the patch
 * set, so a marker present in the registered patch is present in the serving
 * build by construction.
 */

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readPatchSet } from '../src/patch-set.ts'

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const distribution = resolve(repositoryRoot, 'packages/bundle/plus')

/** One optimization marker, the source that owns it, and the registered patch carrying it. */
interface InventoryItem {
  readonly name: string
  readonly marker: string
  readonly source: string
  readonly patchId: string
}

const inventory: readonly InventoryItem[] = [
  {
    name: 'worker cold-read decode offload',
    marker: 'decodeCurrentInWorker',
    source: 'packages/session/session-persistence-jsonl/src/migration-verifier.ts',
    patchId: 'session-query-worker-cold-read-offload',
  },
  {
    name: 'worker cold-read decode entry',
    marker: 'readAndDecodeJsonlCurrent',
    source: 'packages/session/session-persistence-jsonl/src/generation.ts',
    patchId: 'session-query-worker-cold-read-offload',
  },
  {
    name: 'async stored-event validation',
    marker: 'validateStoredEventsAsync',
    source: 'packages/session/session-persistence/src/storage-contract.ts',
    patchId: 'session-query-worker-cold-read-offload',
  },
  {
    name: 'async search-document build',
    marker: 'buildSessionEventSearchDocumentsAsync',
    source: 'packages/session-query/session-query/src/documents.ts',
    patchId: 'session-query-async-document-build',
  },
  {
    name: 'CJK-aware FTS tokenizer',
    marker: 'tokenizeSearchText',
    source: 'packages/session-query/session-query-sqlite/src/query.ts',
    patchId: 'session-query-sqlite-cjk-async-title',
  },
  {
    name: 'CJK-aware FTS query twin',
    marker: 'buildFtsQuery',
    source: 'packages/session-query/session-query-sqlite/src/query.ts',
    patchId: 'session-query-sqlite-cjk-async-title',
  },
  {
    name: 'additive derived-schema migration',
    marker: 'migrateDerivedSchema',
    source: 'packages/session-query/session-query-sqlite/src/schema.ts',
    patchId: 'session-query-sqlite-cjk-async-title',
  },
  {
    name: 'async observation in the SQLite engine',
    marker: 'buildSessionEventSearchDocumentsAsync',
    source: 'packages/session-query/session-query-sqlite/src/index.ts',
    patchId: 'session-query-sqlite-cjk-async-title',
  },
  {
    name: 'graceful reconcile budget (surviving best-effort reconcile)',
    marker: 'reconcileBudgetMs',
    source: 'packages/session-query/session-query-sqlite/src/index.ts',
    patchId: 'session-query-sqlite-cjk-async-title',
  },
  {
    name: 'bounded best-effort reconcile interruption & warning page',
    marker: '_reconcileBestEffort',
    source: 'packages/session-query/session-query-sqlite/src/index.ts',
    patchId: 'session-query-sqlite-cjk-async-title',
  },
  {
    name: 'opt-in session byte ceiling during reconciliation',
    marker: 'maxIndexSessionBytes',
    source: 'packages/session-query/session-query-sqlite/src/index.ts',
    patchId: 'session-query-sqlite-cjk-async-title',
  },
  {
    name: 'SQLite-side bounded snippet window projection',
    marker: 'snippet_text',
    source: 'packages/session-query/session-query-sqlite/src/index.ts',
    patchId: 'session-query-sqlite-cjk-async-title',
  },
  {
    name: 'BM25-based ranking before highlight',
    marker: 'bm25(persisted_docs)',
    source: 'packages/session-query/session-query-sqlite/src/index.ts',
    patchId: 'session-query-sqlite-cjk-async-title',
  },
  {
    name: 'page-only highlight and snippet pass',
    marker: '_highlightRankedRows',
    source: 'packages/session-query/session-query-sqlite/src/index.ts',
    patchId: 'session-query-sqlite-cjk-async-title',
  },
  {
    name: 'unreadable log skip-and-warn classification',
    marker: 'isUnreadableSessionLog',
    source: 'packages/session-query/session-query-sqlite/src/index.ts',
    patchId: 'session-query-sqlite-cjk-async-title',
  },
  {
    name: 'degraded search warning surface on SessionSearchPage',
    marker: 'warning?: string',
    source: 'packages/session-query/session-query/src/types.ts',
    patchId: 'session-query-async-document-build',
  },
  {
    name: 'tool stale-cursor retry and page-cap bound',
    marker: 'collectPagesWithStaleRetry',
    source: 'packages/experimental/tool-session-query/src/operations.ts',
    patchId: 'tool-session-query-plus',
  },
]

/** Read the registered patch payload for one entry id. */
function patchPayload(patchId: string): string {
  const manifest = JSON.parse(readFileSync(resolve(distribution, 'package.json'), 'utf8')) as Record<string, unknown>
  const patchSet = readPatchSet(distribution, manifest)
  const entry = patchSet.entries.find(candidate => candidate.id === patchId)
  if (entry === undefined) throw new Error(`patch set has no entry "${patchId}"`)
  return readFileSync(resolve(distribution, entry.file), 'utf8')
}

describe('session-query optimization inventory', () => {
  for (const item of inventory) {
    it(`keeps ${item.name} in source and in its registered patch`, () => {
      const source = readFileSync(resolve(repositoryRoot, item.source), 'utf8')
      expect(source, `${item.source} must contain ${item.marker}`).toContain(item.marker)
      const payload = patchPayload(item.patchId)
      // The marker must ride an added line of the registered patch, so a
      // materialization from official source reproduces it in the serving build.
      const added = payload.split('\n').filter(line => line.startsWith('+') && line.includes(item.marker))
      expect(added.length, `patch ${item.patchId} must add ${item.marker}`).toBeGreaterThan(0)
    })
  }

  it('registers every re-ported optimization as a dsh-source patch entry', () => {
    const manifest = JSON.parse(readFileSync(resolve(distribution, 'package.json'), 'utf8')) as Record<string, unknown>
    const patchSet = readPatchSet(distribution, manifest)
    for (const patchId of [
      'session-query-worker-cold-read-offload',
      'session-query-async-document-build',
      'session-query-sqlite-cjk-async-title',
      'tool-session-query-plus',
    ]) {
      const entry = patchSet.entries.find(candidate => candidate.id === patchId)
      expect(entry, `missing registered entry ${patchId}`).toBeDefined()
      expect(entry?.target.kind).toBe('dsh-source')
    }
  })

  it('enables reconcileBudgetMs in Plus cordis.patch.yml for session-query-sqlite', () => {
    const cordisPatch = readFileSync(resolve(distribution, 'cordis.patch.yml'), 'utf8')
    expect(cordisPatch).toMatch(/id:\s*session-query-sqlite[\s\S]*reconcileBudgetMs:\s*25000/)
  })
})
