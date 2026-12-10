/**
 * 评测修 B focused：dream 显式枚举指令绕过「今天真正活跃」启发式。
 *
 * 对应记忆 e2e 评测发现 1：155 会话单次 dream 只处理 11 个近期活跃会话，
 * 141 个历史会话被启发式整体跳过——即使 note 明确要求 list_session 分页枚举全部。
 * 确定性契约：显式指令（枚举工具名+全量词 / 点名 session ids）→ 投递消息随附
 * 范围指令；无指令 → 渲染与启发式路径保持原样（日常行为不变）。
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DREAM_EXPLICIT_SCOPE_DIRECTIVE,
  dreamHasExplicitScope,
  renderGuardianMessage,
  sendToGuardian,
  type GuardianAgentRef,
  type GuardianSessionHost,
} from '../src/guardianSession.ts'
import { createMemoryGuardianTools } from '../src/memoryGuardianTool.ts'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

/** 评测第一轮的真实 dream note（155 会话、显式分页全量枚举）。 */
const ROUND1_NOTE = 'memory-e2e-eval：本实例有约 155 个全新 haystack 会话（含 2023 年日期的 LongMemEval 历史会话与 2026-12 的中文会话），全部从未处理过。请用 list_session 分页枚举全部会话（不要只看最近 50 条），按 memory 技能完成抽取合并与主动感知观察，覆盖所有会话。'
/** 评测第二轮补全 note（前缀点名 session-lme-*）。 */
const ROUND2_NOTE = 'memory-e2e-eval 第二轮补全 dream：约 110 个 2023 年日期的 LongMemEval 英文 haystack 会话尚未抽取。请用 list_session 分页枚举全部会话，对照记忆日志已处理记录，找出未处理的会话（尤其 session-lme-* 前缀的英文会话）并全部读取抽取。覆盖全部剩余会话后再收尾。'

class FakeHost implements GuardianSessionHost {
  readonly usersRoot: string
  readonly deliveries: Array<{ sessionId: string; text: string }> = []
  private readonly agents = new Map<string, GuardianAgentRef>()
  constructor(usersRoot: string) { this.usersRoot = usersRoot }
  getAgent(sessionId: string) { return this.agents.get(sessionId) }
  async createAgent(input: { sessionId: string }) {
    const agent: GuardianAgentRef = { id: input.sessionId, status: 'idle' }
    this.agents.set(input.sessionId, agent)
    return agent
  }
  async resumeAgent(input: { sessionId: string }) { return this.createAgent(input) }
  async deliverText(agent: GuardianAgentRef, text: string) {
    this.deliveries.push({ sessionId: agent.id, text })
    return { delivered: true, queued: false }
  }
  newSessionId() { return 'session-guardian-1' }
}

async function hostFixture() {
  const root = await mkdtemp(join(tmpdir(), 'kb-dream-scope-'))
  roots.push(root)
  return new FakeHost(join(root, 'users'))
}

describe('dreamHasExplicitScope 判定', () => {
  it('显式全量枚举指令（评测两轮真实 note）命中', () => {
    expect(dreamHasExplicitScope(ROUND1_NOTE)).toBe(true)
    expect(dreamHasExplicitScope(ROUND2_NOTE)).toBe(true)
    expect(dreamHasExplicitScope('用 list_session 分页枚举全部会话')).toBe(true)
    expect(dreamHasExplicitScope('please paginate through all sessions with list_sessions')).toBe(true)
  })

  it('点名 session ids 命中（一个即算）', () => {
    expect(dreamHasExplicitScope('补抽 session-lme-21436231 与 session-lme-118b2229')).toBe(true)
    expect(dreamHasExplicitScope('处理 session-934c76da-b402-4d69-bc1e-cc1013f24648')).toBe(true)
  })

  it('无指令/普通 note 不命中（默认启发式路径不变）', () => {
    expect(dreamHasExplicitScope(undefined)).toBe(false)
    expect(dreamHasExplicitScope('')).toBe(false)
    expect(dreamHasExplicitScope('   ')).toBe(false)
    expect(dreamHasExplicitScope('每日整理，重点关注今天的讨论')).toBe(false)
    expect(dreamHasExplicitScope('昨天聊了记忆评测的口径')).toBe(false)
    // 只有工具名没有全量词、或只有全量词没有枚举指令，都不算显式范围指令。
    expect(dreamHasExplicitScope('用 list_session 看看最近 20 条')).toBe(false)
    expect(dreamHasExplicitScope('把所有记忆整理一遍')).toBe(false)
  })
})

