import { describe, expect, it } from 'vitest'
import {
  REORG_SIGNALS,
  collectStructuralReorgSignals,
  formatConflictReviewRow,
  formatForgetCandidateRow,
  formatReorgAuditRow,
  validateForgetCandidate,
  type ReorgSignalId,
} from '../src/memoryReorg.ts'

const scene = (overrides: Partial<{ id: string; title: string; cues: string; origin: string; archived: boolean; members: string[] }> = {}) => ({
  id: 'scene-a',
  title: '构建链治理',
  cues: '构建链 / build chain',
  origin: 'mixed',
  archived: false,
  members: ['fact/mem-1.md'],
  ...overrides,
})

describe('reorg signal catalog (no hard thresholds, no auto-forget)', () => {
  it('catalogues the five user signals plus E1–E14, with E7 conditional', () => {
    const ids = REORG_SIGNALS.map(spec => spec.id)
    expect(ids).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9', 'E10', 'E11', 'E12', 'E13', 'E14'])
    const e7 = REORG_SIGNALS.find(spec => spec.id === 'E7')!
    expect(e7.conditional).toBe(true)
    expect(e7.name).toContain('不启用')
  })

  it('no signal tier executes forgetting; a candidate only on recurrence', () => {
    for (const spec of REORG_SIGNALS) {
      expect(['reorg', 're-induct', 'observe', 'candidate-on-recurrence']).toContain(spec.tier)
    }
    // The only candidate-bearing signal is the persistent rejection (E3).
    expect(REORG_SIGNALS.filter(spec => spec.tier === 'candidate-on-recurrence').map(spec => spec.id)).toEqual(['E3'])
  })
})

describe('deterministic structural signal collection (existing fields only)', () => {
  it('collects E4 duplicate membership with evidence pointers', () => {
    const rows = collectStructuralReorgSignals({
      scenes: [scene({ id: 'scene-a', members: ['fact/mem-1.md'] }), scene({ id: 'scene-b', members: ['fact/mem-1.md', 'fact/mem-2.md'] })],
    })
    const e4 = rows.filter(row => row.signal === 'E4')
    expect(e4).toHaveLength(1)
    expect(e4[0]!.evidence.join('；')).toContain('fact/mem-1.md')
    expect(e4[0]!.evidence.join('；')).toContain('scene-a')
    expect(e4[0]!.action).toContain('归一主场景')
  })

  it('collects E6 drafts (title pattern / hint line / ai origin) and skips archived scenes', () => {
    const rows = collectStructuralReorgSignals({
      scenes: [
        scene({ id: 'draft-1', title: '场景：某主题 等 3 片段' }),
        scene({ id: 'draft-2', cues: '提示：本 cues 为派生草稿，守护须精修' }),
        scene({ id: 'draft-3', origin: 'ai' }),
        scene({ id: 'archived-draft', title: '场景：归档 等 2 片段', archived: true }),
        scene({ id: 'refined' }),
      ],
    })
    const e6 = rows.filter(row => row.signal === 'E6').map(row => row.evidence[0])
    expect(e6).toEqual(['场景 draft-1', '场景 draft-2', '场景 draft-3'])
  })

  it('collects E9 over-wide curated scenes beyond the derived guard', () => {
    const members = Array.from({ length: 13 }, (_, index) => `fact/mem-${String(index)}.md`)
    const rows = collectStructuralReorgSignals({ scenes: [scene({ members })] })
    const e9 = rows.filter(row => row.signal === 'E9')
    expect(e9).toHaveLength(1)
    expect(e9[0]!.evidence.join('；')).toContain('13')
    // Exactly at the guard: no signal (the guard shapes the derived view only).
    expect(collectStructuralReorgSignals({ scenes: [scene({ members: members.slice(0, 12) })] }).filter(row => row.signal === 'E9')).toEqual([])
  })

  it('collects E8/E10/E14 from the existing sync return', () => {
    const rows = collectStructuralReorgSignals({
      scenes: [scene()],
      sync: {
        archived: ['scene-empty'],
        inherited: ['scene-kept'],
        deferred: ['scene-claim'],
        unassignedPaths: ['lesson/m-1.md', 'lesson/m-2.md', 'lesson/m-3.md', 'lesson/m-4.md', 'lesson/m-5.md'],
      },
    })
    expect(rows.map(row => row.signal)).toEqual(['E8', 'E10', 'E14'])
    const e8 = rows.find(row => row.signal === 'E8')!
    expect(e8.evidence[0]).toContain('5')
    // Below the existing hint line: no E8 (structural hint, not a forget gate).
    const few = collectStructuralReorgSignals({ scenes: [scene()], sync: { unassignedPaths: ['lesson/m-1.md'] } })
    expect(few.filter(row => row.signal === 'E8')).toEqual([])
  })

  it('never collects E7 for the memory channel and never instructs forgetting', () => {
    const rows = collectStructuralReorgSignals({
      scenes: [scene({ id: 'draft', origin: 'ai' }), scene({ id: 'wide', members: Array.from({ length: 20 }, (_, i) => `fact/${String(i)}.md`) })],
      sync: { archived: ['x'], inherited: ['y'], deferred: ['z'], unassignedPaths: Array.from({ length: 9 }, (_, i) => `fact/u${String(i)}.md`) },
    })
    expect(rows.some(row => row.signal === 'E7')).toBe(false)
    for (const row of rows) {
      expect(row.action).not.toMatch(/forget|真删|执行遗忘/i)
      expect(row.evidence.length).toBeGreaterThan(0)
      expect(row.verdict).not.toBe('')
    }
  })

  it('is deterministic regardless of input order', () => {
    const input = {
      scenes: [scene({ id: 'scene-b', members: ['fact/m.md'] }), scene({ id: 'scene-a', members: ['fact/m.md'] })],
    }
    const first = collectStructuralReorgSignals(input)
    const second = collectStructuralReorgSignals({ scenes: [...input.scenes].reverse() })
    expect(first).toEqual(second)
  })
})

