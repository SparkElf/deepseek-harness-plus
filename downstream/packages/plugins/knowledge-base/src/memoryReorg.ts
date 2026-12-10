/**
 * Evidence-driven reorg & forget-candidate pipeline (design:
 * docs/design/memory-evidence-driven-reorg.md §3–§4).
 *
 * Contracts enforced here (pure functions, no I/O, NO execution path):
 * - every trigger is an EVIDENCE-EXISTENCE judgment, never a count gate; the
 *   clustering guards (7-day window / 12 members / 0.08 Dice / ≥5 unassigned)
 *   and the governance counts (miss/violation) are structural/observational
 *   signals only and are NEVER reused as a reorg/forget gate;
 * - signals produce REORG / RE-INDUCT actions and, only on post-reorg
 *   recurrence (a semantic-identity before/after evidence pair), a
 *   forget-CANDIDATE registration marked pending-user-approval;
 * - a forget candidate is never auto-executed: this module exposes no deletion
 *   path — execution stays with the guardian's user-authorized
 *   supersede / archived / forget actions (memoryStore) plus audit + Git rollback.
 *
 * The guardian LLM collects the semantic/session signals (S1–S5, E1–E3, E5,
 * E11–E13) during its existing dream scan and writes the audit rows itself
 * (references/reorg.md carries the format). {@link collectStructuralReorgSignals}
 * computes the DETERMINISTIC structural signals (E4/E6/E8/E9/E10/E14) from the
 * existing `memory_scenes(sync)` return and scene listing — no new instrumentation.
 * E7 (vector/FTS divergence) stays conditional: the memory channel is FTS-only
 * (no vector channel by decision), so it is never collected for memory.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-reorg
 */

/** The five user signals plus the extended feedback scenarios (design §3). */
export type ReorgSignalId =
  | 'S1' | 'S2' | 'S3' | 'S4' | 'S5'
  | 'E1' | 'E2' | 'E3' | 'E4' | 'E5' | 'E6' | 'E7' | 'E8' | 'E9' | 'E10' | 'E11' | 'E12' | 'E13' | 'E14'

/** Action tiers: reorg / re-induct first; a candidate only on recurrence; observe. */
export type ReorgActionTier = 'reorg' | 're-induct' | 'observe' | 'candidate-on-recurrence'

export interface ReorgSignalSpec {
  id: ReorgSignalId
  /** Short human-readable signal name (zh). */
  name: string
  /** Evidence-existence criterion, never a count threshold. */
  criterion: string
  /** Existing evidence source (field / log / audit), no new instrumentation. */
  evidence: string
  /** First action when the signal holds. */
  action: string
  tier: ReorgActionTier
  /** Conditional signals are catalogued but not enabled for the memory channel. */
  conditional?: boolean
}

/**
 * The signal catalog. `E7` is conditional (knowledge-document channel only);
 * the memory channel has no vector channel, so E7 is never collected here.
 */
