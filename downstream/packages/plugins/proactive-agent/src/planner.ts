/**
 * Idle Planner (track B): one sentence of prompt, four read-only workers.
 *
 * The LLM self-judges with no formula and no algorithm: read the mainline and
 * open questions, decide whether there is high-value low-risk progress, do
 * 1–2 read-only jobs or SLEEP. Workers are subagents of the heartbeat session
 * restricted to a read-only tool whitelist; failures are marked failed (no
 * popup) and retried at most twice per day, counted from the day's summary
 * records — the filesystem is the ledger, no new table.
 *
 * @module @sparkelf/dsh-proactive-agent/planner
 */
import type { SummaryRecord } from './directory.ts'

/** The one-sentence Idle Planner prompt (final plan §2.2). */
export const IDLE_PLANNER_PROMPT =
  '读主线与开放问题→判有无高价值低危推进→有就做 1–2 件只读活（有网选型缺口→研报；停设计态→A/B 方案；未定稿文档→红队 Diff），没有 SLEEP。'

/** Read-only tool whitelist shared by every worker; writing is forbidden. */
export const READONLY_TOOL_WHITELIST: readonly string[] = ['search', 'fetch', 'read', 'inspect']

/** One read-only worker specification. */
export interface WorkerSpec {
  key: string
  title: string
  /** Read-only subset of the whitelist this worker may use. */
  tools: readonly string[]
  /** One-paragraph worker brief; the full task text stays in the skill reference. */
  brief: string
}

/** The four workers (final plan §2.2/§4.1). */
export const READONLY_WORKERS: readonly WorkerSpec[] = [
  {
    key: 'mainline-draft',
    title: '主线预研起草',
    tools: ['search', 'read', 'inspect'],
    brief: '顺着活跃主线把停在设计态的方案起草成 A/B 备选提案（只读沙盒），产物入 proposals/design/ 等回归拍板，不主动弹窗。',
  },
  {
    key: 'review-diff',
    title: '红队评审优化 Diff',
    tools: ['search', 'read', 'inspect'],
    brief: '对未定稿文档/方案做红队评审，产出优化 Diff 提案（只读沙盒），产物入 proposals/diff/ 等回归拍板。',
  },
  {
    key: 'web-research',
    title: '联网调研报告',
    tools: ['search', 'fetch', 'read'],
    brief: '针对有网选型缺口做联网调研，按兴趣画像过滤信源；联网不可用时降级内部草案并标「未联网核验」。纯信息留 reports/，建议采纳结论入 proposals/。',
  },
  {
    key: 'cross-thread-insight',
    title: '跨线洞察汇报',
    tools: ['search', 'read', 'inspect'],
    brief: '多项目话题横向打通找可复用结构/底层共性/前提冲突；洞察须 ≥2 独立信源且指向明确工程后果才够格交付，否则只存档。',
  },
]

/** Maximum same-day retries for one failed worker. */
export const MAX_WORKER_RETRIES_PER_DAY = 2

/** Marker appended to research produced without network verification. */
export const UNVERIFIED_MARKER = '未联网核验'

/** Summary task key convention for one worker run: `worker-<key>`. */
export function workerSummaryTask(workerKey: string): string {
  return `worker-${workerKey}`
}

/** Count today's failed runs of one worker from the summary ledger. */
export function countWorkerFailuresToday(summaries: readonly SummaryRecord[], workerKey: string, today: string): number {
  const task = workerSummaryTask(workerKey)
  return summaries.filter(summary =>
    summary.meta.task === task
    && summary.meta.outcome === 'failed'
    && summary.meta.created_at.slice(0, 10) === today).length
}

/** Whether one worker may still be dispatched today (failures < 2). */
export function canDispatchWorker(summaries: readonly SummaryRecord[], workerKey: string, now: Date): boolean {
  return countWorkerFailuresToday(summaries, workerKey, now.toISOString().slice(0, 10)) < MAX_WORKER_RETRIES_PER_DAY
}

/** Mark a degraded (offline) research body; idempotent. */
export function markUnverified(body: string): string {
  return body.includes(UNVERIFIED_MARKER) ? body : `${body}\n\n> 降级说明：本产物${UNVERIFIED_MARKER}（联网不可用，内部草案）。`
}

/** Render the dispatch brief for one worker, including the read-only rule. */
export function renderWorkerBrief(spec: WorkerSpec): string {
  return [
    `【只读 Worker：${spec.title}】`,
    `工具白名单（只读，禁写）：${spec.tools.join('/')}。任何写操作/外发/不可逆动作一律禁止，产物只落 proposals/reports 草稿。`,
    spec.brief,
    '失败标 failed 不弹窗；当日重试上限 2 次。',
  ].join('\n')
}