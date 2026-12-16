/**
 * The bot self-profile tools: read and update the serving settings a bot
 * accumulates about its user (address, reply style, detail, taboos, habits,
 * notes). The profile persists on the bot entity and injects into every new
 * session's persona prefix; a live session keeps the profile it composed from.
 * Both tools resolve the calling agent's bot from the Session header's direct
 * `agentId` binding, falling back to the composed preset for older sessions, so
 * they answer only inside a session bound to a bot, and a bot's toolPolicy masks
 * them like any inherited tool.
 * @module @sparkelf/dsh-bot-agent/self-profile
 */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
// Type-only: pull the `ctx.agentPresets` service merge for the composed-preset read.
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import { SELF_PROFILE_FIELDS, selfProfileSection } from './presets.ts'
import type { Bot } from './storage.ts'

/** Dependencies the host supplies: bot lookup and the durable profile write. */
export interface SelfProfileDeps {
  /** Resolves a composed preset id to its stored bot. */
  lookupBot: (presetId: string) => Bot | undefined
  /** Persists the profile on the bot and refreshes its preset registration. */
  saveProfile: (bot: Bot, selfProfile: Bot['selfProfile']) => Promise<void>
}

/**
 * Resolve the bot the calling agent runs, refusing callers outside a bot session.
 * @param ctx - host context carrying the preset registry.
 * @param lookupBot - the host's preset-to-bot lookup.
 * @param exec - the accepted tool execution.
 * @returns the calling agent's bot.
 * @throws ToolContextUnavailableError when the call owns no agent or no bot.
 */
function resolveBot(ctx: Context, lookupBot: SelfProfileDeps['lookupBot'], exec: ToolRunContext): Bot {
  if (exec.agent === undefined) {
    throw new ToolContextUnavailableError('the self-profile tools require an owning agent session')
  }
  const botId = exec.agent.session.header.agentId ?? ctx.agentPresets.composedPreset(exec.agent.ctx)
  const bot = botId === undefined ? undefined : lookupBot(botId)
  if (bot === undefined) {
    throw new ToolContextUnavailableError('this session is not bound to an agent (bot); only a bot has a self-profile')
  }
  return bot
}

/**
 * Register `bot_self_profile_get` and `bot_self_profile_update` on the plugin scope.
 * @param ctx - host context carrying the tool and preset registries.
 * @param deps - bot lookup and the durable profile write.
 * @returns the disposer removing both registrations.
 */
export function registerSelfProfileTools(ctx: Context, deps: SelfProfileDeps): () => void {
  const getTool = defineTool({
    name: 'bot_self_profile_get',
    description: '读取当前智能体（bot）的自身画像：称呼用户、回复风格、详略、禁忌、习惯、备注。画像随每次新会话注入系统提示；回答用户前可先读取它，与 memory_search 召回的偏好一起决定回复方式。仅在绑定了智能体的会话中可用。',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          botId: { type: 'string', required: true },
          name: { type: 'string', required: true },
          selfProfile: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              address: { type: 'string', required: true },
              replyStyle: { type: 'string', required: true },
              verbosity: { type: 'string', required: true },
              taboos: { type: 'string', required: true },
              habits: { type: 'string', required: true },
              notes: { type: 'string', required: true },
            },
          },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `自身画像（${value.name}）：\n${selfProfileSection(value.selfProfile) || '（尚未设置）'}`,
      }],
    },
    isConcurrencySafe: () => true,
    execute: (_args, exec) => {
      const bot = resolveBot(ctx, deps.lookupBot, exec)
      return Promise.resolve({ botId: bot.id, name: bot.name, selfProfile: { ...bot.selfProfile } })
    },
    presentCall: () => ({ card: 'generic', title: '读取自身画像', kind: 'read' }),
  })

  const updateTool = defineTool({
    name: 'bot_self_profile_update',
    description: '更新当前智能体（bot）的自身画像。只提交需要修改的字段（至少一个），空字符串清除该设定；reason 必填，写明依据（用户的哪句原话或哪条记忆）。画像持久保存并注入之后的新会话，当前会话保持创建时的画像。用户最新的明确纠正优先于既有画像与旧记忆；沉淀稳定偏好时配合 memory_record 一起使用。仅在绑定了智能体的会话中可用。',
    parameters: {
      address: { type: 'string', description: '称呼用户：你如何称呼用户（如「老板」「李老师」）。' },
      replyStyle: { type: 'string', description: '回复风格：语气与格式的稳定设定（如「轻松口语、少用列表」）。' },
      verbosity: { type: 'string', description: '详略：回复的详细程度（如「结论先行，默认三句以内」）。' },
      taboos: { type: 'string', description: '禁忌：用户明确禁止的话题或行为。' },
      habits: { type: 'string', description: '习惯：用户的作息、流程等稳定习惯。' },
      notes: { type: 'string', description: '备注：其他需要长期记住的设定。' },
      reason: { type: 'string', required: true, description: '本次更新的依据：用户的哪句原话或哪条记忆要求了这个变化。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          botId: { type: 'string', required: true },
          name: { type: 'string', required: true },
          selfProfile: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              address: { type: 'string', required: true },
              replyStyle: { type: 'string', required: true },
              verbosity: { type: 'string', required: true },
              taboos: { type: 'string', required: true },
              habits: { type: 'string', required: true },
              notes: { type: 'string', required: true },
            },
          },
          updatedFields: { type: 'array', required: true, items: { type: 'string' } },
          reason: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `已更新自身画像（${value.updatedFields.join('、')}），依据：${value.reason}\n${selfProfileSection(value.selfProfile)}`,
      }],
    },
    execute: async (args, exec) => {
      const bot = resolveBot(ctx, deps.lookupBot, exec)
      const reason = args.reason.trim()
      if (reason === '') throw new ToolArgsError(['reason must name the user correction or memory behind this update'])
      const provided: Partial<Bot['selfProfile']> = {}
      for (const [field] of SELF_PROFILE_FIELDS) {
        const value = args[field]
        if (value !== undefined) provided[field] = value.trim()
      }
      const updatedFields = SELF_PROFILE_FIELDS.filter(([field]) => provided[field] !== undefined).map(([field]) => field)
      if (updatedFields.length === 0) throw new ToolArgsError(['provide at least one profile field to update'])
      const selfProfile = { ...bot.selfProfile, ...provided }
      await deps.saveProfile(bot, selfProfile)
      return { botId: bot.id, name: bot.name, selfProfile, updatedFields, reason }
    },
    presentCall: args => ({ card: 'generic', title: '更新自身画像', kind: 'edit', rawInput: args }),
  })

  const disposers = [ctx.tools.register(getTool), ctx.tools.register(updateTool)]
  return () => { for (const dispose of disposers) dispose() }
}
