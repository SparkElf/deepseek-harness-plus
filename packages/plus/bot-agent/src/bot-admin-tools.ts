/**
 * Model-facing bot management tools: list, create, update, and delete bots.
 * Every tool in this module belongs to the `bot-admin` visibility group and
 * starts hidden; the `agent-authoring` skill's `sections` frontmatter binds that
 * group to its tools reference, so a session sees the schemas only after it
 * reads that reference. The operations delegate to the shared {@link BotCrud}
 * the HTTP routes also use.
 *
 * @module @sparkelf/dsh-bot-agent/bot-admin-tools
 */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { BotWire } from './api.ts'
import type { BotCrud } from './bot-crud.ts'
import type { Bot } from './storage.ts'

/** Visibility group shared by every bot-admin model tool. */
export const BOT_ADMIN_TOOL_GROUP = 'bot-admin'

/** Hidden-by-default declaration unlocked by the agent-authoring skill reference. */
export const BOT_ADMIN_TOOL_DISCLOSURE = Object.freeze({
  default: 'hidden' as const,
  unlockBy: Object.freeze(['skill:agent-authoring']),
})

/** Project a stored bot into its plain wire record (no branded ids). */
function plainBot(bot: Bot) {
  return {
    id: String(bot.id),
    name: bot.name,
    avatar: bot.avatar,
    preset: { ...bot.preset },
    selfProfile: { ...bot.selfProfile },
    summary: bot.summary,
    kbScope: { mode: bot.kbScope.mode, paths: [...bot.kbScope.paths] },
    skillPolicy: { mode: bot.skillPolicy.mode, list: [...bot.skillPolicy.list] },
    toolPolicy: { mode: bot.toolPolicy.mode, list: [...bot.toolPolicy.list] },
    createdAt: bot.createdAt,
    builtin: bot.builtin,
    hidden: bot.hidden,
    ...bot.templateId === undefined ? {} : { templateId: bot.templateId },
    memoryPolicy: { proactive: bot.memoryPolicy.proactive, taskIds: [...bot.memoryPolicy.taskIds] },
  }
}

/** Render a bot list for model consumption. */
function renderList(bots: readonly BotWire[]): string {
  if (bots.length === 0) return '没有智能体。'
  return bots.map(bot => JSON.stringify(bot)).join('\n')
}

const PRESET_PARAM = {
  type: 'object',
  additionalProperties: false,
  description: '人设四段；省略的段为空字符串。',
  properties: {
    identity: { type: 'string', description: '身份：这个智能体是谁。' },
    duties: { type: 'string', description: '职责：它负责什么。' },
    workStyle: { type: 'string', description: '工作方式。' },
    replyStyle: { type: 'string', description: '回复风格。' },
  },
} as const

const SELF_PROFILE_PARAM = {
  type: 'object',
  additionalProperties: false,
  description: '自身画像六栏位；提供时是整份对象，省略的栏位按空字符串处理。',
  properties: {
    address: { type: 'string', description: '称呼用户。' },
    replyStyle: { type: 'string', description: '回复风格。' },
    verbosity: { type: 'string', description: '详略。' },
    taboos: { type: 'string', description: '禁忌。' },
    habits: { type: 'string', description: '习惯。' },
    notes: { type: 'string', description: '备注。' },
  },
} as const

const KB_SCOPE_PARAM = {
  type: 'object',
  additionalProperties: false,
  description: '知识库范围；省略时 mode 为 all、paths 为空数组。',
  properties: {
    mode: { type: 'string', enum: ['all', 'include', 'exclude'], description: 'all 不限制；include 只允许 paths；exclude 排除 paths。' },
    paths: { type: 'array', items: { type: 'string' }, description: '知识库视图相对路径前缀。' },
  },
} as const

const POLICY_PARAM = {
  type: 'object',
  additionalProperties: false,
  description: '工具或技能范围；省略时 mode 为 all、list 为空数组。',
  properties: {
    mode: { type: 'string', enum: ['all', 'allow', 'deny'], description: 'all 全部；allow 白名单；deny 黑名单。' },
    list: { type: 'array', items: { type: 'string' }, description: '白名单或黑名单里的工具/技能名。' },
  },
} as const

const MEMORY_POLICY_PARAM = {
  type: 'object',
  additionalProperties: false,
  description: '每智能体记忆策略：proactive 主动能力开关与绑定记忆任务 id 列表；省略时保留原值（新建用默认策略）。',
  properties: {
    proactive: { type: 'boolean', description: '主动感知能力的开关。' },
    taskIds: { type: 'array', items: { type: 'string' }, description: '绑定的记忆任务 id。' },
  },
} as const

/** Editable draft parameters shared by create and update. */
const DRAFT_PARAMS = {
  summary: { type: 'string', description: '一句话简介：卡片副标题、@ 候选描述与未命名派单的路由匹配。' },
  preset: PRESET_PARAM,
  selfProfile: SELF_PROFILE_PARAM,
  kbScope: KB_SCOPE_PARAM,
  skillPolicy: POLICY_PARAM,
  toolPolicy: POLICY_PARAM,
  templateId: { type: 'string', description: '来源模板 id（仅记录来源）。' },
  memoryPolicy: MEMORY_POLICY_PARAM,
} as const

