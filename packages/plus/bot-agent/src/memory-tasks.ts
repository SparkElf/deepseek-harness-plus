/**
 * Memory task model and the built-in memory task catalog.
 *
 * A memory task is a reusable, agent-bindable unit of memory work: a
 * proactive-perception task (the 25 proactive-agent tasks and the 30-minute
 * heartbeat), a memory-extraction task, or a memory-organizing task (the
 * daily guardian dream). Built-in tasks are owned by the package and
 * read-only; users copy one into an editable task and bind tasks per agent
 * through `Bot.memoryPolicy.taskIds`.
 *
 * @module @sparkelf/dsh-bot-agent/memory-tasks
 */
import { randomBytes } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  DEFAULT_MEMORY_GUARDIAN_PROMPT,
  MEMORY_GUARDIAN_TIMING,
} from './memory-guardian.ts'
import type {
  MemoryTaskDraftWire,
  MemoryTaskKindWire,
  MemoryTaskTriggerWire,
  MemoryTaskWire,
} from './api.ts'
import type { MemoryTaskId } from './storage.ts'

/** A fresh user memory task id: `task-` plus 12 random hex digits. */
export function newMemoryTaskId(): MemoryTaskId {
  return brandString<MemoryTaskId>(`task-${randomBytes(6).toString('hex')}`)
}

/** The five semantic memory types a memory task can cover. */
export const MEMORY_TASK_TYPES = ['preference', 'lesson', 'fact', 'episodic', 'sop'] as const
/** One semantic memory type name. */
export type MemoryTaskType = typeof MEMORY_TASK_TYPES[number]

/** Memory task kinds: proactive perception, extraction, organizing. */
export const MEMORY_TASK_KINDS: readonly MemoryTaskKindWire[] = ['perception', 'extract', 'organize']

/** Perception dimension count (dimensions 1–9). */
export const PERCEPTION_DIM_COUNT = 9

/** Wall-clock time (`HH:MM`, 24-hour) accepted by daily and weekly triggers. */
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

/** Validate a trigger; returns an error message or undefined when valid. */
export function validateMemoryTaskTrigger(trigger: unknown): string | undefined {
  if (typeof trigger !== 'object' || trigger === null) return 'trigger must be an object'
  const value = trigger as Record<string, unknown>
  switch (value.kind) {
    case 'daily':
      return typeof value.time === 'string' && TIME_RE.test(value.time) ? undefined : 'daily trigger time must be HH:MM'
    case 'weekly':
      if (typeof value.weekday !== 'number' || !Number.isInteger(value.weekday) || value.weekday < 1 || value.weekday > 7) {
        return 'weekly trigger weekday must be an integer 1-7 (Monday=1)'
      }
      return typeof value.time === 'string' && TIME_RE.test(value.time) ? undefined : 'weekly trigger time must be HH:MM'
    case 'interval':
      return typeof value.minutes === 'number' && Number.isInteger(value.minutes) && value.minutes >= 1
        ? undefined
        : 'interval trigger minutes must be a positive integer'
    case 'event':
      return typeof value.event === 'string' && value.event.trim() !== ''
        ? undefined
        : 'event trigger event must be a non-empty string'
    default:
      return 'trigger.kind must be daily, weekly, interval, or event'
  }
}

/**
 * Validate a memory task draft into a clean draft. Throws an Error whose
 * message names the offending field; the route reports it as a 400.
 * @param draft - caller-supplied task fields.
 * @returns the normalized draft.
 */
export function normalizeMemoryTaskDraft(draft: MemoryTaskDraftWire): Required<MemoryTaskDraftWire> {
  if (typeof draft !== 'object' || draft === null) throw new Error('memory task draft must be an object')
  const name = typeof draft.name === 'string' ? draft.name.trim() : ''
  if (name === '') throw new Error('memory task name is required')
  if (!MEMORY_TASK_KINDS.includes(draft.kind)) throw new Error('memory task kind must be perception, extract, or organize')
  const prompt = typeof draft.prompt === 'string' ? draft.prompt.trim() : ''
  if (prompt === '') throw new Error('memory task prompt is required')
  const triggerError = validateMemoryTaskTrigger(draft.trigger)
  if (triggerError !== undefined) throw new Error(triggerError)
  const rawDims = draft.dims ?? []
  const dims: number[] = []
  for (const dim of rawDims) {
    if (!Number.isInteger(dim) || dim < 1 || dim > PERCEPTION_DIM_COUNT) {
      throw new Error('memory task dims must be integers 1-9')
    }
    if (!dims.includes(dim)) dims.push(dim)
  }
  dims.sort((a, b) => a - b)
  const rawTypes = draft.types ?? []
  const types: string[] = []
  for (const type of rawTypes) {
    if (!(MEMORY_TASK_TYPES as readonly string[]).includes(type)) {
      throw new Error(`memory task types must be among ${MEMORY_TASK_TYPES.join(', ')}`)
    }
    if (!types.includes(type)) types.push(type)
  }
  if (draft.kind === 'perception' && dims.length === 0) {
    throw new Error('a perception memory task needs at least one dimension 1-9')
  }
  if (draft.kind !== 'perception' && types.length === 0) {
    throw new Error('an extract or organize memory task needs at least one memory type')
  }
  if ((draft.kind === 'perception' && types.length > 0) || (draft.kind !== 'perception' && dims.length > 0)) {
    throw new Error('perception tasks carry dims; extract/organize tasks carry memory types')
  }
  return {
    name,
    kind: draft.kind,
    dims,
    types,
    prompt,
    trigger: normalizeTrigger(draft.trigger),
    enabled: draft.enabled ?? true,
  }
}

