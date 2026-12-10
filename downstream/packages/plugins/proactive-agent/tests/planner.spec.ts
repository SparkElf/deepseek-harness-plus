/**
 * Idle Planner: the one-sentence prompt, four read-only workers, the ≤2/day
 * retry ledger counted from summaries, and the offline degradation marker.
 */
import { describe, expect, it } from 'vitest'
import {
  IDLE_PLANNER_PROMPT, MAX_WORKER_RETRIES_PER_DAY, READONLY_TOOL_WHITELIST,
  READONLY_WORKERS, UNVERIFIED_MARKER, canDispatchWorker, countWorkerFailuresToday,
  markUnverified, renderWorkerBrief, workerSummaryTask,
} from '../src/planner.ts'
import type { SummaryRecord } from '../src/directory.ts'

function failure(workerKey: string, day: string, hour: string): SummaryRecord {
  return {
    meta: { task: workerSummaryTask(workerKey), created_at: `${day}T${hour}:00:00.000Z`, outcome: 'failed', delivery: 'n/a' },
    body: '',
    relPath: `summary/${day}-worker-${workerKey}-${hour}.md`,
  }
}

describe('planner prompt and workers', () => {
  it('the planner prompt is one sentence with the SLEEP exit', () => {
    expect(IDLE_PLANNER_PROMPT).toContain('没有 SLEEP')
    expect(IDLE_PLANNER_PROMPT.split('。').filter(part => part.trim() !== '')).toHaveLength(1)
  })

  it('there are exactly four workers, all read-only', () => {
    expect(READONLY_WORKERS.map(worker => worker.key)).toEqual([
      'mainline-draft', 'review-diff', 'web-research', 'cross-thread-insight',
    ])
    for (const worker of READONLY_WORKERS) {
      for (const tool of worker.tools) expect(READONLY_TOOL_WHITELIST).toContain(tool)
      expect(worker.tools).not.toContain('write')
      expect(worker.tools).not.toContain('bash')
      expect(worker.tools).not.toContain('edit')
    }
    expect(READONLY_TOOL_WHITELIST).toEqual(['search', 'fetch', 'read', 'inspect'])
  })

  it('only web-research carries fetch; the brief states the read-only rule and retry cap', () => {
    const withFetch = READONLY_WORKERS.filter(worker => worker.tools.includes('fetch'))
    expect(withFetch.map(worker => worker.key)).toEqual(['web-research'])
    const brief = renderWorkerBrief(READONLY_WORKERS[0])
    expect(brief).toContain('只读，禁写')
    expect(brief).toContain('重试上限 2 次')
  })
})

describe('retry ledger', () => {
  const now = new Date('2026-12-09T12:00:00Z')

  it('counts only today\'s failed runs of the same worker', () => {
    const summaries = [
      failure('web-research', '2026-12-09', '01'),
      failure('web-research', '2026-12-09', '02'),
      failure('web-research', '2026-12-08', '23'),
      failure('review-diff', '2026-12-09', '03'),
      { meta: { task: workerSummaryTask('web-research'), created_at: '2026-12-09T04:00:00.000Z', outcome: 'ok', delivery: 'n/a' }, body: '', relPath: 'summary/ok.md' },
    ]
    expect(countWorkerFailuresToday(summaries, 'web-research', '2026-12-09')).toBe(2)
    expect(countWorkerFailuresToday(summaries, 'review-diff', '2026-12-09')).toBe(1)
  })

  it('dispatch is allowed below the cap and refused at it', () => {
    expect(MAX_WORKER_RETRIES_PER_DAY).toBe(2)
    expect(canDispatchWorker([], 'web-research', now)).toBe(true)
    expect(canDispatchWorker([failure('web-research', '2026-12-09', '01')], 'web-research', now)).toBe(true)
    expect(canDispatchWorker([
      failure('web-research', '2026-12-09', '01'),
      failure('web-research', '2026-12-09', '02'),
    ], 'web-research', now)).toBe(false)
    // Yesterday's failures do not consume today's budget.
    expect(canDispatchWorker([
      failure('web-research', '2026-12-08', '01'),
      failure('web-research', '2026-12-08', '02'),
    ], 'web-research', now)).toBe(true)
  })
})

describe('offline degradation', () => {
  it('marks degraded research once, idempotently', () => {
    const marked = markUnverified('# 调研草案')
    expect(marked).toContain(UNVERIFIED_MARKER)
    expect(markUnverified(marked)).toBe(marked)
  })
})