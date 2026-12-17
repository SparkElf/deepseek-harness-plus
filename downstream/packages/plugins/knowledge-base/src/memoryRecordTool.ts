/**
 * Guardian write tools for the five memory types, SOP promotion, AGENTS.md
 * curation and the derived scene layer, plus owner-scoped scene reads.
 *
 * The guardian session is the single writer of personal memory. Ordinary
 * sessions may read memory through `memory_context` and notify the guardian
 * through `memory_guardian_send`, but they must not call these tools; the
 * execute bodies check the live session against the guardian state before
 * touching a file. The read-only scene actions (`memory_scenes` list/get) are
 * the exception: they read only the caller's own memory tree — the round-2
 * close-reading path of two-stage recall — and need no guardian session.
 *
 * The tools stay close to the product vocabulary: the model supplies a type and
 * the type's fields, and the store applies merging, privacy and validation.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-record-tool
 */

import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { asKnowledgeToolError, KnowledgeToolError } from './knowledgeTools.ts'
import {
  MemoryStore,
  MEMORY_SOP_DIR,
  entryIsActive,
  isPerceptionPath,
  type MemoryIndex,
} from './memoryStore.ts'
import type { MemoryGraphWriter, SceneThreadFields } from './memoryGraphWriter.ts'
import type { AnyMemoryEntry, MemoryEntryInput, MemoryEntryStatus, MemoryOrigin, Privacy, Sop, SopStatus } from './memoryTypes.ts'
import { memoryEntryFallbackTitle, memoryEntryTitle, renderMemoryEntryBody } from './memoryDisplay.ts'
import { promoteSopToSkill, deleteSopAfterPromotion } from './memorySkillPromotion.ts'
import { migrateGovernanceToSqlite } from './ruleGovernance.ts'
import { SCENE_CONTENT_CLIP, clusterMemoryScenes, sceneSpecFromCluster } from './memoryScenes.ts'
import { collectStructuralReorgSignals } from './memoryReorg.ts'
import { curateAgentsMdFile, readAgentsMdAutoSection, AgentsMdError } from './memoryAgentsMd.ts'
import { join } from 'node:path'
import { agentIdFromExecContext } from './memoryAgentScope.ts'

/** The Host seam for the guardian write tools. */
export interface MemoryRecordToolHost {
  /**
   * Authenticated caller plus the live session that is calling the tool. The
   * calling session's `agentId` is threaded explicitly from
   * `exec.agent.session.header.agentId`; never derived from a preset.
   */
  resolveCaller(agentId?: string): Promise<{ userId: string; agentId?: string; sessionId?: string }>
  /** Whether this session is the user's guardian session (state-file lookup). */
  isGuardianSession(sessionId: string | undefined): Promise<boolean>
  /** The store for one user's personal memory, scoped to the agent namespace when given. */
  storeFor(userId: string, agentId?: string): Promise<MemoryStore>
  /** The graph writer for the same user's personal-memory graph, agent-scoped when given. */
  graphWriterFor(userId: string, agentId?: string): MemoryGraphWriter
  /**
   * Whether the calling agent may write into `targetAgentId`'s namespace.
   * Default own-only: another agent requires a `shared` grant in the caller's
   * `memory-access.json`; implementations without this seam refuse cross-agent writes.
   */
  canWriteAgentMemory?(caller: { userId: string; agentId?: string }, targetAgentId: string): Promise<boolean> | boolean
  /** Root that holds one directory per DSH skill. */
  skillsRootFor(userId: string): Promise<string>
  /** Whether personal memory is enabled; paused refuses writes. */
  isEnabled?(userId: string): Promise<boolean> | boolean
  /**
   * 主动能力开关：优先读该智能体的 memoryPolicy.proactive，缺省回退全局
   * settings key `proactive.enabled`。off 时主动感知观察停止写入（普通记忆/
   * 守护 dream 不受影响）；缺省按 true。
   */
  isProactiveEnabled?(userId: string, agentId?: string): Promise<boolean> | boolean
  /**
   * 写入成功后的增量索引触发（与知识文件写路径 indexAfterWrite 同链）。
   * meta 权威行已由 store seam 落库，但 FTS chunk 只在 syncIndex 扫描时生成；
   * 写后不触发，召回只能等下一次搜索的非强制 sync，而 3s 新鲜窗可能跳过它
   * （F2：感知种子已落盘，memory_search 却 personal:0）。best-effort：索引
   * 失败不影响写入结果，Host 侧负责告警日志。
   */
  indexAfterWrite?: () => Promise<void>
  /** 治理权威索引库路径；memory_migrate 顺带把治理计数从 JSON 迁到 SQLite。 */
  governanceIndexPath?: string
  /** `<usersRoot>`，治理 JSON 兼容回退根（memory_migrate 读取旧计数）。 */
  usersRoot?: string
  /**
   * 该用户 AGENTS.md 的绝对路径（个人部署 `$DSH_HOME/AGENTS.md`）。
   * 缺省（如团队部署）时 memory_agents_md 拒绝写入。
   */
  agentsMdPathFor?(userId: string): Promise<string>
}

const jsonOutput = {
  schema: { type: 'object', additionalProperties: true } as const,
  render: (_args: unknown, value: unknown) => [{
    type: 'text' as const,
    text: JSON.stringify(value, null, 2),
  }],
}

/** Tool results are JSON objects; the optional-field union is widened here. */
const asJson = <T>(value: T): Record<string, never> => value as unknown as Record<string, never>

/** 工具 execute 收到的 exec 上下文（结构化窄化）：agent.id 即会话 id，session 承载事件 seq。 */
interface RecordExecContext {
  agent?: { id?: string; session?: { id?: string; seq?: number } }
}

/**
 * 从 exec 上下文自动注入溯源，不再让 AI 复述 sourceSession/sourceSeqs。
 *
 * sourceSession = 写入发生的会话（exec.agent.session.id，回退 agent.id）；
 * sourceSeqs = 该会话当前已提交事件位置（session.seq-1，即触发本次写入的 tool/call）。
 * 测试 harness 只提供 agent.id 时，sourceSeqs 缺省。
 */