export const REORG_SIGNALS: readonly ReorgSignalSpec[] = [
  { id: 'S1', name: '没召回到', criterion: '任务需要某记忆但 memory_search 返回空/无相关条目，而该记忆确已存在（按 path/标题可定位）', evidence: '源会话 memory_search 调用与结果（session_event_search）；返回 total/hasMore；kb_memory_meta active 行', action: '补 cues/aliases 中英同义触发词、修标题、memory_scenes(create/update) 归位；重归纳正文', tier: 'reorg' },
  { id: 'S2', name: '召回搜索次数过多', criterion: '同一任务内反复换关键词搜同一主题仍靠 snippet 拼凑（词面缺口或场景分裂）；不以「搜了 N 次」定阈值', evidence: '源会话同主题多次 memory_search 调用与查询词；场景摘要命中情况', action: '合并同义场景、补别名 cues、分散条目归到一个语义主题', tier: 'reorg' },
  { id: 'S3', name: '召回牛头不对马嘴', criterion: '命中并引用了某条目，但用户当场否定/纠正「不是这个/这不对」', evidence: '源会话用户负反馈消息 + 该轮 memory_search 引用（事件可定位）', action: '先重归纳正文/标题/cues；误归组则 update memberPaths 移走；复发才登记候选遗忘', tier: 're-induct' },
  { id: 'S4', name: '语义难召回', criterion: '内容相关但词面不命中（同义/跨语言/上位词）——FTS 词面缺口，不是向量问题', evidence: '同 S1/S2 证据 + 条目正文与查询词比对（守护 LLM 语义判断）', action: 'cues/aliases 补中英别名/同义触发词；重归纳标题承担检索', tier: 'reorg' },
  { id: 'S5', name: '关键词干扰', criterion: '通用词/类型词命中大量无关条目，噪声压过主题', evidence: 'memory_search 结果里类型 facet 命中占比；isTypeFacetToken 已排除聚类但 snippet 仍可命中', action: '标题去内部词/类型词，cues 用主题语义词；场景标题禁纯类型名', tier: 'reorg' },
  { id: 'E1', name: '同义场景分裂', criterion: '多个场景标题/cues 指向同一语义主题，成员可互相归属', evidence: 'memory_scenes(list) 的 id/title/cues/origin/members；sync deferred；场景 id 哈希随成员漂移', action: '合并到一个语义主题（update memberPaths 并集去重 ≤12），另一个归档或改挂子场景；跨主题走总图 link', tier: 'reorg' },
  { id: 'E2', name: '场景成员语义漂移', criterion: '场景内某成员正文与主题不符（让买西瓜结果买鸡蛋）', evidence: 'memory_scenes(get) 逐成员正文；用户负反馈事件', action: 'update memberPaths 移到正确主题或 create 新主题；审计表留痕', tier: 'reorg' },
  { id: 'E3', name: '检索命中但答案被否（S3 持久形态）', criterion: '同一失败模式在整理后再次出现：引用了条目仍被用户否定', evidence: '前后两轮源会话事件对比（整理前 S3 证据 + 整理后同主题负反馈）；day doc 审计行', action: '重归纳优先；整理后复发才登记候选遗忘，不自动删', tier: 'candidate-on-recurrence' },
  { id: 'E4', name: '跨场景重复条目', criterion: '同一成员 path 出现在多个场景的 has_member 边', evidence: 'listScenes members 交集 / kg_get 边遍历', action: '归一主场景，其余用总图 cross-graph link 表达关联，不重复挂成员', tier: 'reorg' },
  { id: 'E5', name: '来源会话归档后场景悬空', criterion: '场景 cues 依赖的 sourceSession 已归档/不可读', evidence: '场景 cues 的来源会话行；session_search 可用性；守护可读作用域', action: 'cues 去 session 依赖、补语义主题别名；不自动遗忘成员', tier: 'reorg' },
  { id: 'E6', name: 'cue 词过期/未精修', criterion: '场景仍是派生草稿：标题「场景：… 等 N 片段」+ cues 含派生草稿提示行，或 origin=ai 未精修', evidence: 'listScenes title 模式 + origin', action: 'update 改语义主题标题 + 补中英别名 cues', tier: 're-induct' },
  { id: 'E7', name: '向量/FTS 分歧大（条件适用，记忆通道不启用）', criterion: '知识文档通道向量与 FTS 召回差异大/索引过期；记忆通道纯 FTS 无向量，此信号对记忆暂不适用', evidence: 'vectorIndexStats vs FTS 命中；kb_vectorize 报告（仅知识通道）', action: '知识通道定向 kb_vectorize(rebuild)/重生成摘要；记忆通道仅登记词面缺口走 S4 整理', tier: 'observe', conditional: true },
  { id: 'E8', name: '未归属堆积', criterion: 'sync 返回 unassignedPaths 非空且 ≥5（现成结构提示线，不是遗忘门）', evidence: 'memory_scenes(sync) 返回 unassignedPaths', action: '按内容主题 create 语义场景，不让记忆长期堆在场景层外', tier: 'reorg' },
  { id: 'E9', name: '过宽场景', criterion: '自建场景成员 >12（SCENE_MAX_MEMBERS 是派生护栏，自建超限靠守护拆）', evidence: 'listScenes members.length', action: 'create 细场景 + update 旧场景 memberPaths 拆细', tier: 'reorg' },
  { id: 'E10', name: '空场景/零可解析成员', criterion: 'sync 自动归档（已处理），或成员文件被删致边悬空', evidence: 'sync archived 数组；kg_get missing 标记', action: '已自动归档；复活走 update；悬空边修指向，不遗忘条目', tier: 'observe' },
  { id: 'E11', name: '替代链断裂/孤儿', criterion: 'supersededBy 指向不存在 id，或文件孤儿/meta 缺行', evidence: 'memoryRecovery 恢复遍；kb_memory_meta join md；记忆写入审计.md entry_json', action: '修复替代链/补 meta（memory_migrate 恢复孤儿）；不借修复删改记忆', tier: 'reorg' },
  { id: 'E12', name: '治理归因拿不准堆积', criterion: 'memory_rule_governance 返回 unattributed 观测', evidence: '治理工具返回', action: '问主人确认后以显式 ruleId 重提；这是规则交付观测，不是遗忘信号', tier: 'observe' },
  { id: 'E13', name: '凭据引用失效/隐私升级', criterion: '条目 credentialRef 指向已删凭据，或内容应升级 privacy', evidence: '条目 credentialRef + 凭据管理器；privacy 分级', action: '更新引用/升级 privacy；确需删除走用户授权 forget，不自动', tier: 'reorg' },
  { id: 'E14', name: '场景 id churn（精修丢失风险）', criterion: '成员微变致哈希 id 变，派生簇声称已精修场景', evidence: 'sync inherited/deferred（多数重叠继承）', action: '继承机制已保精修；审计观察 id 漂移，必要时 update 固化成员', tier: 'observe' },
]

