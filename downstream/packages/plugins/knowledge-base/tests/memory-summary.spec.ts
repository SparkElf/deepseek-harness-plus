/**
 * The one-line display summary shared by the memory graph writer and any read
 * surface: a single sentence, capped around 60 characters, never a newline.
 */
import { describe, expect, it } from 'vitest'
import {
  MEMORY_SUMMARY_MAX_CHARS,
  firstMemorySentence,
  memoryEntrySummary,
} from '../src/memoryDisplay.ts'
import type { AnyMemoryEntry } from '../src/memoryTypes.ts'

const base = { id: 'mem-1', createdAt: '2026-12-01T00:00:00.000Z', privacy: 'normal' as const }

describe('firstMemorySentence', () => {
  it('cuts at the first sentence terminator and keeps it', () => {
    expect(firstMemorySentence('第一句。第二句。')).toBe('第一句。')
    expect(firstMemorySentence('问题？答案！')).toBe('问题？')
    expect(firstMemorySentence('Done. Next one.')).toBe('Done.')
  })

  it('collapses whitespace and newlines into one line', () => {
    expect(firstMemorySentence('第一行\n\n  第二行\t结束。')).toBe('第一行 第二行 结束。')
  })

  it('caps a long sentence at 60 characters with an ellipsis', () => {
    const long = '很长的句子'.repeat(30)
    const summary = firstMemorySentence(`${long}。第二句。`)
    expect(summary.length).toBeLessThanOrEqual(MEMORY_SUMMARY_MAX_CHARS)
    expect(summary.endsWith('…')).toBe(true)
    expect(summary).not.toContain('\n')
  })

  it('returns empty for empty input', () => {
    expect(firstMemorySentence('')).toBe('')
    expect(firstMemorySentence('   \n  ')).toBe('')
  })
})

describe('memoryEntrySummary', () => {
  it('uses the episodic summary', () => {
    const entry: AnyMemoryEntry = { ...base, type: 'episodic', summary: '做了一次下钻。后续。' }
    expect(memoryEntrySummary(entry)).toBe('做了一次下钻。')
  })

  it('uses the type content field for fact/lesson/preference', () => {
    expect(memoryEntrySummary({ ...base, type: 'fact', factKind: 'decision', key: 'K', statement: '事实陈述。' })).toBe('事实陈述。')
    expect(memoryEntrySummary({ ...base, type: 'lesson', errorSignature: 'E', context: 'C', solution: '解法。' })).toBe('解法。')
    expect(memoryEntrySummary({ ...base, type: 'preference', topic: 'T', value: '偏好值。' })).toBe('偏好值。')
  })

  it('falls back to the free body when the content field is empty', () => {
    const entry: AnyMemoryEntry = { ...base, type: 'episodic', summary: '', body: '正文首句。其余。' }
    expect(memoryEntrySummary(entry)).toBe('正文首句。')
  })

  it('uses the SOP trigger as the one-liner, not the numbered steps', () => {
    const entry: AnyMemoryEntry = {
      ...base, type: 'sop', slug: 'fanout-demo', title: '收口协议', status: 'draft', version: 1,
      trigger: 'fan-out 子任务超范围扩面。第二句。',
      steps: ['派发时声明范围边界', '收到收口指令立即停止'],
    }
    // The numbered steps ("1. …") must not cut the summary at the "1." marker.
    expect(memoryEntrySummary(entry)).toBe('fan-out 子任务超范围扩面。')
  })
})
