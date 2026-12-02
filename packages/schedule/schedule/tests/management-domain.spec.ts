/**
 * Durable `schedule/change` decoding and run-log derivation. The domain-level pause/resume fold and
 * `scheduleView` this file once covered moved to the storage/management layer (see management.spec.ts and
 * storage-evolution.spec.ts); the durable change log now carries only create, delete, dispatch, and run.
 */

import { describe, expect, it } from 'vitest'
import { decodeScheduleChange } from '../src/domain.ts'
import { scheduleRunLogs } from '../src/history.ts'
import type { SessionEvent } from '@deepseek-ai/dsh-session'

function event(data: unknown, seq = 0, time = 1_000): SessionEvent {
  return { type: 'schedule/change', seq, time, data } as SessionEvent
}

function created(id: string, scheduledAt = '2026-08-05T12:05:00.000Z'): unknown {
  return {
    version: 1,
    operation: 'create',
    schedule: {
      id,
      kind: 'every',
      prompt: 'check metrics',
      everySeconds: 300,
      scheduledAt,
    },
  }
}

describe('Schedule durable change decoding', () => {
  it('decodes create, delete, run, and dispatch changes strictly', () => {
    expect(decodeScheduleChange(created('schedule-1')))
      .toMatchObject({ operation: 'create', schedule: { id: 'schedule-1' } })
    expect(decodeScheduleChange({ version: 1, operation: 'delete', id: 'schedule-1' }))
      .toEqual({ version: 1, operation: 'delete', id: 'schedule-1' })
    const run = decodeScheduleChange({
      version: 1,
      operation: 'run',
      run: {
        runId: 'run-1',
        scheduleId: 'schedule-1',
        at: '2026-08-05T12:00:00.000Z',
        status: 'triggered',
        trigger: 'manual',
        durationMs: 3,
      },
    })
    expect(run).toMatchObject({ operation: 'run', run: { runId: 'run-1', status: 'triggered' } })
    expect(decodeScheduleChange({ version: 1, operation: 'dispatch', id: 'schedule-1' }))
      .toEqual({ version: 1, operation: 'dispatch', id: 'schedule-1' })
    expect(() => decodeScheduleChange({ version: 1, operation: 'pause', id: 'schedule-1' }))
      .toThrow(/operation must be create, delete, dispatch, or run/)
  })
})

describe('Schedule run logs', () => {
  it('derives run logs from explicit receipts and older dispatch-only streams', () => {
    const explicit = scheduleRunLogs([
      event(created('schedule-1'), 0),
      event({
        version: 1,
        operation: 'run',
        run: {
          runId: 'run-1',
          scheduleId: 'schedule-1',
          at: '2026-08-05T12:01:00.000Z',
          status: 'triggered',
          trigger: 'manual',
          durationMs: 4,
        },
      }, 1, Date.parse('2026-08-05T12:01:00.000Z')),
    ])
    expect(explicit).toEqual([{
      runId: 'run-1',
      scheduleId: 'schedule-1',
      at: '2026-08-05T12:01:00.000Z',
      status: 'triggered',
      trigger: 'manual',
      durationMs: 4,
    }])

    const legacy = scheduleRunLogs([
      event(created('schedule-1'), 0),
      event({ version: 1, operation: 'dispatch', id: 'schedule-1' }, 1, Date.parse('2026-08-05T12:05:00.000Z')),
    ])
    expect(legacy).toMatchObject([{
      scheduleId: 'schedule-1',
      status: 'dispatched',
      trigger: 'due',
      durationMs: 0,
    }])

    const deduped = scheduleRunLogs([
      event(created('schedule-1'), 0),
      event({ version: 1, operation: 'dispatch', id: 'schedule-1' }, 1, Date.parse('2026-08-05T12:05:00.000Z')),
      event({
        version: 1,
        operation: 'run',
        run: {
          runId: 'run-due',
          scheduleId: 'schedule-1',
          at: '2026-08-05T12:05:00.000Z',
          status: 'dispatched',
          trigger: 'due',
          durationMs: 0,
        },
      }, 2, Date.parse('2026-08-05T12:05:00.000Z')),
    ])
    expect(deduped.map(entry => entry.runId)).toEqual(['run-due'])
  })
})
