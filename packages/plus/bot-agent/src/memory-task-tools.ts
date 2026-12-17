/**
 * Model-facing memory task tools. Every tool in this module belongs to the
 * `memory-task` visibility group and starts hidden; the `memory-task` skill's
 * `sections` frontmatter binds that group to its reference files, so a session
 * sees the schemas only after it reads one of those references. The operations
 * delegate to the shared {@link MemoryTaskService} the HTTP routes also use.
 *
 * @module @sparkelf/dsh-bot-agent/memory-task-tools
 */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { MemoryTaskDraftWire, MemoryTaskTriggerWire } from './api.ts'
import type { MemoryTaskService } from './memory-task-service.ts'
import type { MemoryTask } from './storage.ts'

/** Visibility group shared by every memory-task model tool. */
export const MEMORY_TASK_TOOL_GROUP = 'memory-task'

/** Hidden-by-default declaration unlocked by the memory-task skill references. */
export const MEMORY_TASK_TOOL_DISCLOSURE = Object.freeze({
  default: 'hidden' as const,
  unlockBy: Object.freeze(['skill:memory-task']),
})

/** Dependencies the memory task tools need from the host plugin. */
export interface MemoryTaskToolDeps {
  /** Shared CRUD, copy, and market-install operations. */
  readonly service: MemoryTaskService
  /** Resolve one bot for the binding tool. */
  readonly getBot: (botId: string) => { readonly id: string; readonly memoryPolicy: { readonly proactive: boolean; readonly taskIds: readonly string[] } } | undefined
  /** Persist a bot's replacement task id list and reconcile its automations. */
  readonly setBotTaskIds: (botId: string, taskIds: string[]) => Promise<{ readonly botId: string; readonly taskIds: string[] }>
}

/** Flat trigger parameters shared by create and update. */
interface TriggerArgs {
  readonly triggerKind?: 'daily' | 'weekly' | 'interval' | 'event' | undefined
  readonly time?: string | undefined
  readonly weekday?: number | undefined
  readonly minutes?: number | undefined
  readonly event?: string | undefined
}

/** Build one trigger from flat tool arguments; undefined when none was supplied. */
function triggerFromArgs(args: TriggerArgs): MemoryTaskTriggerWire | undefined {
  switch (args.triggerKind) {
    case undefined: return undefined
    case 'daily': return { kind: 'daily', time: args.time ?? '' }
    case 'weekly': return { kind: 'weekly', weekday: args.weekday ?? 0, time: args.time ?? '' }
    case 'interval': return { kind: 'interval', minutes: args.minutes ?? 0 }
    case 'event': return { kind: 'event', event: args.event ?? '' }
  }
}

/** Project a stored task into its plain wire fields (no branded ids). */
function plainTask(task: MemoryTask) {
  return {
    id: String(task.id),
    name: task.name,
    kind: task.kind,
    dims: [...task.dims],
    types: [...task.types],
    prompt: task.prompt,
    trigger: task.trigger,
    enabled: task.enabled,
    builtin: task.builtin,
    ...task.installedFrom === undefined ? {} : { installedFrom: task.installedFrom },
    createdAt: task.createdAt,
    ...task.updatedAt === undefined ? {} : { updatedAt: task.updatedAt },
  }
}

/** Parameter schema shared by create and update for one memory task draft. */
const TASK_FIELD_PARAMS = {
  name: { type: 'string', description: '任务名称（非空）。' },
  kind: { type: 'string', enum: ['perception', 'extract', 'organize'], description: '任务类型：perception 主动感知观察、extract 记忆抽取、organize 整理。' },
  dims: { type: 'array', items: { type: 'number' }, description: 'perception 任务的感知维度（1–9，至少一个）。' },
  types: { type: 'array', items: { type: 'string' }, description: 'extract/organize 任务的记忆类型（preference、lesson、fact、episodic、sop，至少一个）。' },
  prompt: { type: 'string', description: '任务提示词（非空）；自动化任务把这段文本作为 prompt。' },
  triggerKind: { type: 'string', enum: ['daily', 'weekly', 'interval', 'event'], description: '触发类型：daily 每日、weekly 每周、interval 固定间隔分钟、event 事件。' },
  time: { type: 'string', description: 'daily/weekly 的墙钟时间，HH:MM（Asia/Shanghai）。' },
  weekday: { type: 'number', description: 'weekly 的 ISO 星期 1–7（周一=1）。' },
  minutes: { type: 'number', description: 'interval 的间隔分钟数（正整数）。' },
  event: { type: 'string', description: 'event 触发的事件名（非空）。' },
  enabled: { type: 'boolean', description: '任务级开关；关闭后仍保留绑定，但自动化暂停。' },
} as const