/** Copy a validated trigger, trimming its event name. */
function normalizeTrigger(trigger: MemoryTaskTriggerWire): MemoryTaskTriggerWire {
  switch (trigger.kind) {
    case 'daily': return { kind: 'daily', time: trigger.time }
    case 'weekly': return { kind: 'weekly', weekday: trigger.weekday, time: trigger.time }
    case 'interval': return { kind: 'interval', minutes: trigger.minutes }
    case 'event': return { kind: 'event', event: trigger.event.trim() }
  }
}

/**
 * Clone one stored task with fresh nested arrays/objects.
 * @param task - task to copy.
 * @returns an independent copy.
 */
export function cloneMemoryTask(task: MemoryTaskWire): MemoryTaskWire {
  return {
    ...task,
    dims: [...task.dims],
    types: [...task.types],
    trigger: normalizeTrigger(task.trigger),
  }
}

/** Proactive-agent task description used to seed the default bound task ids. */
const PROACTIVE_TASK_NAMES: Readonly<Record<string, string>> = {
  '01': '记下我答应过别人/别人答应我的事',
  '02': '快到期时提醒我并帮我把下一步准备好',
  '03': '我发出去的事几天没回音就替我拟好温和催促',
  '04': '替我盯账单和到期日，自动扣费前先告诉我',
  '05': '我随手扔的链接和截图它自动归类存好',
  '06': '邮件聊天里约好的时间它帮我同步进日历',
  '07': '帮我检查日历撞车和连轴转，给出改期建议',
  '08': '开会前给我一份一分钟能读完的备料简报',
  '09': '部署或合并完成后替我跑验收，失败立刻叫我',
  '10': '常规来信替我预拟好回复，让我一眼过审就能发',
  '11': '替我盯航班和天气，出状况时找好替代方案',
  '12': '替我过滤关注的信源，只报与我相关的新变化',
  '13': '趁我睡觉深挖与我最近忙的事相关的新发现',
  '14': '每天早上给我一页今天要注意什么',
  '15': '替我盯着服务和磁盘，一切正常时不出声',
  '16': '出故障时替我查明原因，备好修复方案等我批准',
  '17': '替我查用量突增、备份新鲜度和密钥暴露，异常就叫我',
  '22': '我的长期目标停滞时温和推我一把，帮我把时间留出来',
  '23': '我熬夜赶工时别打扰我，事后给我摘要',
  '24': '我下达任务时先替我问清没明说的关键前提',
  '25': '路走不通时替我试低风险绕路，或带着备选来问我',
  '26': '我反复卡在同一报错时轻轻递一条能直接用的修复建议',
  A1: '我反复提同一件事时，它替我看出来并把提案备好',
  A2: '我几个关注点总一起出现时，它替我找出背后的规律',
  B1: '我一阵子没来时，它顺着我的主线把设计/优化/调研方案备好，等我回来拍板',
}

/** One proactive-agent task: id suffix, perception dims, trigger, and optional exact prompt. */
interface ProactiveTaskSeed {
  readonly suffix: string
  readonly dims: readonly number[]
  readonly trigger: MemoryTaskTriggerWire
  /** One-line schedule prompt shared with the legacy proactive schedule set. */
  readonly prompt?: string
}