/** One registered signal audit row (day-doc format, design §4 step 1). */
export interface ReorgSignalRow {
  signal: ReorgSignalId
  /** Evidence pointers: session/event/entry path/scene id — existence, not counts. */
  evidence: string[]
  /** Initial verdict (守护 LLM 初判). */
  verdict: string
  /** The reorg/re-induct action to take first. */
  action: string
}

/** Render one signal as a day-doc audit row. */
export function formatReorgAuditRow(row: ReorgSignalRow): string {
  return `【整理信号】${row.signal} | ${row.evidence.join('；')} | ${row.verdict} | ${row.action}`
}

/** The scene-listing fields the structural collector reads (existing return). */
export interface StructuralSceneInput {
  id: string
  title: string
  cues: string
  origin: string
  archived: boolean
  members: string[]
}

/** The existing `memory_scenes(sync)` return fields the collector reads. */
export interface StructuralSyncInput {
  archived?: string[]
  inherited?: string[]
  deferred?: string[]
  unassignedPaths?: string[]
}

/** Derived-draft title pattern (sceneSpecFromCluster) and the draft hint line. */
const DRAFT_TITLE = /^场景[:：].*等\s*\d+\s*片段$/u
const DRAFT_HINT = '本 cues 为派生草稿'
/** Existing structural hint line (NOT a forget gate): unassigned ≥5 prompts create. */
const UNASSIGNED_HINT = 5
/** Existing derived member cap (structural guard): curated overflow is split. */
const SCENE_MEMBER_GUARD = 12

/**
 * Collect the DETERMINISTIC structural signals from existing fields. Semantic
 * signals (S1–S5, E1–E3, E5, E11–E13) stay with the guardian LLM's session scan;
 * E7 is conditional and never collected for the memory channel. No row here
 * ever instructs forgetting — the tiers are reorg / re-induct / observe only.
 */
export function collectStructuralReorgSignals(input: {
  scenes: readonly StructuralSceneInput[]
  sync?: StructuralSyncInput
}): ReorgSignalRow[] {
  const rows: ReorgSignalRow[] = []
  const live = input.scenes.filter(scene => !scene.archived)

  // E4: one member path hanging in multiple scenes.
  const scenesByMember = new Map<string, string[]>()
  for (const scene of live) {
    for (const member of new Set(scene.members)) {
      const list = scenesByMember.get(member)
      if (list === undefined) scenesByMember.set(member, [scene.id])
      else list.push(scene.id)
    }
  }
  for (const [member, sceneIds] of [...scenesByMember.entries()].sort((left, right) => (left[0] < right[0] ? -1 : 1))) {
    if (sceneIds.length < 2) continue
    rows.push({
      signal: 'E4',
      evidence: [`成员 ${member}`, `场景 ${[...sceneIds].sort().join('、')}`],
      verdict: '同一成员跨场景重复挂边',
      action: '归一主场景，其余关联走总图 cross-graph link',
    })
  }

  for (const scene of live) {
    // E6: derived draft title / hint line / unrefined ai origin.
    if (DRAFT_TITLE.test(scene.title) || scene.cues.includes(DRAFT_HINT) || scene.origin === 'ai') {
      rows.push({
        signal: 'E6',
        evidence: [`场景 ${scene.id}`, `标题「${scene.title}」`, `origin=${scene.origin}`],
        verdict: '派生草稿未精修',
        action: 'update 改语义主题标题并补中英别名 cues',
      })
    }
    // E9: curated scene wider than the derived member guard.
    if (scene.members.length > SCENE_MEMBER_GUARD) {
      rows.push({
        signal: 'E9',
        evidence: [`场景 ${scene.id}`, `成员 ${String(scene.members.length)} 条`],
        verdict: '过宽场景（超过派生护栏 12）',
        action: 'create 细场景 + update 旧场景 memberPaths 拆细',
      })
    }
  }

  const sync = input.sync
  if (sync !== undefined) {
    // E8: the existing unassigned hint line (structural, not a forget gate).
    const unassigned = sync.unassignedPaths ?? []
    if (unassigned.length >= UNASSIGNED_HINT) {
      rows.push({
        signal: 'E8',
        evidence: [`未归属 ${String(unassigned.length)} 条`, ...unassigned.slice(0, 10)],
        verdict: '未归属堆积（现成提示线 ≥5）',
        action: '按内容主题 create 语义场景',
      })
    }
    // E10: empty scenes the sync already retired.
    if ((sync.archived ?? []).length > 0) {
      rows.push({
        signal: 'E10',
        evidence: (sync.archived ?? []).map(id => `场景 ${id}`),
        verdict: '空场景已自动归档',
        action: '复活走 update；悬空边修指向，不遗忘条目',
      })
    }
    // E14: id churn handled by adoption; audit the drift.
    const churn = [...(sync.inherited ?? []), ...(sync.deferred ?? [])]
    if (churn.length > 0) {
      rows.push({
        signal: 'E14',
        evidence: churn.map(id => `场景 ${id}`),
        verdict: '成员漂移触发继承/deferred（精修已由继承保留）',
        action: '审计 id 漂移，必要时 update 固化成员',
      })
    }
  }

  // Deterministic catalog order (S1…S5, E1…E14), not lexicographic id order.
  const rank = new Map(REORG_SIGNALS.map((spec, index) => [spec.id, index] as const))
  return rows.sort((left, right) => (rank.get(left.signal) ?? 0) - (rank.get(right.signal) ?? 0))
}

