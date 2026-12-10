import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { memoryChannel, ruleDimensions } from '../src/memoryPolicy.ts'
import {
  DEFAULT_RULE_GOVERNANCE_THRESHOLDS,
  RuleGovernanceStore,
  attributeRuleFeedback,
  resolveGovernanceThresholds,
  type GovernanceRuleRef,
  type RuleGovernanceThresholds,
} from '../src/ruleGovernance.ts'

const NOW = '2026-11-12T10:00:00.000Z'
const NOW_MS = Date.parse(NOW)
const DAY_MS = 86_400_000
const daysAgo = (days: number): string => new Date(NOW_MS - days * DAY_MS).toISOString()

const thresholds: RuleGovernanceThresholds = { ...DEFAULT_RULE_GOVERNANCE_THRESHOLDS }

describe('authority → public dimensions mapping', () => {
  it('maps advisory to memory, canonical to a non-enforced rule, redline to an enforced rule', () => {
    expect(ruleDimensions('advisory')).toEqual({ kind: 'memory', enforced: false })
    expect(ruleDimensions('canonical')).toEqual({ kind: 'rule', enforced: false })
    expect(ruleDimensions('redline')).toEqual({ kind: 'rule', enforced: true })
  })

  it('routes memory to retrieval and must candidates to agents-md; nothing rides the system prompt', () => {
    expect(memoryChannel('memory', false, false)).toBe('retrieval')
    expect(memoryChannel('rule', false, false)).toBe('agents-md')
    // Governance promotion/enforcement is AGENTS.md curation evidence now;
    // the channel never becomes system-prompt.
    expect(memoryChannel('rule', false, true)).toBe('agents-md')
    expect(memoryChannel('rule', true, false)).toBe('agents-md')
    // Promotion never applies to reference memory.
    expect(memoryChannel('memory', false, true)).toBe('retrieval')
  })

  it('fills omitted thresholds with the product defaults', () => {
    expect(resolveGovernanceThresholds()).toEqual(DEFAULT_RULE_GOVERNANCE_THRESHOLDS)
    expect(resolveGovernanceThresholds({ missThreshold: 5 })).toEqual({
      ...DEFAULT_RULE_GOVERNANCE_THRESHOLDS,
      missThreshold: 5,
    })
  })
})