describe('audit row formats (day doc)', () => {
  it('renders a signal row: 编号 | 证据指针 | 初判 | 动作', () => {
    const row = formatReorgAuditRow({ signal: 'S1', evidence: ['session-x seq12', 'fact/mem-1.md'], verdict: '词面缺口', action: '补中英别名 cues' })
    expect(row).toBe('【整理信号】S1 | session-x seq12；fact/mem-1.md | 词面缺口 | 补中英别名 cues')
  })

  it('renders a conflict pending-review row', () => {
    const row = formatConflictReviewRow({ key: '发布口径', oldId: 'mem-old', newId: 'mem-new', evidence: 'session-x seq9' })
    expect(row).toContain('【冲突待复核】发布口径 | mem-old→mem-new')
    expect(row).toContain('dream 优先处理')
    expect(row).toContain('待复核')
  })
})

describe('forget-candidate registration: evidence pair required, never auto-executed', () => {
  const candidate = {
    entryId: 'mem-1',
    path: 'fact/mem-1.md',
    reason: '偏好过期',
    before: '【整理信号】S3 | session-a seq5 | 召回被否 | 重归纳',
    after: 'session-b seq8 整理后同主题再次被否',
  }

  it('accepts a complete before/after recurrence evidence pair', () => {
    expect(validateForgetCandidate(candidate)).toEqual({ ok: true })
  })

  it('refuses registration when either side of the evidence pair is missing', () => {
    expect(validateForgetCandidate({ ...candidate, before: '' })).toMatchObject({ ok: false })
    expect(validateForgetCandidate({ ...candidate, after: '  ' })).toMatchObject({ ok: false })
    expect(validateForgetCandidate({ ...candidate, before: '', after: '' }).ok).toBe(false)
    // The refusal says why: no recurrence evidence → keep observing.
    const result = validateForgetCandidate({ ...candidate, after: '' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('recurrence evidence pair')
  })

  it('refuses a candidate without an entry id or a reason', () => {
    expect(validateForgetCandidate({ ...candidate, entryId: '' })).toMatchObject({ ok: false })
    expect(validateForgetCandidate({ ...candidate, reason: '' })).toMatchObject({ ok: false })
  })

  it('renders the candidate as pending user approval, never as an execution', () => {
    const row = formatForgetCandidateRow(candidate)
    expect(row).toContain('【遗忘候选】mem-1（fact/mem-1.md）')
    expect(row).toContain('整理前证据: 【整理信号】S3')
    expect(row).toContain('整理后复发证据: session-b seq8')
    expect(row).toContain('待用户批准（pending-user-approval），不自动执行')
    expect(row).toContain('supersede > archived > forget')
    expect(row).not.toMatch(/已删除|已遗忘|executed/i)
  })

  it('the signal ids accepted by the audit row are the catalogued ones', () => {
    const ids: ReorgSignalId[] = ['S1', 'S2', 'S3', 'S4', 'S5', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E8', 'E9', 'E10', 'E11', 'E12', 'E13', 'E14']
    for (const id of ids) {
      expect(formatReorgAuditRow({ signal: id, evidence: ['e'], verdict: 'v', action: 'a' })).toContain(`【整理信号】${id} |`)
    }
  })
})
