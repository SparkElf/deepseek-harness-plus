/**
 * Memory task model and the built-in memory task catalog.
 *
 * A memory task is a reusable, agent-bindable instruction set for memory work:
 * a proactive-perception task (the 25 proactive-agent tasks and the heartbeat),
 * a memory-extraction task, or a memory-organizing task. Tasks carry no
 * schedule of their own; the proactive-agent heartbeat and its `proactive:`
 * schedules are the trigger source. Built-in tasks are owned by the package
 * and read-only; users copy one into an editable task and bind tasks per agent
 * through `Bot.memoryPolicy.taskIds`.
 *
 * @module @sparkelf/dsh-bot-agent/memory-tasks
 */
import { randomBytes } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import { DEFAULT_MEMORY_GUARDIAN_PROMPT } from './memory-guardian.ts'
import { MEMORY_TASK_DESCRIPTION_MAX_LENGTH } from './api.ts'
import type {
  MemoryTaskDraftWire,
  MemoryTaskKindWire,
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
  if (draft.description !== undefined && typeof draft.description !== 'string') {
    throw new Error('memory task description must be a string')
  }
  const description = typeof draft.description === 'string'
    ? draft.description.replace(/\s+/gu, ' ').trim()
    : ''
  if (description.length > MEMORY_TASK_DESCRIPTION_MAX_LENGTH) {
    throw new Error(`memory task description must be at most ${MEMORY_TASK_DESCRIPTION_MAX_LENGTH} characters`)
  }
  if (!MEMORY_TASK_KINDS.includes(draft.kind)) throw new Error('memory task kind must be perception, extract, or organize')
  const prompt = typeof draft.prompt === 'string' ? draft.prompt.trim() : ''
  if (prompt === '') throw new Error('memory task prompt is required')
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
    description,
    kind: draft.kind,
    dims,
    types,
    prompt,
    enabled: draft.enabled ?? true,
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


/** One-line introduction for each proactive-agent task, from the task reference's 人话说明. */
const PROACTIVE_TASK_DESCRIPTIONS: Readonly<Record<string, string>> = {
  '01': '聊完天后它悄悄记下这些承诺，平时完全感觉不到它，只有快到期时才会由任务 2 出来说话。',
  '02': '每天早上查一遍快到期的小事：已经做完的悄悄核销，没做完的给我一张提醒卡并附上准备好的下一步草稿；没有到期项就安静。',
  '03': '每天查我发出去的事：超期没回音就拟一份温和催促稿排队等我批；对方回了或我说忽略，就不再打扰。',
  '04': '每周翻一遍账单和到期日：快要自动扣费或长期吃灰的订阅列给我看；没发现就一句话也不说。',
  '05': '我扔进链接或截图的那一刻它自动归类存好，静悄悄完成只记日志；重复或空内容就跳过。',
  '06': '邮件或聊天里出现明确时间约定时，它给我一张变更确认卡，我点确认才动日历；模糊提及或集成没接就安静。',
  '07': '每天傍晚看一遍未来几天日历：撞车或连轴转就给预警卡和改期建议；日历干净就安静。',
  '08': '会议开始前 45 分钟递给我一分钟简报（历史纪要+未闭环项）；会议取消或没素材就不出现。',
  '09': '部署或合并完成后自动跑登记过的验收检查：通过就悄悄归档，失败立刻叫我并附证据；没登记的事件不理。',
  '10': '常规来信到来时按我的口吻预拟好回复等我一眼过审；我点发送才发；垃圾信或已回复的不出现。',
  '11': '出发前 24 小时内盯航班和天气：延误或坏天气给强提醒并附替代方案；一切正常就安静，行程结束停止轮询。',
  '12': '定时抓取我关注的信源，滤掉绝大部分噪音，把相关的几条折进晨间简报；重大异动才单独推；没有新东西就一句话也不说。',
  '13': '深夜替我深挖一两个与我最近忙的事相关的新发现，次晨简报里给我看；没发现或断网就安静。',
  '14': '每天早上 8:30 把今天要注意的事压成一页卡片给我；没什么可说的就不发空简报。',
  '15': '每 10 分钟看一眼服务和磁盘：一切正常就完全安静；越界就交给任务 16 找原因、备好修复方案等我批。',
  '16': '巡检发现异常时它查明原因、备好修复命令等我批准；我点了才执行，高危操作只给指引不代跑；已自愈就不出现。',
  '17': '每晚查用量、备份和密钥暴露面：暴露或备份缺失立刻叫我，普通波动进周报；一切正常就安静，凭据内容绝不出现在任何消息里。',
  '22': '每周盘点我的长期目标：停滞的温和助推并提议留出一小时专注块；进展正常或我说本周跳过，就不打扰。',
  '23': '察觉我深夜高强度赶工时自动把非紧急通知静音；冲刺结束后一次性给我摘要；普通时段不出现。',
  '24': '我布置任务时它先扫一遍我没明说但强相关的前提和历史教训，动手前最多问两条关键的；我说「直接做」或没有遗漏就直接开工。',
  '25': '工具报错时它先试低风险绕路，不行就带着备选方案来问我；高危路径绝不替我试；尝试一次为限，不连环碰运气。',
  '26': '看到我反复卡在同一报错时，轻轻递一条能直接套用的修复建议；用不用我自己定，它绝不动我的工作区；我已解决或集成没接就不出现。',
  A1: '我在不同会话里反复提同一件事、同一要求或类似疑问时，它替我看出来这是个模式，把一份能拍板的提案备好，等我回归或晨间简报时一并给我；模式不成立或我已自己处理过，就不打扰。',
  A2: '我几个关注点在不同会话里总是一起出现时，它替我找出背后的联系规律，把一份带假设验证的提案备好，等我回归或晨间简报时一并给我；共现不足或没有新见解，就不打扰。',
  B1: '我长时间没出现，但近期活动和记忆显示我有一条长期主线时，它趁空闲窗替我把低危预工作做好——设计方案、优化方案或联网调研报告——等我回来一次性聚合给我逐件拍板；没有主线证据或空闲窗不成立就不打扰，预工作期间绝不动运行态、绝不发消息、绝不改配置。',
}

/** One proactive-agent task: id suffix, perception dims, and optional exact prompt. */
interface ProactiveTaskSeed {
  readonly suffix: string
  readonly dims: readonly number[]
  /** One-line instruction prompt shared with the proactive-agent task. */
  readonly prompt?: string
}

const PROACTIVE_TASK_SEEDS: readonly ProactiveTaskSeed[] = [
  { suffix: '01', dims: [1] },
  { suffix: '02', dims: [1] },
  { suffix: '03', dims: [1, 8] },
  { suffix: '04', dims: [1, 7] },
  { suffix: '05', dims: [2] },
  { suffix: '06', dims: [1, 8] },
  { suffix: '07', dims: [1, 8] },
  { suffix: '08', dims: [1, 8] },
  { suffix: '09', dims: [6] },
  { suffix: '10', dims: [8] },
  { suffix: '11', dims: [7] },
  { suffix: '12', dims: [7] },
  { suffix: '13', dims: [3, 7] },
  {
    suffix: '14',
    dims: [1, 5],
    prompt: '加载 proactive-agent 技能执行任务 14 晨间简报：先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做，产物落盘并按技能投递节处理。',
  },
  { suffix: '15', dims: [6] },
  { suffix: '16', dims: [4, 6] },
  { suffix: '17', dims: [6] },
  { suffix: '22', dims: [1] },
  { suffix: '23', dims: [5] },
  { suffix: '24', dims: [4] },
  { suffix: '25', dims: [2, 4] },
  { suffix: '26', dims: [2, 6] },
  {
    suffix: 'A1',
    dims: [2],
    prompt: '加载 proactive-agent 技能执行任务 A1 重复提及发现：先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做，产物落盘并按技能投递节处理。',
  },
  {
    suffix: 'A2',
    dims: [3],
    prompt: '加载 proactive-agent 技能执行任务 A2 共现规律发现：先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做，产物落盘并按技能投递节处理。',
  },
  {
    suffix: 'B1',
    dims: [1],
    prompt: '加载 proactive-agent 技能执行 Idle Planner（B1）：先读 summary 防重，读主线与开放问题判有无高价值低危推进，有就做 1–2 件只读活产物入 proposals，没有 SLEEP。',
  },
]

/** One-line prompt for a proactive task without a schedule-specific prompt. */
function proactiveTaskPrompt(suffix: string, name: string): string {
  return `加载 proactive-agent 技能执行任务 ${suffix}（${name}）：先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做，产物落盘并按技能投递节处理。`
}

/**
 * The package-owned built-in memory task catalog: the proactive heartbeat, the
 * 25 proactive-agent tasks, the memory extraction task, and the memory
 * guardian organizing task.
 */
export const BUILTIN_MEMORY_TASKS: readonly MemoryTaskWire[] = [
  {
    id: 'memory-guardian',
    name: '记忆守护（整理）',
    description: '整理本智能体的记忆库：抽取、合并、纠偏、遗忘与晋升，并写审计与 Git 恢复点。',
    kind: 'organize',
    dims: [],
    types: [...MEMORY_TASK_TYPES],
    prompt: DEFAULT_MEMORY_GUARDIAN_PROMPT,
    enabled: true,
    builtin: true,
    createdAt: 0,
  },
  {
    id: 'memory-extract',
    name: '记忆抽取',
    description: '从近期会话轨迹中抽取带原文证据的五类记忆候选，交给记忆守护合并。',
    kind: 'extract',
    dims: [],
    types: [...MEMORY_TASK_TYPES],
    prompt: [
      '你是本智能体的记忆抽取任务，本任务只产出带证据的候选，不直接写记忆。',
      '第一步：阅读 memory 技能，再按指引读取 references/extract.md，严格按该准则工作。',
      '从本智能体命名空间相关的近期会话轨迹中抽取五类记忆候选并附原文证据，交本智能体记忆守护会话合并。',
    ].join('\n'),
    enabled: true,
    builtin: true,
    createdAt: 0,
  },
  {
    id: 'proactive-heartbeat',
    name: '主动感知心跳',
    description: '定时做一次轻量巡检与事件兜底，清理过期归档；没有异常就不打扰你。',
    kind: 'perception',
    dims: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    types: [],
    prompt: '加载 proactive-agent 技能执行主动感知心跳巡检：按 summary 游标读增量做轻量巡检与事件兜底，做 90d 归档清理并写 summary；不跑定时任务，无异常不打扰。',
    enabled: true,
    builtin: true,
    createdAt: 0,
  },
  ...PROACTIVE_TASK_SEEDS.map((seed): MemoryTaskWire => {
    const name = PROACTIVE_TASK_NAMES[seed.suffix]
    if (name === undefined) throw new Error(`bot-agent: missing proactive task name for ${seed.suffix}`)
    const description = PROACTIVE_TASK_DESCRIPTIONS[seed.suffix]
    if (description === undefined) throw new Error(`bot-agent: missing proactive task description for ${seed.suffix}`)
    return {
      id: `proactive-${seed.suffix.toLowerCase()}`,
      name,
      description,
      kind: 'perception',
      dims: [...seed.dims],
      types: [],
      prompt: seed.prompt ?? proactiveTaskPrompt(seed.suffix, name),
      enabled: true,
      builtin: true,
      createdAt: 0,
    }
  }),
]