describe('rule governance store', () => {
  let usersRoot: string
  let store: RuleGovernanceStore

  beforeEach(async () => {
    usersRoot = await mkdtemp(join(tmpdir(), 'kb-rule-governance-'))
    store = new RuleGovernanceStore(usersRoot)
  })

  afterEach(async () => {
    await rm(usersRoot, { recursive: true, force: true })
  })

  it('records signals atomically under the user directory and reads them back', async () => {
    expect(await store.read('u1')).toBeUndefined()
    const state = await store.recordSignals('u1', [
      { ruleId: 'node-a', graphId: 'g1', kind: 'miss', sessionId: 's1', note: '规则未送达' },
      { ruleId: 'node-a', graphId: 'g1', kind: 'violation', sessionId: 's2', note: '又违反了' },
    ], thresholds, NOW)

    expect(state.rules).toHaveLength(1)
    const record = state.rules[0]!
    expect(record).toMatchObject({ ruleId: 'node-a', graphId: 'g1', missCount: 1, violationCount: 1, enforced: false, promoted: false })
    expect(record.missEvents).toHaveLength(1)
    expect(record.violationEvents).toHaveLength(1)

    // The file lives beside bindings/guardian state and is valid JSON.
    const filePath = join(usersRoot, 'u1', 'rule-governance.json')
    const parsed = JSON.parse(await readFile(filePath, 'utf8')) as { userId: string; rules: unknown[] }
    expect(parsed.userId).toBe('u1')
    expect(parsed.rules).toHaveLength(1)
    expect((await store.read('u1'))?.rules[0]?.missCount).toBe(1)
  })

  it('treats a corrupt state file as no state instead of throwing', async () => {
    const filePath = store.filePath('u1')
    await mkdir(dirname(filePath), { recursive: true })
    await writeFile(filePath, '{not json', 'utf8')
    expect(await store.read('u1')).toBeUndefined()
  })

  it('prunes signals outside the sliding window and decays the rest by half-life', async () => {
    await store.recordSignals('u1', [
      { ruleId: 'node-a', graphId: 'g1', kind: 'miss', at: daysAgo(40) }, // outside 30-day window
      { ruleId: 'node-a', graphId: 'g1', kind: 'miss', at: daysAgo(14) }, // one half-life: 0.5
      { ruleId: 'node-a', graphId: 'g1', kind: 'miss', at: daysAgo(0) },  // fresh: 1
    ], thresholds, NOW)
    const record = (await store.read('u1'))!.rules[0]!
    expect(record.missEvents).toHaveLength(2)
    expect(record.missCount).toBe(1.5)
  })

  it('enforces a rule above the violation threshold (pure counting) and resets the count', async () => {
    const signals = Array.from({ length: 4 }, () => ({
      ruleId: 'node-a', graphId: 'g1', kind: 'violation' as const,
    }))
    await store.recordSignals('u1', signals, thresholds, NOW)
    const decisions = await store.applyDecisions('u1', thresholds, NOW)

    expect(decisions.enforced).toEqual([{ ruleId: 'node-a', graphId: 'g1' }])
    expect(decisions.promoted).toEqual([])
    const record = (await store.read('u1'))!.rules[0]!
    expect(record.enforced).toBe(true)
    // Reset after the decision: the next window re-verifies it.
    expect(record.violationEvents).toHaveLength(0)
    expect(record.violationCount).toBe(0)
    expect(record.lastDecisionAt).toBe(NOW)

    // A second pass does not re-decide an already enforced rule.
    const again = await store.applyDecisions('u1', thresholds, NOW)
    expect(again.enforced).toEqual([])
  })

  it('promotes a rule above the miss threshold and resets the miss count', async () => {
    const signals = Array.from({ length: 4 }, () => ({
      ruleId: 'node-a', graphId: 'g1', kind: 'miss' as const,
    }))
    await store.recordSignals('u1', signals, thresholds, NOW)
    const decisions = await store.applyDecisions('u1', thresholds, NOW)

    expect(decisions.promoted).toEqual([{ ruleId: 'node-a', graphId: 'g1' }])
    const record = (await store.read('u1'))!.rules[0]!
    expect(record.promoted).toBe(true)
    expect(record.missEvents).toHaveLength(0)
    expect(record.missCount).toBe(0)
  })

  it('does not decide at exactly the threshold (strictly above required)', async () => {
    const signals = Array.from({ length: 3 }, () => ({
      ruleId: 'node-a', graphId: 'g1', kind: 'violation' as const,
    }))
    await store.recordSignals('u1', signals, thresholds, NOW)
    const decisions = await store.applyDecisions('u1', thresholds, NOW)
    expect(decisions.enforced).toEqual([])
    expect((await store.read('u1'))!.rules[0]!.enforced).toBe(false)
  })

  it('counts every attributed violation: legacy confidence fields never gate (pure counting)', async () => {
    // A legacy JSON record from the confidence-gated design still reads, and
    // every recorded event counts; the old pendingReview queue is dropped.
    const filePath = store.filePath('u1')
    await mkdir(dirname(filePath), { recursive: true })
    await writeFile(filePath, JSON.stringify({
      version: 1,
      userId: 'u1',
      updatedAt: NOW,
      rules: [{
        ruleId: 'node-a', graphId: 'g1', missCount: 0, violationCount: 0,
        missEvents: [],
        violationEvents: Array.from({ length: 4 }, () => ({ at: NOW, confidence: 0.5, note: '旧低置信观测' })),
        pendingReview: [{ ruleId: 'node-a', graphId: 'g1', at: NOW, confidence: 0.4 }],
        enforced: false, promoted: false, updatedAt: NOW,
      }],
    }), 'utf8')

    const record = (await store.read('u1'))!.rules[0]!
    expect((record as unknown as Record<string, unknown>).pendingReview).toBeUndefined()
    expect(record.violationEvents.every(event => (event as unknown as Record<string, unknown>).confidence === undefined)).toBe(true)
    expect(record.violationEvents).toHaveLength(4)
    const decisions = await store.applyDecisions('u1', thresholds, NOW)
    expect(decisions.enforced).toEqual([{ ruleId: 'node-a', graphId: 'g1' }])
  })

  it('keeps below-threshold counts undecided without a review queue', async () => {
    await store.recordSignals('u1', [
      { ruleId: 'node-a', graphId: 'g1', kind: 'violation' },
      { ruleId: 'node-a', graphId: 'g1', kind: 'violation' },
    ], thresholds, NOW)
    const decisions = await store.applyDecisions('u1', thresholds, NOW)
    expect(decisions.enforced).toEqual([])
    const record = (await store.read('u1'))!.rules[0]!
    expect(record.enforced).toBe(false)
    expect(record.violationCount).toBe(2)
    expect(record.violationEvents).toHaveLength(2)
  })

  it('counts every recorded violation toward the threshold', async () => {
    await store.recordSignals('u1', Array.from({ length: 4 }, () => ({
      ruleId: 'node-a', graphId: 'g1', kind: 'violation' as const,
    })), thresholds, NOW)
    const decisions = await store.applyDecisions('u1', thresholds, NOW)
    expect(decisions.enforced).toEqual([{ ruleId: 'node-a', graphId: 'g1' }])
  })
})

describe('feedback attribution', () => {
  const rules: GovernanceRuleRef[] = [
    { id: 'purchase-limit', graphId: 'g1', title: '采购制度', keywords: ['差旅标准'] },
    { id: 'approval-flow', graphId: 'g1', title: '审批流程', keywords: ['三级审批'] },
  ]

  it('attributes an explicit rule id in the text', () => {
    expect(attributeRuleFeedback('你违反了 purchase-limit，差旅又超标了', rules)).toEqual({
      ruleId: 'purchase-limit', graphId: 'g1', matchedBy: 'id',
    })
  })

  it('attributes a unique title/keyword match', () => {
    expect(attributeRuleFeedback('差旅标准不是说过 500 元吗，怎么又超了', rules)).toEqual({
      ruleId: 'purchase-limit', graphId: 'g1', matchedBy: 'keyword',
    })
  })

  it('returns undefined when the match is ambiguous (explicit re-attribution required)', () => {
    // Pure counting: a guessed attribution would count against a possibly
    // wrong rule, so ambiguity stays unattributed instead of queuing.
    expect(attributeRuleFeedback('采购制度和审批流程都没做到', rules)).toBeUndefined()
    expect(attributeRuleFeedback('purchase-limit 和 approval-flow 都违反了', rules)).toBeUndefined()
  })

  it('returns undefined when nothing matches', () => {
    expect(attributeRuleFeedback('今天天气不错', rules)).toBeUndefined()
    expect(attributeRuleFeedback('随便说点什么', [])).toBeUndefined()
  })
})