describe('renderGuardianMessage 范围指令', () => {
  it('dream + 显式 note → 随投递下发范围指令（绕过活跃启发式、全量覆盖）', () => {
    const text = renderGuardianMessage({ reason: 'dream', note: ROUND1_NOTE })
    expect(text).toContain(`note: ${ROUND1_NOTE}`)
    expect(text).toContain(DREAM_EXPLICIT_SCOPE_DIRECTIVE)
    expect(text).toContain('绕过')
    expect(text).toContain('翻完所有页')
    expect(text).toContain('不得跳过')
    expect(text).toContain('全覆盖')
  })

  it('dream 无显式 note → 渲染保持原样（启发式不变）', () => {
    expect(renderGuardianMessage({ reason: 'dream' })).toBe([
      '[记忆守护] reason=dream',
      '请按 memory 技能处理这条消息。',
    ].join('\n'))
    expect(renderGuardianMessage({ reason: 'dream', note: '每日整理' })).toBe([
      '[记忆守护] reason=dream',
      'note: 每日整理',
      '请按 memory 技能处理这条消息。',
    ].join('\n'))
  })

  it('非 dream reason 即使 note 含枚举字样也不下发范围指令', () => {
    for (const reason of ['idle', 'compaction', 'manual'] as const) {
      const text = renderGuardianMessage({ reason, note: ROUND1_NOTE })
      expect(text).not.toContain(DREAM_EXPLICIT_SCOPE_DIRECTIVE)
    }
  })
})

describe('155 会话规模 mock：显式指令全覆盖投递', () => {
  /** 评测场景的会话库存 mock：11 个近期中文会话 + 144 个 2023 历史会话 = 155。 */
  function mockInventory() {
    const recent = Array.from({ length: 11 }, (_, index) => ({ id: `session-zh-${String(index + 1).padStart(3, '0')}`, era: '2026-12' }))
    const historical = Array.from({ length: 144 }, (_, index) => ({ id: `session-lme-${String(index + 1).padStart(3, '0')}`, era: '2023' }))
    return [...recent, ...historical]
  }

  it('分页枚举 note 经真实投递链下发范围指令，历史会话不得被启发式跳过', async () => {
    const host = await hostFixture()
    const inventory = mockInventory()
    expect(inventory).toHaveLength(155)
    expect(inventory.filter(item => item.era === '2023')).toHaveLength(144)
    const note = `本实例有 ${String(inventory.length)} 个全新 haystack 会话（含 2023 年历史会话），全部从未处理过。请用 list_session 分页枚举全部会话（不要只看最近 50 条），覆盖所有会话。`
    const result = await sendToGuardian(host, 'u1', { reason: 'dream', note })
    expect(result.delivered).toBe(true)
    const delivered = host.deliveries.at(-1)!.text
    expect(delivered).toContain(DREAM_EXPLICIT_SCOPE_DIRECTIVE)
    expect(delivered).toContain('155')
    expect(delivered).toContain('历史日期/看似不活跃的会话不得跳过')
  })

  it('点名前缀 note（第二轮补全形态）同样下发范围指令', async () => {
    const host = await hostFixture()
    await sendToGuardian(host, 'u1', { reason: 'dream', note: ROUND2_NOTE })
    expect(host.deliveries.at(-1)!.text).toContain(DREAM_EXPLICIT_SCOPE_DIRECTIVE)
  })

  it('对照组：无指令 dream 投递不含范围指令（日常行为不变）', async () => {
    const host = await hostFixture()
    await sendToGuardian(host, 'u1', { reason: 'dream' })
    const delivered = host.deliveries.at(-1)!.text
    expect(delivered).not.toContain(DREAM_EXPLICIT_SCOPE_DIRECTIVE)
    expect(delivered).toBe(renderGuardianMessage({ reason: 'dream' }))
  })

  it('memory_guardian_send 工具面：批量点名 note（2000 字限内）投递带范围指令', async () => {
    const host = await hostFixture()
    const tools = createMemoryGuardianTools({
      resolveCaller: async () => ({ userId: 'u1' }),
      guardian: host,
    })
    const send = tools.find(definition => definition.name === 'memory_guardian_send') as unknown as {
      execute(args: Record<string, unknown>): Promise<Record<string, unknown>>
    }
    // 150 个点名 id（session-a1…session-a150）仍在 note 2000 字限内。
    const ids = Array.from({ length: 150 }, (_, index) => `session-a${String(index + 1)}`)
    const note = `补抽以下点名会话：${ids.join('、')}`
    expect(note.length).toBeLessThanOrEqual(2000)
    const result = await send.execute({ reason: 'dream', note })
    expect(result.ok).toBe(true)
    const delivered = host.deliveries.at(-1)!.text
    expect(delivered).toContain(DREAM_EXPLICIT_SCOPE_DIRECTIVE)
    expect(delivered).toContain('session-a150')
  })
})