function provenanceFromExec(exec: RecordExecContext): { sourceSession?: string; sourceSeqs?: number[] } {
  const session = exec.agent?.session
  const sourceSession = session?.id ?? exec.agent?.id
  const seq = session?.seq
  const sourceSeqs = typeof seq === 'number' && Number.isSafeInteger(seq) && seq > 0 ? [seq - 1] : undefined
  return {
    ...(sourceSession === undefined ? {} : { sourceSession }),
    ...(sourceSeqs === undefined ? {} : { sourceSeqs }),
  }
}

/** 系统注入/派生的元信息：origin 默认 auto、sourceTime=写入时刻、displayTitle 由内容派生、溯源来自 exec。 */
function systemMetadata(input: MemoryEntryInput, exec: RecordExecContext): Pick<MemoryEntryInput, 'origin' | 'sourceTime' | 'displayTitle' | 'sourceSession' | 'sourceSeqs'> {
  return {
    origin: 'auto' as MemoryOrigin,
    sourceTime: new Date().toISOString(),
    displayTitle: memoryEntryFallbackTitle(input as unknown as AnyMemoryEntry),
    ...provenanceFromExec(exec),
  }
}

/** One human-readable SOP body from its structured fields. */
function sopBody(sop: Sop): string {
  // The structured fields are the canonical skill body. `body` is an optional
  // appendix, never a replacement: a short human note used to erase the
  // trigger/steps/tools/success criteria from the promoted skill.
  const lines = [
    `# ${sop.title}`,
    '',
    `触发条件：${sop.trigger}`,
    '',
    '步骤：',
    ...sop.steps.map((step, index) => `${String(index + 1)}. ${step}`),
  ]
  if ((sop.tools ?? []).length > 0) lines.push('', '工具：', ...(sop.tools ?? []).map(tool => `- ${tool}`))
  if ((sop.successCriteria ?? []).length > 0) {
    lines.push('', '成功标准：', ...(sop.successCriteria ?? []).map(item => `- ${item}`))
  }
  if (typeof sop.body === 'string' && sop.body.trim() !== '') {
    lines.push('', '补充说明：', sop.body.trim())
  }
  return lines.join('\n')
}

/** Require the live session to be the caller's guardian session. */
async function requireGuardian(
  host: MemoryRecordToolHost,
  exec: RecordExecContext,
): Promise<{ userId: string; agentId?: string; sessionId?: string }> {
  const agentId = agentIdFromExecContext(exec)
  const caller = await host.resolveCaller(agentId)
  if (host.isEnabled !== undefined && !await host.isEnabled(caller.userId)) {
    throw new KnowledgeToolError('forbidden', 'memory is paused; enable it in Knowledge Base → Memory before writing')
  }
  const sessionId = exec.agent?.id
  if (!await host.isGuardianSession(sessionId)) {
    throw new KnowledgeToolError(
      'forbidden',
      'memory writes are reserved for the memory guardian session; use memory_guardian_send from a normal session',
    )
  }
  return {
    ...caller,
    ...(caller.agentId === undefined && agentId !== undefined ? { agentId } : {}),
    ...(sessionId === undefined ? {} : { sessionId }),
  }
}

/** Han characters (CJK unified ideographs, incl. extension A and compatibility). */
const HAN_SCRIPT = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u
/** Latin letters — the English side of the zh↔en alias pair. */
const LATIN_SCRIPT = /[A-Za-z]/u

/**
 * fact/preference 单语正文强制另一语别名（lesson aliases 现成机制的扩展）。
 *
 * 纯 trigram/BM25 词面匹配无法跨语言：中文正文的条目英文问法 0 命中（记忆
 * e2e 评测发现 2）。正文（statement/value + 自由 body）只含一种文字时，
 * aliases 必须覆盖另一语，否则拒绝写入并指引守护抽取链补别名。双语正文或
 * 无文字内容（纯数字/符号）不强制；aliases 只进检索投影，不进正文展示。
 */
function crossLanguageAliases(
  type: 'fact' | 'preference',
  content: string,
  raw: unknown,
): string[] | undefined {
  const aliases = Array.isArray(raw) ? raw as string[] : undefined
  if (aliases !== undefined && aliases.some(item => typeof item !== 'string' || item.trim() === '')) {
    throw new KnowledgeToolError('invalid', '"aliases" must be an array of non-empty strings')
  }
  const han = HAN_SCRIPT.test(content)
  const latin = LATIN_SCRIPT.test(content)
  // Bilingual (or script-less) content already recalls in both languages.
  if (han === latin) return aliases !== undefined && aliases.length > 0 ? aliases : undefined
  const covered = (aliases ?? []).some(item => (han ? LATIN_SCRIPT : HAN_SCRIPT).test(item))
  if (!covered) {
    throw new KnowledgeToolError(
      'invalid',
      `${type} content is ${han ? 'Chinese-only' : 'English-only'}; supply "aliases" with ${han ? 'English' : 'Chinese'} synonym trigger words `
        + `(bilingual zh+en, e.g. ${han ? '["汇报风格", "reporting style"]' : '["reporting style", "汇报风格"]'}). `
        + 'Pure word-face BM25 recall cannot cross languages without the other-language alias.',
    )
  }
  return aliases
}