/** Build the draft body from tool arguments, omitting undefined fields. */
function draftBody(args: Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  for (const key of ['name', 'avatar', 'summary', 'preset', 'selfProfile', 'kbScope', 'skillPolicy', 'toolPolicy', 'templateId', 'memoryPolicy'] as const) {
    if (args[key] !== undefined) body[key] = args[key]
  }
  return body
}

/**
 * Register the bot-admin model tools with hidden-by-default disclosure.
 * @param ctx - host context carrying the tool registry.
 * @param crud - shared bot management operations.
 * @returns disposer removing every registered tool.
 */
export function registerBotAdminTools(ctx: Context, crud: BotCrud): () => void {
  const group = BOT_ADMIN_TOOL_GROUP
  const disclosure = BOT_ADMIN_TOOL_DISCLOSURE
  const listTool = defineTool({
    name: 'bot_list',
    description: '列出所有智能体（bot）的完整记录：编号、名字、头像、人设、简介、自身画像、知识库/工具/技能范围与记忆策略。修改或删除前先调用它读取现有记录，把要保留的字段整份传回 bot_update。',
    parameters: {},
    group,
    disclosure,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          count: { type: 'number', required: true },
          bots: { type: 'array', required: true, items: { type: 'json' } },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `${String(value.count)} 个智能体：\n${renderList(value.bots as unknown as BotWire[])}`,
      }],
    },
    isConcurrencySafe: () => true,
    execute: () => {
      const bots = crud.list().map(plainBot)
      return Promise.resolve({ count: bots.length, bots })
    },
    presentCall: () => ({ card: 'generic', title: '列出智能体', kind: 'read' }),
  })

  const createTool = defineTool({
    name: 'bot_create',
    description: '新建一个自定义智能体（bot），同时注册同编号的会话预设，并为其补建记忆策略自动化。name 必填；avatar 缺省为 super。返回完整记录；改动只对之后新建的会话生效。',
    parameters: {
      name: { type: 'string', required: true, description: '智能体名字（非空）。' },
      avatar: { type: 'string', description: '头像目录的键（如 super、spark、robot、prism）；省略为 super。' },
      ...DRAFT_PARAMS,
    },
    group,
    disclosure,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { bot: { type: 'json', required: true } },
      },
      render: (_args, value) => {
        const bot = value.bot as unknown as BotWire
        return [{ type: 'text', text: `已创建智能体 ${bot.id}（${bot.name}）：${JSON.stringify(bot)}` }]
      },
    },
    execute: async (args) => {
      const body = { ...draftBody(args), avatar: args.avatar ?? 'super' }
      return { bot: plainBot(await crud.create(body)) }
    },
    presentCall: args => ({ card: 'generic', title: '新建智能体', kind: 'edit', rawInput: args }),
  })

  const updateTool = defineTool({
    name: 'bot_update',
    description: '整份更新一个智能体的可编辑字段（与 HTTP update 接口同一校验）。先用 bot_list 读取原记录：name 和 avatar 必填；省略 preset、kbScope、skillPolicy、toolPolicy 会回落默认值（人设清空、权限变为全部允许），只有 summary、selfProfile、memoryPolicy 省略时保留原值。id、createdAt、builtin、hidden 不可改；内置智能体可以改配置。改动只对之后新建的会话生效。',
    parameters: {
      id: { type: 'string', required: true, description: '要修改的智能体编号。' },
      name: { type: 'string', required: true, description: '智能体名字（非空）；整份更新必填，回传读取到的名字。' },
      avatar: { type: 'string', required: true, description: '头像目录键；整份更新必填，回传读取到的头像。' },
      ...DRAFT_PARAMS,
    },
    group,
    disclosure,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { bot: { type: 'json', required: true } },
      },
      render: (_args, value) => {
        const bot = value.bot as unknown as BotWire
        return [{ type: 'text', text: `已更新智能体 ${bot.id}（${bot.name}）：${JSON.stringify(bot)}` }]
      },
    },
    execute: async (args) => {
      const body = { ...draftBody(args), id: args.id }
      return { bot: plainBot(await crud.update(body)) }
    },
    presentCall: args => ({ card: 'generic', title: '修改智能体', kind: 'edit', rawInput: args }),
  })

  const deleteTool = defineTool({
    name: 'bot_delete',
    description: '删除一个自定义智能体并注销它的会话预设；内置智能体（如 bot-super）不能删除。已有会话与记忆目录保留。',
    parameters: {
      id: { type: 'string', required: true, description: '要删除的智能体编号。' },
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
      render: (_args, value) => [{ type: 'text', text: `已删除智能体 ${value.id}` }],
    },
    execute: async (args) => {
      await crud.remove({ id: args.id })
      return { ok: true, id: args.id }
    },
    presentCall: args => ({ card: 'generic', title: '删除智能体', kind: 'delete', rawInput: args }),
  })

  const disposers = [
    ctx.tools.register(listTool),
    ctx.tools.register(createTool),
    ctx.tools.register(updateTool),
    ctx.tools.register(deleteTool),
  ]
  return () => { for (const dispose of disposers) dispose() }
}