/** One forget-candidate registration (design §4 step 4): evidence pair required. */
export interface ForgetCandidateInput {
  entryId: string
  /** Memory-root-relative document path, when known. */
  path?: string
  /** Why forgetting is considered: user request / expired preference / long-term low value. */
  reason: string
  /** Pre-reorg failure evidence (the registered signal row / source event). */
  before: string
  /** Post-reorg recurrence evidence: same topic + same failure mode, semantic identity. */
  after: string
}

export type ForgetCandidateValidation = { ok: true } | { ok: false; error: string }

/**
 * Validate a candidate registration. The recurrence gate is the BEFORE/AFTER
 * evidence pair (semantic identity judged by the guardian LLM, auditable and
 * overturnable by a human) — never a count, score or day span. Registration
 * only: this never executes a deletion.
 */
export function validateForgetCandidate(input: ForgetCandidateInput): ForgetCandidateValidation {
  if (input.entryId.trim() === '') return { ok: false, error: 'forget-candidate requires the entry id' }
  if (input.reason.trim() === '') return { ok: false, error: 'forget-candidate requires a reason (user request / expired preference / long-term low value)' }
  if (input.before.trim() === '' || input.after.trim() === '') {
    return { ok: false, error: 'forget-candidate requires the before/after recurrence evidence pair (整理前证据 + 整理后同主题同失败模式复发证据); no recurrence evidence → keep observing, register nothing' }
  }
  return { ok: true }
}

/** Render one candidate as a day-doc audit row; always pending user approval. */
export function formatForgetCandidateRow(input: ForgetCandidateInput): string {
  const where = input.path === undefined || input.path.trim() === '' ? '' : `（${input.path}）`
  return `【遗忘候选】${input.entryId}${where} | 原因: ${input.reason} | 整理前证据: ${input.before} | 整理后复发证据: ${input.after} | 状态: 待用户批准（pending-user-approval），不自动执行；执行走 supersede > archived > forget 择一 + 审计 + Git 恢复点`
}

/** One fact-conflict pending-review registration (memoryStore conflict:true). */
export interface ConflictReviewInput {
  /** The fact merge key whose statement was replaced without explicit supersede. */
  key: string
  oldId: string
  newId: string
  /** Evidence pointer: the writing session/event or the user statement. */
  evidence: string
  /** Initial verdict, when the guardian already has one. */
  verdict?: string
}

/** Render one conflict as a day-doc audit row; dream processes these first. */
export function formatConflictReviewRow(input: ConflictReviewInput): string {
  const verdict = input.verdict === undefined || input.verdict.trim() === '' ? '待复核' : input.verdict
  return `【冲突待复核】${input.key} | ${input.oldId}→${input.newId} | 证据: ${input.evidence} | 初判: ${verdict} | dream 优先处理：确认当前有效说法，误替代走 supersede 纠正，不悄悄保留两版`
}
