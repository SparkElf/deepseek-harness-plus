import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { KIND_BUDGETS, parseDurations, validateDurations } from './check-build-duration.mjs'

// 治理 G①③：预算 canonical 不得被改、verdict 不得与秒数矛盾、OVER 必带归因（超即停报治理子代理）。
const script = resolve(import.meta.dirname, 'check-build-duration.mjs')
const fixtures = []
afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function row(overrides = {}) {
  const base = {
    recordedAt: '2026-12-15T00:00:00Z', batch: 'personal-next-batch', kind: 'personal-mirror',
    segment: 'mirror-build', seconds: 107, budget: KIND_BUDGETS['personal-mirror'], verdict: 'PASS', attribution: '',
  }
  return { ...base, ...overrides }
}

function tsv(rows) {
  return rows.map(r => [r.recordedAt, r.batch, r.kind, r.segment, r.seconds, r.budget, r.verdict, r.attribution].join('\t')).join('\n')
}

describe('parseDurations', () => {
  it('parses an 8-column row and skips comments/blanks', () => {
    const rows = parseDurations(`# header\n\n${tsv([row()])}\n`)
    expect(rows).toHaveLength(1)
    expect(rows[0].seconds).toBe(107)
    expect(rows[0].kind).toBe('personal-mirror')
  })

  it.each([
    ['wrong column count', 'a\tb\tc'],
    ['unknown kind', tsv([row({ kind: 'docker-image' })])],
    ['unknown segment', tsv([row({ segment: 'coffee-break' })])],
    ['bad verdict', tsv([row({ verdict: 'MAYBE' })])],
    ['non-integer seconds', tsv([row({ seconds: 1.5 })])],
    ['empty batch', tsv([row({ batch: '' })])],
  ])('rejects malformed ledger (%s)', (_name, text) => {
    expect(() => parseDurations(text)).toThrow()
  })
})

describe('validateDurations', () => {
  it('accepts an in-budget PASS row (the 107s build:official evidence)', () => {
    const { errors, red } = validateDurations(parseDurations(tsv([row()])))
    expect(errors).toEqual([])
    expect(red).toEqual([])
  })

  it('flags an OVER row without attribution as red', () => {
    const { errors, red } = validateDurations(parseDurations(tsv([row({ seconds: 7200, verdict: 'OVER' })])))
    expect(errors).toEqual([])
    expect(red).toHaveLength(1)
    expect(red[0].reason).toBe('OVER 缺归因')
  })

  it('accepts an OVER row once attributed', () => {
    const { errors, red } = validateDurations(parseDurations(tsv([row({ seconds: 7200, verdict: 'OVER', attribution: '缺陷循环：等生产消费暴露下一层' })])))
    expect(errors).toEqual([])
    expect(red).toEqual([])
  })

  it('rejects a lowered budget that would hide an overrun', () => {
    const { errors } = validateDurations(parseDurations(tsv([row({ seconds: 1900, budget: 3600, verdict: 'PASS' })])))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('canonical')
  })

  it('rejects a verdict that contradicts the seconds', () => {
    const { errors } = validateDurations(parseDurations(tsv([row({ seconds: 7200, verdict: 'PASS' })])))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('矛盾')
  })

  it('pins the team-image budget at 2700s (45min incl VM)', () => {
    expect(KIND_BUDGETS['team-image']).toBe(2700)
    const { errors, red } = validateDurations(parseDurations(tsv([row({ kind: 'team-image', segment: 'base-compile', seconds: 2800, budget: 2700, verdict: 'OVER', attribution: 'VM 三崩重试' })])))
    expect(errors).toEqual([])
    expect(red).toEqual([])
  })

  it('requires attribution for an other segment', () => {
    const { red } = validateDurations(parseDurations(tsv([row({ segment: 'other', seconds: 10 })])))
    expect(red).toHaveLength(1)
    expect(red[0].reason).toBe('other 段缺归因')
  })
})

describe('check-build-duration CLI', () => {
  function ledgerDir(text) {
    const root = mkdtempSync(join(tmpdir(), 'build-duration-'))
    fixtures.push(root)
    if (text !== undefined) writeFileSync(join(root, 'build-durations.tsv'), text)
    return root
  }

  function run(dir) {
    return spawnSync(process.execPath, [script, '--ledger-dir', dir], { encoding: 'utf8' })
  }

  it('exits 1 on an unattributed OVER row and names the red segment', () => {
    const result = run(ledgerDir(tsv([row({ seconds: 7200, verdict: 'OVER' })])))
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('[RED]')
    expect(result.stderr).toContain('红牌待归因')
  })

  it('exits 0 when every OVER row is attributed', () => {
    const result = run(ledgerDir(tsv([row({ seconds: 7200, verdict: 'OVER', attribution: 'publish 波' })])))
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('[OVER]')
  })

  it('exits 2 on a falsified budget', () => {
    const result = run(ledgerDir(tsv([row({ seconds: 1900, budget: 3600, verdict: 'PASS' })])))
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('canonical')
  })

  it('exits 2 on an empty ledger (vacuous check guard)', () => {
    const result = run(ledgerDir('# no rows\n'))
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('无行')
  })

  it('exits 2 when the ledger file is missing', () => {
    const result = run(ledgerDir(undefined))
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('不可读')
  })
})