/** Build one store input from the flat tool arguments. */
function inputFromArgs(args: Record<string, unknown>): MemoryEntryInput {
  const type = String(args.type ?? '')
  const common = {
    ...(typeof args.privacy === 'string' ? { privacy: args.privacy as Privacy } : {}),
    ...(typeof args.app === 'string' ? { app: args.app } : {}),
    ...(typeof args.scenario === 'string' ? { scenario: args.scenario } : {}),
    ...(typeof args.taskType === 'string' ? { taskType: args.taskType } : {}),
    ...(Array.isArray(args.entities) ? { entities: args.entities as string[] } : {}),
    ...(typeof args.sourceLabel === 'string' ? { sourceLabel: args.sourceLabel } : {}),
    ...(Array.isArray(args.tags) ? { tags: args.tags as string[] } : {}),
    ...(Array.isArray(args.evidence) ? { evidence: args.evidence as string[] } : {}),
    ...(typeof args.credentialRef === 'string' ? { credentialRef: args.credentialRef } : {}),
    ...(typeof args.supersedes === 'string' ? { supersedes: args.supersedes } : {}),
    ...(typeof args.body === 'string' ? { body: args.body } : {}),
  }
  // Row lifecycle (active/superseded/archived) for the non-SOP types; a SOP's
  // `status` argument is its own lifecycle and is handled in the sop branch.
  const rowStatus = typeof args.status === 'string' ? { status: args.status as MemoryEntryStatus } : {}
  if (type === 'preference') {
    const value = String(args.value ?? '')
    const aliases = crossLanguageAliases('preference', `${value}\n${typeof args.body === 'string' ? args.body : ''}`, args.aliases)
    return {
      ...common,
      ...rowStatus,
      type,
      topic: String(args.topic ?? ''),
      value,
      ...(aliases === undefined ? {} : { aliases }),
    }
  }
  if (type === 'lesson' || type === 'pitfall') {
    // `pitfall` is the legacy value of `lesson`; writes normalize to lesson.
    const aliases = Array.isArray(args.aliases) ? args.aliases as string[] : []
    if (aliases.length === 0 || aliases.some(item => typeof item !== 'string' || item.trim() === '')) {
      throw new KnowledgeToolError(
        'invalid',
        'lesson requires a non-empty "aliases" array of bilingual (zh+en) synonym trigger words, e.g. ["踩坑", "pitfall", "教训"]',
      )
    }
    return {
      ...common,
      ...rowStatus,
      type: 'lesson',
      errorSignature: String(args.errorSignature ?? ''),
      context: String(args.context ?? ''),
      solution: String(args.solution ?? ''),
      ...(Array.isArray(args.appliesTo) ? { appliesTo: args.appliesTo as string[] } : {}),
      aliases,
    }
  }
  if (type === 'episodic') {
    return {
      ...common,
      ...rowStatus,
      type,
      summary: String(args.summary ?? ''),
      ...(typeof args.request === 'string' ? { request: args.request } : {}),
      ...(typeof args.outcome === 'string' ? { outcome: args.outcome } : {}),
      ...(Array.isArray(args.sopUsed) ? { sopUsed: args.sopUsed as string[] } : {}),
    }
  }
  if (type === 'fact') {
    const statement = String(args.statement ?? '')
    const aliases = crossLanguageAliases('fact', `${statement}\n${typeof args.body === 'string' ? args.body : ''}`, args.aliases)
    return {
      ...common,
      ...rowStatus,
      type,
      factKind: String(args.factKind ?? 'clarification') as never,
      key: String(args.key ?? ''),
      statement,
      ...(typeof args.scope === 'string' ? { scope: args.scope } : {}),
      ...(aliases === undefined ? {} : { aliases }),
    }
  }
  if (type === 'sop') {
    return {
      ...common,
      type,
      ...(typeof args.slug === 'string' ? { slug: args.slug } : {}),
      title: String(args.title ?? ''),
      ...(typeof args.status === 'string' ? { status: args.status as SopStatus } : {}),
      trigger: String(args.trigger ?? ''),
      steps: Array.isArray(args.steps) ? args.steps as string[] : [],
      ...(Array.isArray(args.tools) ? { tools: args.tools as string[] } : {}),
      ...(Array.isArray(args.successCriteria) ? { successCriteria: args.successCriteria as string[] } : {}),
    }
  }
  throw new KnowledgeToolError('invalid', 'type must be preference, lesson, episodic, fact or sop')
}

/**
 * 从 memory_scenes 入参提取主线/承诺 frontmatter 扩字段（设计 §5.2）。
 * 只收存在字段；枚举/时间合法性由 writer 单点校验（真实边界唯一 owner）。
 */
function threadFieldsFromArgs(args: Record<string, unknown>): SceneThreadFields {
  return {
    ...(typeof args.type === 'string' ? { type: args.type as SceneThreadFields['type'] } : {}),
    ...(typeof args.stage === 'string' ? { stage: args.stage as SceneThreadFields['stage'] } : {}),
    ...(args.due_at === null ? { due_at: null } : typeof args.due_at === 'string' ? { due_at: args.due_at } : {}),
    ...(typeof args.allow_proactive_work === 'boolean' ? { allow_proactive_work: args.allow_proactive_work } : {}),
    ...(Array.isArray(args.mention_sessions) ? { mention_sessions: args.mention_sessions.map(value => String(value)) } : {}),
    ...(Array.isArray(args.open_questions) ? { open_questions: args.open_questions.map(value => String(value)) } : {}),
    ...(typeof args.last_active_at === 'string' ? { last_active_at: args.last_active_at } : {}),
  }
}