/** Render a task list for model consumption. */
function renderList(tasks: readonly ReturnType<typeof plainTask>[]): string {
  if (tasks.length === 0) return '没有匹配的记忆任务。'
  return tasks.map(task => {
    const source = task.builtin ? '内置' : task.installedFrom === undefined ? '本地' : `本地（安装自 ${task.installedFrom}）`
    return `- ${task.id}｜${task.name}｜${task.kind}｜${task.enabled ? '启用' : '停用'}｜${source}`
  }).join('\n')
}

/**
 * Register the memory-task model tools with hidden-by-default disclosure.
 * @param ctx - host context carrying the tool registry.
 * @param deps - shared service and bot-policy hooks.
 * @returns disposer removing every registered tool.
 */
export function registerMemoryTaskTools(ctx: Context, deps: MemoryTaskToolDeps): () => void {
  const disclosure = MEMORY_TASK_TOOL_DISCLOSURE
  const group = MEMORY_TASK_TOOL_GROUP
  const listTool = defineTool({
    name: 'memory_task_list',
    description: '列出记忆任务：内置目录任务、已安装到本地的副本和用户自建任务；可按 scope 与 kind 过滤。内置任务只读，绑定到智能体前需要先安装到本地。',
    parameters: {
      scope: { type: 'string', enum: ['all', 'builtin', 'local'], description: '过滤范围：all 全部、builtin 内置目录、local 本地任务（含安装副本与自建任务）。默认 all。' },
      kind: { type: 'string', enum: ['perception', 'extract', 'organize'], description: '按任务类型过滤。' },
    },
    group,
    disclosure,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          count: { type: 'number', required: true },
          tasks: { type: 'array', required: true, items: { type: 'json' } },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `${String(value.count)} 个记忆任务：\n${renderList(value.tasks as unknown as ReturnType<typeof plainTask>[])}` }],
    },
    isConcurrencySafe: () => true,
    execute: (args) => {
      const tasks = deps.service.list().filter(task => {
        if (args.scope === 'builtin' && !task.builtin) return false
        if (args.scope === 'local' && task.builtin) return false
        if (args.kind !== undefined && task.kind !== args.kind) return false
        return true
      })
      return Promise.resolve({ count: tasks.length, tasks: tasks.map(plainTask) })
    },
    presentCall: () => ({ card: 'generic', title: '列出记忆任务', kind: 'read' }),
  })

  const createTool = defineTool({
    name: 'memory_task_create',
    description: '新建一个本地用户记忆任务。perception 任务必须给至少一个维度（dims 1–9）且不带 types；extract/organize 任务必须给至少一种记忆类型且不带 dims。新建后需绑定到智能体的记忆策略才会运行。',
    parameters: {
      ...TASK_FIELD_PARAMS,
      name: { ...TASK_FIELD_PARAMS.name, required: true },
      kind: { ...TASK_FIELD_PARAMS.kind, required: true },
      prompt: { ...TASK_FIELD_PARAMS.prompt, required: true },
      triggerKind: { ...TASK_FIELD_PARAMS.triggerKind, required: true },
    },
    group,
    disclosure,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { task: { type: 'json', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: `已创建记忆任务：${JSON.stringify(value.task)}` }],
    },
    execute: async (args) => {
      const trigger = triggerFromArgs(args)
      if (trigger === undefined) throw new ToolArgsError(['triggerKind is required'])
      const body: MemoryTaskDraftWire = {
        name: args.name,
        kind: args.kind,
        prompt: args.prompt,
        trigger,
        ...(args.dims === undefined ? {} : { dims: args.dims }),
        ...(args.types === undefined ? {} : { types: args.types }),
        ...(args.enabled === undefined ? {} : { enabled: args.enabled }),
      }
      return { task: plainTask(await deps.service.create(body)) }
    },
    presentCall: args => ({ card: 'generic', title: '新建记忆任务', kind: 'edit', rawInput: args }),
  })

  const updateTool = defineTool({
    name: 'memory_task_update',
    description: '修改一个本地用户记忆任务；只提交要改的字段，未提交的字段保持原值。内置任务与已安装的内置副本按只读规则处理（内置任务不可改，可先安装到本地再改）。修改会和绑定该任务的智能体自动化同步。',
    parameters: {
      id: { type: 'string', required: true, description: '要修改的本地记忆任务 id。' },
      ...TASK_FIELD_PARAMS,
    },
    group,
    disclosure,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { task: { type: 'json', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: `已更新记忆任务：${JSON.stringify(value.task)}` }],
    },
    execute: async (args) => {
      const trigger = triggerFromArgs(args)
      const body: Record<string, unknown> = { id: args.id }
      for (const key of ['name', 'kind', 'dims', 'types', 'prompt', 'enabled'] as const) {
        if (args[key] !== undefined) body[key] = args[key]
      }
      if (trigger !== undefined) body.trigger = trigger
      return { task: plainTask(await deps.service.update(body)) }
    },
    presentCall: args => ({ card: 'generic', title: '修改记忆任务', kind: 'edit', rawInput: args }),
  })

  const deleteTool = defineTool({
    name: 'memory_task_delete',
    description: '删除一个本地用户记忆任务。删除会从所有智能体解绑该任务并删除其派生自动化任务；内置任务不可删除。',
    parameters: {
      id: { type: 'string', required: true, description: '要删除的本地记忆任务 id。' },
    },
    group,
    disclosure,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          id: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `已删除记忆任务 ${value.id}` }],
    },
    execute: async (args) => {
      await deps.service.remove(args.id)
      return { ok: true, id: args.id }
    },
    presentCall: args => ({ card: 'generic', title: '删除记忆任务', kind: 'delete', rawInput: args }),
  })

  const copyTool = defineTool({
    name: 'memory_task_copy',
    description: '复制一个记忆任务（内置或本地）为新的可编辑本地任务；新任务不继承原任务的绑定，安装来源标记也不会复制。',
    parameters: {
      id: { type: 'string', required: true, description: '要复制的记忆任务 id。' },
    },
    group,
    disclosure,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { task: { type: 'json', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: `已复制记忆任务：${JSON.stringify(value.task)}` }],
    },
    execute: async (args) => ({ task: plainTask(await deps.service.copy(args.id)) }),
    presentCall: args => ({ card: 'generic', title: '复制记忆任务', kind: 'edit', rawInput: args }),
  })

  const installTool = defineTool({
    name: 'memory_task_install',
    description: '把一个内置推荐（记忆任务市场）任务安装到本地：创建一个可编辑、可绑定到智能体记忆策略的本地副本。已安装过同一市场任务时返回已有副本（created=false）。',
    parameters: {
      id: { type: 'string', required: true, description: '内置市场任务的 id（如 memory-guardian、proactive-heartbeat、proactive-14）。' },
    },
    group,
    disclosure,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          task: { type: 'json', required: true },
          created: { type: 'boolean', required: true },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `${value.created ? '已安装' : '本地已有副本'}：${JSON.stringify(value.task)}`,
      }],
    },
    execute: async (args) => {
      const result = await deps.service.install(args.id)
      return { task: plainTask(result.task), created: result.created }
    },
    presentCall: args => ({ card: 'generic', title: '安装记忆任务到本地', kind: 'edit', rawInput: args }),
  })

  const bindTool = defineTool({
    name: 'memory_task_bind',
    description: '把已安装到本地的记忆任务绑定到智能体的记忆策略（Bot.memoryPolicy.taskIds）：add 加入、remove 移除，未列出的绑定保持不变。每次绑定会为该智能体同步对应的自动化任务；只能加入本地任务，内置任务需先用 memory_task_install 安装。',
    parameters: {
      botId: { type: 'string', required: true, description: '目标智能体（bot）id；内置超级助手是 bot-super。' },
      add: { type: 'array', items: { type: 'string' }, description: '要加入绑定列表的本地记忆任务 id。' },
      remove: { type: 'array', items: { type: 'string' }, description: '要移除绑定列表的记忆任务 id。' },
    },
    group,
    disclosure,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          botId: { type: 'string', required: true },
          taskIds: { type: 'array', required: true, items: { type: 'string' } },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `已更新智能体 ${value.botId} 的记忆策略：${value.taskIds.join('、') || '（空）'}` }],
    },
    execute: async (args) => {
      const bot = deps.getBot(args.botId)
      if (bot === undefined) throw new ToolArgsError([`unknown bot '${args.botId}'`])
      const tasks = deps.service.list()
      const byId = new Map<string, MemoryTask>(tasks.map(task => [String(task.id), task]))
      const add = args.add ?? []
      const remove = new Set(args.remove ?? [])
      for (const id of add) {
        const task = byId.get(id)
        if (task === undefined) throw new ToolArgsError([`unknown memory task '${id}'`])
        if (task.builtin) throw new ToolArgsError([`memory task '${id}' is built-in; install it locally with memory_task_install before binding`])
      }
      const next: string[] = []
      for (const id of bot.memoryPolicy.taskIds) {
        if (!remove.has(id) && !next.includes(id)) next.push(id)
      }
      for (const id of add) {
        if (!next.includes(id)) next.push(id)
      }
      return await deps.setBotTaskIds(args.botId, next)
    },
    presentCall: args => ({ card: 'generic', title: '绑定记忆任务到智能体', kind: 'edit', rawInput: args }),
  })

  const disposers = [
    ctx.tools.register(listTool),
    ctx.tools.register(createTool),
    ctx.tools.register(updateTool),
    ctx.tools.register(deleteTool),
    ctx.tools.register(copyTool),
    ctx.tools.register(installTool),
    ctx.tools.register(bindTool),
  ]
  return () => { for (const dispose of disposers) dispose() }
}
