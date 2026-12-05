/**
 * The built-in super assistant: the one bot a deployment always carries.
 *
 * It is seeded once, cannot be deleted, and stays configurable. Its persona
 * keeps the deployment's base coding-agent prompt so an unconfigured session
 * behaves like the default; the general-assistant scope is full knowledge,
 * skills, and tools. P0 marks it `builtin`; excluding it from subagent routing
 * is later work.
 * @module @sparkelf/dsh-bot-agent/builtin
 */
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Bot, BotId } from './storage.ts'

/** Stable id of the built-in bot; also its agent preset id. */
export const BUILTIN_BOT_ID = 'bot-super'

/** Avatar catalog key the built-in renders. */
export const BUILTIN_AVATAR = 'super'

/**
 * The seed record for the built-in super assistant.
 * @param now - creation instant, epoch milliseconds.
 * @returns the built-in bot, marked `builtin`.
 */
export function builtinBot(now: number): Bot {
  return {
    id: brandString<BotId>(BUILTIN_BOT_ID),
    name: '超级助手',
    avatar: BUILTIN_AVATAR,
    preset: {
      identity: 'You are a coding agent powered by the {{model}} model.',
      duties: '',
      workStyle: '',
      replyStyle: '',
    },
    retrievalSummary: '通用主助手',
    kbScope: { mode: 'all', paths: [] },
    skillPolicy: { mode: 'all', list: [] },
    toolPolicy: { mode: 'all', list: [] },
    createdAt: now,
    builtin: true,
  }
}
