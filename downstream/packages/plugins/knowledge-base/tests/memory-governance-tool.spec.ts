import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryGovernanceTools, type MemoryGovernanceToolHost } from '../src/memoryGovernanceTool.ts'
import { RuleGovernanceStore, type GovernanceRuleRef } from '../src/ruleGovernance.ts'

const roots: string[] = []
async function tempRoot(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'kb-governance-tool-'))
  roots.push(directory)
  return directory
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

const RULES: GovernanceRuleRef[] = [
  { id: 'node-a', graphId: 'g1', title: '采购制度', keywords: ['差旅标准'] },
]

function hostFor(root: string, options: { guardian?: boolean; enabled?: boolean } = {}): MemoryGovernanceToolHost {
  return {
    resolveCaller: async () => ({ userId: 'u1' }),
    isGuardianSession: async sessionId => (options.guardian ?? true) && sessionId === 'guardian-1',
    isEnabled: async () => options.enabled ?? true,
    usersRoot: join(root, 'users'),
    loadRules: async () => RULES,
  }
}

function tool(host: MemoryGovernanceToolHost) {
  const found = createMemoryGovernanceTools(host).find(definition => definition.name === 'memory_rule_governance')
  if (found === undefined) throw new Error('missing tool memory_rule_governance')
  return found as unknown as { execute(args: Record<string, unknown>, exec: { agent?: { id?: string } }): Promise<Record<string, unknown>> }
}

const feedback = { sessionId: 's1', kind: 'negative-feedback', text: '差旅标准又超了', ruleId: 'node-a' }

describe('memory_rule_governance tool', () => {
  it('records observations for the guardian session and applies decisions', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    const result = await tool(host).execute({
      observations: [feedback, feedback, feedback, feedback],
    }, { agent: { id: 'guardian-1' } })

    expect(result).toMatchObject({ ok: true, userId: 'u1', violations: 4, misses: 0 })
    expect(result.enforced).toEqual([{ ruleId: 'node-a', graphId: 'g1' }])
    const state = await new RuleGovernanceStore(join(root, 'users')).read('u1')
    expect(state!.rules[0]).toMatchObject({ ruleId: 'node-a', enforced: true, violationCount: 0 })
  })

  it('refuses a normal session and a paused memory', async () => {
    const root = await tempRoot()
    await expect(tool(hostFor(root)).execute({ observations: [feedback] }, { agent: { id: 'ordinary' } }))
      .rejects.toThrow(/guardian/i)
    await expect(tool(hostFor(root, { enabled: false })).execute({ observations: [feedback] }, { agent: { id: 'guardian-1' } }))
      .rejects.toThrow(/paused/i)
  })

  it('validates observation shape at the model-input boundary', async () => {
    const root = await tempRoot()
    const execute = tool(hostFor(root)).execute
    await expect(execute({ observations: [{ ...feedback, kind: 'complaint' }] }, { agent: { id: 'guardian-1' } }))
      .rejects.toThrow(/kind/)
    await expect(execute({ observations: [{ ...feedback, text: '' }] }, { agent: { id: 'guardian-1' } }))
      .rejects.toThrow(/text/)
    await expect(execute({ observations: 'not-an-array' }, { agent: { id: 'guardian-1' } }))
      .rejects.toThrow(/array/)
  })

  it('ignores a legacy confidence field: decisions are pure counting', async () => {
    const root = await tempRoot()
    const result = await tool(hostFor(root)).execute({
      observations: Array.from({ length: 4 }, () => ({ ...feedback, confidence: 0.1 })),
    }, { agent: { id: 'guardian-1' } })
    expect(result).toMatchObject({ ok: true, violations: 4, misses: 0 })
    expect(result.enforced).toEqual([{ ruleId: 'node-a', graphId: 'g1' }])
  })

  it('applies decisions without new observations', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    const result = await tool(host).execute({}, { agent: { id: 'guardian-1' } })
    expect(result).toMatchObject({ ok: true, violations: 0, misses: 0, enforced: [], promoted: [] })
  })

  it('returns preference corrections for the memory path without counting them', async () => {
    const root = await tempRoot()
    const result = await tool(hostFor(root)).execute({
      observations: [{ sessionId: 's1', kind: 'preference-correction', text: '以后汇报先讲结论' }],
    }, { agent: { id: 'guardian-1' } })
    expect(result).toMatchObject({ preferenceCorrections: 1, violations: 0, misses: 0 })
    expect(await new RuleGovernanceStore(join(root, 'users')).read('u1')).toBeUndefined()
  })
})