/** Build the two guardian write tools. */
export function createMemoryRecordTools(host: MemoryRecordToolHost): ToolDefinition[] {
  // 写后索引触发（F2）：meta upsert 已由 store seam 完成，这里补 FTS chunk 生成
  // + meta doc_id/chunk_id 回填的触发链。best-effort——索引失败不得吞掉已成功
  // 的写入；下一次搜索的 sync 遍仍会兜底补上。
  const reindexAfterWrite = async (): Promise<void> => {
    try {
      await host.indexAfterWrite?.()
    } catch {
      // The write is already durable; a later search sync pass catches up.
    }
  }
  return [
    defineTool({
      name: 'memory_record',
      description: 'Write one personal-memory entry. Reserved for the memory guardian session. '
        + 'The entry is written into the calling session\'s agent memory namespace by default; pass targetAgentId to write into another agent\'s namespace, which requires a shared memoryAccess grant. '
        + 'type is preference, lesson, episodic, fact or sop (legacy "pitfall" maps to lesson). Supply the type\'s content fields and optional tags; '
        + 'a lesson MUST carry aliases: bilingual zh+en synonym trigger words that raise BM25 recall. '
        + 'a fact/preference whose statement/value+body is monolingual MUST carry aliases covering the other language (zh↔en): '
        + 'Chinese-only content needs English trigger words and English-only content needs Chinese ones, otherwise pure BM25 recall misses cross-language queries; '
        + 'aliases are index-only and never change the displayed body. '
        + 'the system auto-injects id/createdAt/sourceTime/origin/privacy-default and derives displayTitle, and stamps '
        + 'sourceSession/sourceSeqs from the calling session — do not restate them. The store merges by topic/error '
        + 'signature/fact key, enforces privacy (secret requires credentialRef, never a plaintext secret), writes one '
        + 'file per entry, and updates the personal memory graph. A superseded entry keeps its file with '
        + 'status=superseded + supersededBy; recall reads active entries only. '
        + 'A fact conflict (a different statement replaced the same fact key without an explicit supersede) returns '
        + 'conflict:true plus a conflictReview hint: register a 【冲突待复核】 day-doc audit row (key | old→new | evidence | verdict); '
        + 'the next dream processes pending-review rows first. Reorg/forget pipeline: see the memory skill references/reorg.md — '
        + 'signals trigger reorg first; a forget candidate needs the before/after recurrence evidence pair and user approval, never auto-executes. '
        + 'dim=1–9 writes the entry as a proactive-perception observation under 主动感知/0N-*/ (fact/episodic/lesson/preference; '
        + 'tags auto-union [perception, dim-N]; append-only, semantic dedupe is the guardian\'s job); requires proactive.enabled=true.',
      parameters: {
        type: { type: 'string', required: true, description: 'preference | lesson | episodic | fact | sop' },
        action: { type: 'string', description: 'For sop: create (default), update or delete.' },
        dim: { type: 'number', description: 'Perception dimension 1–9: place this entry under 主动感知/0N-*/ as an observation (not sop). Tags [perception, dim-N] are added automatically; add insight|cross_thread|friction|blindspot|conflict yourself.' },
        topic: { type: 'string', description: 'Preference topic (merge key).' },
        value: { type: 'string', description: 'Preference value.' },
        errorSignature: { type: 'string', description: 'Lesson dedupe key.' },
        context: { type: 'string', description: 'Lesson context.' },
        solution: { type: 'string', description: 'Lesson solution.' },
        appliesTo: { type: 'array', items: { type: 'string' }, description: 'Lesson applicability.' },
        aliases: { type: 'array', items: { type: 'string' }, description: 'Bilingual (zh+en) aliases / synonym trigger words; required for lesson, and for fact/preference when statement/value+body is monolingual (must cover the other language). Index-only; never rendered into the entry body.' },
        summary: { type: 'string', description: 'Episodic summary.' },
        request: { type: 'string', description: 'Episodic request.' },
        outcome: { type: 'string', description: 'Episodic outcome.' },
        sopUsed: { type: 'array', items: { type: 'string' }, description: 'Episodic SOP ids used.' },
        factKind: { type: 'string', description: 'requirement | decision | clarification' },
        key: { type: 'string', description: 'Fact merge key.' },
        statement: { type: 'string', description: 'Fact statement.' },
        scope: { type: 'string', description: 'Fact scope (personal/project/app).' },
        slug: { type: 'string', description: 'SOP slug (kebab-case; required for update/delete).' },
        title: { type: 'string', description: 'SOP title.' },
        trigger: { type: 'string', description: 'SOP trigger condition.' },
        steps: { type: 'array', items: { type: 'string' }, description: 'SOP steps.' },
        tools: { type: 'array', items: { type: 'string' }, description: 'SOP tools/parameters.' },
        successCriteria: { type: 'array', items: { type: 'string' }, description: 'SOP success criteria.' },
        status: { type: 'string', description: 'SOP: draft | testing | promoted | dropped. Other types: row lifecycle active (default) | superseded | archived; recall reads active only.' },
        privacy: { type: 'string', description: 'normal | private | sensitive | secret (secret requires credentialRef)' },
        app: { type: 'string', description: 'Application id (free string).' },
        scenario: { type: 'string', description: 'Scenario text.' },
        taskType: { type: 'string', description: 'Task type.' },
        entities: { type: 'array', items: { type: 'string' }, description: 'Entities/links.' },
        sourceLabel: { type: 'string', description: 'Human-readable source snapshot, e.g. a session title or scenario.' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags.' },
        evidence: { type: 'array', items: { type: 'string' }, description: 'Evidence pointers/quotes.' },
        credentialRef: { type: 'string', description: 'Credential reference for privacy=secret.' },
        supersedes: { type: 'string', description: 'Entry id this replaces.' },
        body: { type: 'string', description: 'Optional free body.' },
        targetAgentId: { type: 'string', description: 'Optional target agent id whose memory namespace to write into (defaults to the calling session\'s agent). Writing into another agent\'s namespace requires a "shared" grant in the calling agent\'s memory-access.json.' },
      },
      output: jsonOutput,
      execute: async (args: Record<string, unknown>, exec: RecordExecContext) => {
        try {
          const caller = await requireGuardian(host, exec)
          const requestedTarget = typeof args.targetAgentId === 'string' ? args.targetAgentId.trim() : ''
          let targetAgentId = caller.agentId
          if (requestedTarget !== '' && requestedTarget !== caller.agentId) {
            const allowed = host.canWriteAgentMemory === undefined
              ? false
              : await host.canWriteAgentMemory(
                  { userId: caller.userId, ...(caller.agentId === undefined ? {} : { agentId: caller.agentId }) },
                  requestedTarget,
                )
            if (!allowed) {
              throw new KnowledgeToolError(
                'forbidden',
                `agent ${JSON.stringify(caller.agentId ?? '')} may not write into agent ${JSON.stringify(requestedTarget)}'s memory namespace (requires a shared grant in memory-access.json)`,
              )
            }
            targetAgentId = requestedTarget
          }
          const store = await host.storeFor(caller.userId, targetAgentId)
          const writer = await host.graphWriterFor(caller.userId, targetAgentId)
          const type = String(args.type ?? '')
          // 主动感知观察落盘（dim 1–9）：总开关 off 时停写；普通记忆写入不经此分支。
          if (args.dim !== undefined) {
            const dim = args.dim
            if (typeof dim !== 'number' || !Number.isInteger(dim) || dim < 1 || dim > 9) {
              throw new KnowledgeToolError('invalid', 'dim must be an integer 1–9 (perception dimensions)')
            }
            if (host.isProactiveEnabled !== undefined && !await host.isProactiveEnabled(caller.userId, caller.agentId)) {
              throw new KnowledgeToolError('forbidden', 'proactive capability is disabled for this agent; perception observations are not written. Ordinary memory writes are unaffected.')
            }
            const base = inputFromArgs(args)
            const input = { ...base, ...systemMetadata(base, exec) } as MemoryEntryInput
            const written = await store.writePerceptionEntry(input, dim)
            await writer.registerPath(written.path)
            await reindexAfterWrite()
            return asJson({ ok: true, ...written })
          }
          if (type === 'sop' && args.action === 'delete') {
            const slug = String(args.slug ?? '')
            const deleted = await store.deleteSop(slug)
            if (deleted) await writer.syncAll()
            await reindexAfterWrite()
            return asJson({ ok: true, type, action: 'delete', slug, deleted })
          }
          if (type === 'sop' && args.action === 'update') {
            const slug = String(args.slug ?? '')
            const patch = {
              ...(typeof args.title === 'string' ? { title: args.title } : {}),
              ...(typeof args.trigger === 'string' ? { trigger: args.trigger } : {}),
              ...(Array.isArray(args.steps) ? { steps: args.steps as string[] } : {}),
              ...(Array.isArray(args.tools) ? { tools: args.tools as string[] } : {}),
              ...(Array.isArray(args.successCriteria) ? { successCriteria: args.successCriteria as string[] } : {}),
              ...(typeof args.status === 'string' ? { status: args.status as SopStatus } : {}),
              ...(typeof args.privacy === 'string' ? { privacy: args.privacy as Privacy } : {}),
              ...(typeof args.app === 'string' ? { app: args.app } : {}),
              ...(typeof args.scenario === 'string' ? { scenario: args.scenario } : {}),
              ...(typeof args.sourceLabel === 'string' ? { sourceLabel: args.sourceLabel } : {}),
              ...provenanceFromExec(exec),
            }
            const updated = await store.updateSop(slug, patch)
            await writer.registerPath(updated.path)
            await reindexAfterWrite()
            return asJson({ ok: true, type, action: 'update', id: updated.sop.id, slug, version: updated.sop.version, path: updated.path })
          }
          const base = inputFromArgs(args)
          const input = { ...base, ...systemMetadata(base, exec) } as MemoryEntryInput
          if (input.type === 'preference') {
            const written = await store.upsertPreference(input)
            await writer.registerPath(written.path)
            await reindexAfterWrite()
            return asJson({ ok: true, ...written })
          }
          if (input.type === 'lesson') {
            const written = await store.upsertLesson(input)
            await writer.registerPath(written.path)
            await reindexAfterWrite()
            return asJson({ ok: true, ...written })
          }
          if (input.type === 'episodic') {
            const written = await store.appendLog(input)
            await writer.registerPath(written.path)
            await reindexAfterWrite()
            return asJson({ ok: true, ...written })
          }
          if (input.type === 'fact') {
            const written = await store.upsertFact(input)
            await writer.registerPath(written.path)
            await reindexAfterWrite()
            return asJson({
              ok: true,
              ...written,
              ...(written.conflict
                ? { conflictReview: 'conflict: a different statement replaced the same fact key without an explicit supersede. Register a 【冲突待复核】 audit row in the day doc (key | old→new | evidence | initial verdict) and tell the owner; the next dream processes pending-review rows first. Confirm which statement is current; a wrong replacement is corrected via supersede, never by silently keeping both versions.' }
                : {}),
            })
          }
          const written = await store.writeSop(input)
          await writer.registerPath(written.path)
          await reindexAfterWrite()
          return asJson({ ok: true, id: written.sop.id, slug: written.sop.slug, version: written.sop.version, path: written.path })
        } catch (error) {
          throw asKnowledgeToolError(error)
        }
      },
    }),
    defineTool({
      name: 'memory_promote_sop',
      description: 'Promote one effective SOP to a DSH skill. Reserved for the memory guardian session. '
        + 'Writes $DSH_HOME/skills/<slug>/SKILL.md, updates an existing same-name skill, and deletes the SOP only after the skill is written.',
      parameters: {
        slug: { type: 'string', required: true, description: 'SOP slug to promote.' },
      },
      output: jsonOutput,
      execute: async (args: { slug?: string }, exec: RecordExecContext) => {
        try {
          const caller = await requireGuardian(host, exec)
          const store = await host.storeFor(caller.userId, caller.agentId)
          const writer = await host.graphWriterFor(caller.userId, caller.agentId)
          const skillsRoot = await host.skillsRootFor(caller.userId)
          const slug = String(args.slug ?? '')
          const sops = await store.listSops()
          const sop = sops.find(entry => entry.slug === slug)
          if (sop === undefined) throw new KnowledgeToolError('not-found', 'no SOP with slug ' + JSON.stringify(slug))
          const skillPath = await promoteSopToSkill({
            sop: { id: sop.id, title: sop.title, body: sopBody(sop), slug: sop.slug, version: sop.version },
            skillsRoot,
          })
          const sopPath = join(store.memoryRoot, MEMORY_SOP_DIR, sop.slug + '.md')
          await deleteSopAfterPromotion({ sopPath, skillPath })
          await writer.syncAll()
          return asJson({ ok: true, slug, skillPath, promoted: true })
        } catch (error) {
          throw asKnowledgeToolError(error)
        }
      },
    }),
    defineTool({
      name: 'memory_migrate',
      description: 'One-shot storage de-noise migration, reserved for the memory guardian session (run it during dream). '
        + 'Rewrites legacy per-entry/aggregate memory md into the clean zero-frontmatter layout (body + ## Sources), '
        + 'renames the legacy pitfall type/directory to lesson (old pitfall/<id>.md files are backed up and moved to lesson/<id>.md), '
        + 'populates the SQLite metadata authority (kb_memory_meta), backs up and deletes the legacy aggregate files '
        + '(偏好.md/踩坑.md/事实.md) so storage is pure per-entry, '
        + 'and seeds the SQLite governance authority (kb_rule_governance) from the legacy rule-governance.json. '
        + 'Also refreshes the human-readable Sources section of already-migrated files to the current format '
        + '(settings locale, evidence quotes without raw session-id/seq pointers, short supersedes ids); body bytes stay untouched. '
        + 'Recovers clean orphans (zero-frontmatter per-entry files whose SQLite authority row is missing): derives each entry '
        + 'from body + Sources evidence, populates kb_memory_meta without touching file bytes, skips tombstoned entries, '
        + 'and resolves supersede chains so superseded entries are never resurrected active; unrecoverable fields take '
        + 'conservative defaults recorded in recoveryNotes. '
        + 'Idempotent and rollback-safe: changed files are backed up first and the backup dir is returned. '
        + 'Call with rollback=<backupDir> to restore the pre-migration files. Does not touch knowledge documents or graphs.',
      parameters: {
        rollback: { type: 'string', description: 'A previous backupDir (relative to the memory root) to restore instead of migrating.' },
      },
      output: jsonOutput,
      execute: async (args: { rollback?: string }, exec: RecordExecContext) => {
        try {
          const caller = await requireGuardian(host, exec)
          const store = await host.storeFor(caller.userId, caller.agentId)
          if (typeof args.rollback === 'string' && args.rollback.trim() !== '') {
            const result = await store.rollbackMigration(args.rollback.trim())
            return asJson({ ok: true, action: 'rollback', ...result })
          }
          const md = await store.migrateToPerEntry()
          const governance = host.governanceIndexPath !== undefined && host.usersRoot !== undefined
            ? await migrateGovernanceToSqlite({ indexPath: host.governanceIndexPath, usersRoot: host.usersRoot, userId: caller.userId })
            : undefined
          return asJson({ ok: true, action: 'migrate', ...md, ...(governance === undefined ? {} : { governance }) })
        } catch (error) {
          throw asKnowledgeToolError(error)
        }
      },
    }),
    defineTool({
      name: 'memory_scenes',
      description: 'Sync or refine the derived scene layer of the personal memory graph, and read one scene\'s members. '
        + 'A scene names one semantic topic (a project, domain or task event), never a memory-type group: type labels '
        + '(踩坑记录/事实记录/偏好/教训/SOP/记忆日志…) are refused as titles and type tags do not drive clustering. '
        + 'MEMBERSHIP IS CONTENT-SEMANTIC: sourceSession/shared tags/entities are candidate recall only; a content-similarity floor '
        + 'blocks unrelated content from linking, and the guardian LLM owns final membership. '
        + 'action=sync (guardian only) clusters active entries by sourceSession + shared semantic entities/tags within a 7-day time window '
        + 'PLUS the content floor, caps each scene at 12 member documents (oversized clusters split by sub-topic/time/session), and gives '
        + 'unassigned leftovers one relaxed residual pass; it rebuilds scene topic nodes (scenes/<id>.md, body = cues) with has_member edges. '
        + 'CURATED MEMBERSHIP IS AUTHORITATIVE: a curated (origin=mixed) scene keeps its recorded members across sync; a derived cluster '
        + 'that claims or majority-overlaps it is deferred (reported in deferred/unassigned) for the guardian to audit and merge semantically '
        + 'via action=update memberPaths. A curated scene with no resolvable members is archived automatically, '
        + 'unless it is a container parent with live sub-scene children. '
        + 'After sync, audit EVERY scene member against the topic (action=get returns full member bodies): move mismatched members to the '
        + 'right topic or a new one via action=update memberPaths / action=create; rename every draft title to a semantic topic via action=update; '
        + 'when unassigned >= 5, create curated scenes for the leftover topics with action=create. '
        + 'action=list (owner read) returns current scenes with members. action=get (owner read) returns one scene\'s '
        + 'cues plus its member entries in full — the two-stage recall round 2 after memory_search returned scene '
        + 'summaries; no guardian session required. action=create (guardian only) writes one curated scene '
        + '(title + cues + memberPaths of existing memory documents; origin=mixed, survives re-sync). '
        + 'action=update (guardian only) refines one scene title/cues AND/OR sets its semantic membership (memberPaths, validated existing '
        + 'memory documents; empty array clears membership) and revives an archived scene — cues MUST '
        + 'carry bilingual zh+en alias/synonym trigger words so pure BM25 recall can hit the scene. '
        + 'HIERARCHY (curated overlay): action=create accepts an EMPTY memberPaths array for a container parent (a domain/project root); '
        + 'link parent→child with kg_add(kind=edge, type=has_subscene) — write-time tree invariants refuse self-loops/cycles/multiple parents, '
        + 'depth beyond the soft guard warns. Write parent cues as the union of child-topic bilingual aliases: recall routes top-down '
        + '(root cues shortlist → guardian LLM semantic pruning → has_subscene descent → has_member members → action=get close reading) '
        + 'with ancestor-cue inheritance. list/get expose parent/subscenes/nodeId. Derived flat clustering is unchanged (leaf candidate generator). '
        + 'Scenes are a derived view, not a second authority; cross-scene relations use the overview graph links (kg_add graph=总图). '
        + 'action=sync also returns reorgSignals: deterministic structural feedback signals (E4/E6/E8/E9/E10/E14) from existing fields — '
        + 'register them as 【整理信号】 day-doc audit rows and reorganize FIRST (memory skill references/reorg.md); no signal auto-forgets. '
        + 'MAINLINE/COMMITMENT nodes (design §5.2): create/update accept type=long_term_thread|commitment plus '
        + 'stage/due_at/allow_proactive_work/mention_sessions/open_questions/last_active_at, persisted to the scene frontmatter; '
        + 'such nodes are authoritative and survive the empty-scene archiving even without members. '
        + 'Proactive-perception observations (主动感知/*) never join scene clustering and never count as unassigned.',
      parameters: {
        action: { type: 'string', description: 'sync (default) | list | get | create | update.' },
        sceneId: { type: 'string', description: 'Scene id for action=get/update; optional explicit id for action=create.' },
        title: { type: 'string', description: 'Scene title (create/update): one semantic topic — a project, domain or task event; pure memory-type labels are refused.' },
        cues: { type: 'string', description: 'New scene cues (update); include zh+en aliases/synonym trigger words.' },
        type: { type: 'string', description: 'Thread node kind (create/update): long_term_thread (主线) | commitment (承诺). Omit for an ordinary topic scene.' },
        stage: { type: 'string', description: 'Thread stage: exploring | designing | implementing | blocked | done | archived.' },
        due_at: { type: 'string', description: 'Commitment deadline (ISO timestamp); omit when there is no deadline (long-term thread).' },
        allow_proactive_work: { type: 'boolean', description: 'Whether offline proactive pre-work may advance this thread (default true when omitted).' },
        mention_sessions: { type: 'array', items: { type: 'string' }, description: 'Session ids mentioning this thread; ≥2 distinct sessions is the hard gate for offline deep work.' },
        open_questions: { type: 'array', items: { type: 'string' }, description: 'Open questions on this thread.' },
        last_active_at: { type: 'string', description: 'Last activity timestamp (ISO) on this thread.' },
        memberPaths: {
          type: 'array',
          description: 'Member document paths relative to the memory root (create; update=semantic membership rewrite), e.g. ["lesson/mem-….md", "记忆日志/2026-12-01.md"].',
          items: { type: 'string' },
        },
      },
      output: jsonOutput,
      execute: async (args: Record<string, unknown>, exec: RecordExecContext) => {
        try {
          const action = String(args.action ?? 'sync')
          // list/get are owner-scoped reads of the caller's own memory tree
          // (two-stage recall round 2); sync/update stay guardian-only writes.
          if (action === 'list' || action === 'get') {
            const execAgentId = agentIdFromExecContext(exec)
            const resolvedCaller = await host.resolveCaller(execAgentId)
            const caller = resolvedCaller.agentId === undefined && execAgentId !== undefined
              ? { ...resolvedCaller, agentId: execAgentId }
              : resolvedCaller
            if (host.isEnabled !== undefined && !await host.isEnabled(caller.userId)) {
              throw new KnowledgeToolError('forbidden', 'memory is paused; enable it in Knowledge Base → Memory before reading scenes')
            }
            const writer = host.graphWriterFor(caller.userId, caller.agentId)
            if (action === 'list') {
              return asJson({ ok: true, action, scenes: await writer.listScenes() })
            }
            const sceneId = String(args.sceneId ?? '')
            if (sceneId === '') throw new KnowledgeToolError('invalid', 'action=get requires sceneId')
            const scene = (await writer.listScenes()).find(candidate => candidate.id === sceneId)
            if (scene === undefined) throw new KnowledgeToolError('not-found', 'no scene with id ' + JSON.stringify(sceneId))
            const store = await host.storeFor(caller.userId, caller.agentId)
            const memberPaths = new Set(scene.members)
            const members = (await store.listEntries())
              .filter(entry => memberPaths.has(entry.path))
              // Same model-facing privacy/lifecycle filter as the context resolver.
              .filter(entry => entry.privacy === 'normal' || entry.privacy === 'private')
              .filter(entry => entry.type === 'sop' || entryIsActive(entry))
              .filter(entry => !(entry.type === 'sop' && (entry.status === 'dropped' || entry.status === 'promoted')))
              .map(entry => ({
                id: entry.id,
                type: entry.type,
                title: memoryEntryTitle(entry),
                path: entry.path,
                body: renderMemoryEntryBody(entry),
              }))
            return asJson({
              ok: true,
              action,
              sceneId,
              title: scene.title,
              cues: scene.cues,
              origin: scene.origin,
              memberCount: scene.members.length,
              ...(scene.parent === undefined ? {} : { parent: scene.parent }),
              subscenes: scene.subscenes,
              ...(scene.type === undefined ? {} : { type: scene.type }),
              ...(scene.stage === undefined ? {} : { stage: scene.stage }),
              ...(scene.due_at === undefined ? {} : { due_at: scene.due_at }),
              ...(scene.allow_proactive_work === undefined ? {} : { allow_proactive_work: scene.allow_proactive_work }),
              ...(scene.mention_sessions === undefined ? {} : { mention_sessions: scene.mention_sessions }),
              ...(scene.open_questions === undefined ? {} : { open_questions: scene.open_questions }),
              ...(scene.last_active_at === undefined ? {} : { last_active_at: scene.last_active_at }),
              members,
            })
          }
          const caller = await requireGuardian(host, exec)
          const store = await host.storeFor(caller.userId, caller.agentId)
          const writer = await host.graphWriterFor(caller.userId, caller.agentId)
          if (action === 'create') {
            const title = typeof args.title === 'string' ? args.title : ''
            const cues = typeof args.cues === 'string' ? args.cues : ''
            if (title.trim() === '' || cues.trim() === '') {
              throw new KnowledgeToolError('invalid', 'action=create requires title and cues (cues with zh+en alias trigger words)')
            }
            if (!Array.isArray(args.memberPaths)) {
              throw new KnowledgeToolError('invalid', 'action=create requires a memberPaths array of memory document paths (empty array = container parent for sub-scenes)')
            }
            const memberPaths = args.memberPaths.map(value => String(value))
            const sceneId = typeof args.sceneId === 'string' && args.sceneId.trim() !== '' ? args.sceneId.trim() : undefined
            const result = await writer.createScene({ ...(sceneId === undefined ? {} : { id: sceneId }), title, cues, memberPaths, ...threadFieldsFromArgs(args) })
            return asJson({ ok: true, action, ...result })
          }
          if (action === 'update') {
            const sceneId = String(args.sceneId ?? '')
            if (sceneId === '') throw new KnowledgeToolError('invalid', 'action=update requires sceneId')
            const title = typeof args.title === 'string' ? args.title : undefined
            const cues = typeof args.cues === 'string' ? args.cues : undefined
            const memberPaths = Array.isArray(args.memberPaths) ? args.memberPaths.map(value => String(value)) : undefined
            const thread = threadFieldsFromArgs(args)
            if (title === undefined && cues === undefined && memberPaths === undefined && Object.keys(thread).length === 0) {
              throw new KnowledgeToolError('invalid', 'action=update requires title, cues, memberPaths or a thread field (type/stage/due_at/allow_proactive_work/mention_sessions/open_questions/last_active_at)')
            }
            const result = await writer.updateScene(sceneId, {
              ...(title === undefined ? {} : { title }),
              ...(cues === undefined ? {} : { cues }),
              ...(memberPaths === undefined ? {} : { memberPaths }),
              ...thread,
            })
            return asJson({ ok: true, action, sceneId, ...result })
          }
          if (action !== 'sync') throw new KnowledgeToolError('invalid', 'action must be sync, list, get, create or update')
          const listed = await store.listEntries()
          // 主动感知观察不挂 scene 不进聚类，也不计未归属（设计 §5.1）：聚类输入先排除。
          const clusterable = listed.filter(entry => !isPerceptionPath(entry.path))
          // Curated members already have a semantic home: derived drafts cluster
          // only the uncurated remainder, never re-list curated documents.
          const curated = await writer.curatedMemberPaths()
          const clusters = clusterMemoryScenes(clusterable.filter(entry => !curated.has(entry.path)).map(entry => ({
            id: entry.id,
            type: entry.type,
            path: entry.path,
            title: memoryEntryTitle(entry),
            text: `${memoryEntryTitle(entry)}\n${renderMemoryEntryBody(entry)}`.slice(0, SCENE_CONTENT_CLIP),
            createdAt: entry.createdAt,
            ...(entry.sourceTime === undefined ? {} : { sourceTime: entry.sourceTime }),
            ...(entry.sourceSession === undefined ? {} : { sourceSession: entry.sourceSession }),
            ...(entry.entities === undefined ? {} : { entities: entry.entities }),
            ...(entry.tags === undefined ? {} : { tags: entry.tags }),
          })))
          const specs = clusters.map(sceneSpecFromCluster)
          const result = await writer.syncScenes(specs)
          // Assigned = the post-sync scene layer (curated membership kept, deferred
          // candidates excluded), so novel members of deferred clusters surface as
          // unassigned for the guardian's semantic merge.
          const scenesAfter = await writer.listScenes()
          const assigned = new Set(scenesAfter.flatMap(scene => scene.members))
          const unassigned = clusterable.filter(entry => !assigned.has(entry.path))
          const unassignedPathList = [...new Set(unassigned.map(entry => entry.path))].sort()
          // Deterministic structural feedback signals from the SAME sync return
          // and scene listing (no new instrumentation): reorg-first, never forget.
          const reorgSignals = collectStructuralReorgSignals({
            scenes: scenesAfter,
            sync: {
              archived: result.archived,
              inherited: result.inherited,
              deferred: result.deferred,
              unassignedPaths: unassignedPathList,
            },
          })
          return asJson({
            ok: true,
            action,
            sceneCount: specs.length,
            scenes: specs.map(spec => ({ id: spec.id, title: spec.title, members: spec.memberPaths.length })),
            graphChanged: result.changed,
            archived: result.archived,
            inherited: result.inherited,
            deferred: result.deferred,
            unassignedEntries: unassigned.length,
            unassignedPaths: unassignedPathList.slice(0, 50),
            ...(reorgSignals.length === 0 ? {} : {
              reorgSignals,
              reorgNote: '整理优先：把每条信号写成 day doc 审计行【整理信号】编号|证据指针|初判|动作，先整理/重归纳（合并/拆分/改 cues/改挂层次/成员归位/正文自包含）；整理后同主题同失败模式复发（语义同一性前后证据对）才登记【遗忘候选】报用户批准，绝不自动遗忘。聚类护栏与治理计数不得挪用为遗忘门。流程见 memory 技能 references/reorg.md。',
            }),
            // Omit (never undefined): the Host's lossless-JSON output check rejects
            // explicit undefined values, and zero drafts is the steady state once
            // every scene is curated.
            ...(specs.length > 0 ? { note: 'Audit every scene member against its topic (action=get reads full bodies): membership is content-semantic, tags/sourceSession are recall only. Move mismatched members via action=update memberPaths or action=create; rename draft titles to semantic topics with bilingual zh+en alias cues. Curated membership is authoritative — sync never overwrites it; deferred/unassigned novel members need your semantic merge.' } : {}),
            ...(unassigned.length >= 5
              ? { curation: 'unassigned >= 5: group the leftover paths by content topic and create curated scenes via action=create (semantic title+cues with zh+en aliases).' }
              : {}),
          })
        } catch (error) {
          throw asKnowledgeToolError(error)
        }
      },
    }),
    defineTool({
      name: 'memory_agents_md',
      description: 'Read or curate the guardian-owned auto section of the user\'s AGENTS.md (the general-must instruction channel). '
        + 'Reserved for the memory guardian session. action=read returns the current auto lines and the user-area size. '
        + 'action=write replaces the fenced auto section (<!-- dsh:auto:start/end -->) with the given rules: everything outside '
        + 'the fences is user-locked and never touched; hard cap 150 lines; identical lines dedupe; every changed write leaves a '
        + 'git commit trail. Each rule needs a sourceRef (memory entry / governance rule id) as curation evidence; '
        + 'explicitUserDirective=true bypasses that gate for an explicit user global hard directive. '
        + 'Write only between rounds (dream/idle): sessions freeze their AGENTS.md snapshot at start/compaction for Prompt Cache. '
        + 'The guardian LLM judges generality (strictly general, or counts above threshold + fairly general) per the memory skill.',
      parameters: {
        action: { type: 'string', description: 'read (default) | write.' },
        rules: {
          type: 'array',
          description: 'Desired auto-section rules for action=write (full replacement; read first, merge/prune, then write).',
          items: {
            type: 'object',
            additionalProperties: true,
            properties: {
              text: { type: 'string', required: true, description: 'One single-line general-must rule.' },
              sourceRef: { type: 'string', description: 'Evidence: memory entry id / governance rule id / user directive quote.' },
            },
          },
        },
        explicitUserDirective: { type: 'boolean', description: 'True when the user explicitly gave a global hard directive; bypasses the sourceRef gate.' },
      },
      output: jsonOutput,
      execute: async (args: Record<string, unknown>, exec: RecordExecContext) => {
        try {
          const caller = await requireGuardian(host, exec)
          if (host.agentsMdPathFor === undefined) {
            throw new KnowledgeToolError('forbidden', 'AGENTS.md curation is wired for personal deployments only')
          }
          const path = await host.agentsMdPathFor(caller.userId)
          const action = String(args.action ?? 'read')
          if (action === 'read') {
            return asJson({ ok: true, action, path, ...await readAgentsMdAutoSection(path) })
          }
          if (action !== 'write') throw new KnowledgeToolError('invalid', 'action must be read or write')
          const raw = args.rules
          if (!Array.isArray(raw)) throw new KnowledgeToolError('invalid', 'action=write requires a rules array')
          const rules = raw.map(item => {
            if (typeof item !== 'object' || item === null) throw new KnowledgeToolError('invalid', 'each rule must be an object')
            const record = item as Record<string, unknown>
            return {
              text: String(record.text ?? ''),
              ...(typeof record.sourceRef === 'string' ? { sourceRef: record.sourceRef } : {}),
            }
          })
          const result = await curateAgentsMdFile({
            path,
            rules,
            ...(args.explicitUserDirective === true ? { explicitUserDirective: true } : {}),
          })
          return asJson({ ok: true, action, path, ...result })
        } catch (error) {
          if (error instanceof AgentsMdError) throw new KnowledgeToolError('invalid', error.message)
          throw asKnowledgeToolError(error)
        }
      },
    }),
  ]
}

/** The current memory index, useful to the guardian before deciding a merge. */
export async function readMemoryIndexFor(store: MemoryStore): Promise<MemoryIndex> {
  return store.readMemoryIndex()
}