const PROACTIVE_TASK_SEEDS: readonly ProactiveTaskSeed[] = [
  { suffix: '01', dims: [1], trigger: { kind: 'event', event: 'session-end' } },
  { suffix: '02', dims: [1], trigger: { kind: 'daily', time: '08:00' } },
  { suffix: '03', dims: [1, 8], trigger: { kind: 'daily', time: '09:00' } },
  { suffix: '04', dims: [1, 7], trigger: { kind: 'weekly', weekday: 7, time: '20:00' } },
  { suffix: '05', dims: [2], trigger: { kind: 'event', event: 'session-message' } },
  { suffix: '06', dims: [1, 8], trigger: { kind: 'event', event: 'mail-or-im' } },
  { suffix: '07', dims: [1, 8], trigger: { kind: 'daily', time: '18:00' } },
  { suffix: '08', dims: [1, 8], trigger: { kind: 'event', event: 'meeting-start' } },
  { suffix: '09', dims: [6], trigger: { kind: 'event', event: 'webhook' } },
  { suffix: '10', dims: [8], trigger: { kind: 'event', event: 'new-mail' } },
  { suffix: '11', dims: [7], trigger: { kind: 'event', event: 'travel-window' } },
  { suffix: '12', dims: [7], trigger: { kind: 'daily', time: '07:30' } },
  { suffix: '13', dims: [3, 7], trigger: { kind: 'daily', time: '02:00' } },
  {
    suffix: '14',
    dims: [1, 5],
    trigger: { kind: 'daily', time: '08:30' },
    prompt: '加载 proactive-agent 技能执行任务 14 晨间简报：先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做，产物落盘并按技能投递节处理。',
  },
  { suffix: '15', dims: [6], trigger: { kind: 'event', event: 'system-patrol' } },
  { suffix: '16', dims: [4, 6], trigger: { kind: 'event', event: 'patrol-threshold' } },
  { suffix: '17', dims: [6], trigger: { kind: 'daily', time: '21:00' } },
  { suffix: '22', dims: [1], trigger: { kind: 'weekly', weekday: 7, time: '19:00' } },
  { suffix: '23', dims: [5], trigger: { kind: 'event', event: 'late-night-focus' } },
  { suffix: '24', dims: [4], trigger: { kind: 'event', event: 'session-task' } },
  { suffix: '25', dims: [2, 4], trigger: { kind: 'event', event: 'tool-error' } },
  { suffix: '26', dims: [2, 6], trigger: { kind: 'event', event: 'workspace-block' } },
  {
    suffix: 'A1',
    dims: [2],
    trigger: { kind: 'daily', time: '21:30' },
    prompt: '加载 proactive-agent 技能执行任务 A1 重复提及发现：先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做，产物落盘并按技能投递节处理。',
  },
  {
    suffix: 'A2',
    dims: [3],
    trigger: { kind: 'weekly', weekday: 7, time: '20:30' },
    prompt: '加载 proactive-agent 技能执行任务 A2 共现规律发现：先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做，产物落盘并按技能投递节处理。',
  },
  {
    suffix: 'B1',
    dims: [1],
    trigger: { kind: 'daily', time: '03:00' },
    prompt: '加载 proactive-agent 技能执行 Idle Planner（B1）：先读 summary 防重，读主线与开放问题判有无高价值低危推进，有就做 1–2 件只读活产物入 proposals，没有 SLEEP。',
  },
]

/** One-line prompt for a proactive task without a schedule-specific prompt. */
function proactiveTaskPrompt(suffix: string, name: string): string {
  return `加载 proactive-agent 技能执行任务 ${suffix}（${name}）：先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做，产物落盘并按技能投递节处理。`
}

/**
 * The package-owned built-in memory task catalog: the 30-minute proactive
 * heartbeat, the 25 proactive-agent tasks, the memory extraction task, and the
 * daily memory guardian organizing task.
 */
export const BUILTIN_MEMORY_TASKS: readonly MemoryTaskWire[] = [
  {
    id: 'memory-guardian',
    name: '记忆守护（整理）',
    kind: 'organize',
    dims: [],
    types: [...MEMORY_TASK_TYPES],
    prompt: DEFAULT_MEMORY_GUARDIAN_PROMPT,
    trigger: { kind: 'daily', time: MEMORY_GUARDIAN_TIMING.daily.time.slice(0, 5) },
    enabled: true,
    builtin: true,
    createdAt: 0,
  },
  {
    id: 'memory-extract',
    name: '记忆抽取',
    kind: 'extract',
    dims: [],
    types: [...MEMORY_TASK_TYPES],
    prompt: [
      '你是本智能体的记忆抽取任务，本任务只产出带证据的候选，不直接写记忆。',
      '第一步：阅读 memory 技能，再按指引读取 references/extract.md，严格按该准则工作。',
      '从本智能体命名空间相关的近期会话轨迹中抽取五类记忆候选并附原文证据，交本智能体记忆守护会话合并。',
    ].join('\n'),
    trigger: { kind: 'daily', time: '03:30' },
    enabled: true,
    builtin: true,
    createdAt: 0,
  },
  {
    id: 'proactive-heartbeat',
    name: '主动感知心跳（30 分钟巡检）',
    kind: 'perception',
    dims: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    types: [],
    prompt: '加载 proactive-agent 技能执行 30 分钟巡检：按 summary 游标读增量做轻量巡检与事件兜底，做 90d 归档清理并写 summary；不跑定时任务，无异常不打扰。',
    trigger: { kind: 'interval', minutes: 30 },
    enabled: true,
    builtin: true,
    createdAt: 0,
  },
  ...PROACTIVE_TASK_SEEDS.map((seed): MemoryTaskWire => {
    const name = PROACTIVE_TASK_NAMES[seed.suffix]
    if (name === undefined) throw new Error(`bot-agent: missing proactive task name for ${seed.suffix}`)
    return {
      id: `proactive-${seed.suffix.toLowerCase()}`,
      name,
      kind: 'perception',
      dims: [...seed.dims],
      types: [],
      prompt: seed.prompt ?? proactiveTaskPrompt(seed.suffix, name),
      trigger: normalizeTrigger(seed.trigger),
      enabled: true,
      builtin: true,
      createdAt: 0,
    }
  }),
]

/** Built-in ids whose task is schedulable (event-triggered tasks create no automation). */
export function isSchedulableMemoryTask(task: Pick<MemoryTaskWire, 'trigger'>): boolean {
  return task.trigger.kind !== 'event'
}
