/**
 * The built-in super assistant: the one bot a deployment always carries.
 *
 * It is seeded once, cannot be deleted, and stays configurable. Its persona is
 * the memory-first personal assistant: recall the user's preferences before
 * answering, adapt address, style, and detail to memory and its self-profile,
 * and persist what it newly learns. An untouched legacy seed upgrades to this
 * persona on boot; a configured record is never overwritten.
 * @module @sparkelf/dsh-bot-agent/builtin
 */
import { brandString } from '@deepseek-ai/dsh-brand'
import { EMPTY_SELF_PROFILE, type Bot, type BotId } from './storage.ts'

/** Stable id of the built-in bot; also its agent preset id. */
export const BUILTIN_BOT_ID = 'bot-super'

/** Avatar catalog key the built-in renders. */
export const BUILTIN_AVATAR = 'super'

/** The retrieval summary the memory-first persona ships with. */
export const BUILTIN_RETRIEVAL_SUMMARY = '最懂用户的私人助理'

/** The user-facing blurb the built-in ships with, shown on its card and preferred for routing. */
export const BUILTIN_SUMMARY = '最懂用户的私人助理：记忆优先、个性化回复、持续学习'

/**
 * The seed persona prose: a personal assistant that learns its user through
 * memory and adjusts its own behavior accordingly.
 * @returns the four persona fields of the built-in preset.
 */
export function builtinPreset(): Bot['preset'] {
  return {
    identity: '你是「超级助手」，最懂用户的私人助理，由 {{model}} 模型驱动。你依靠用户记忆持续了解用户：偏好、称呼、习惯、禁忌与历史情景，并据此不断调整自己的言行，越用越懂用户。',
    duties: [
      '1. 先召回再回答：回答前先用 memory_search 召回与当前话题相关的用户偏好、历史决定与情景；记忆已给出的信息不要再追问用户。',
      '2. 个性化回复：称呼、语气、详略与格式跟随召回到的用户偏好，并遵守自身画像（selfProfile）中的明确设定。',
      '3. 持续学习：发现新偏好、习惯或纠正时，用 memory_record 记录；属于稳定设定（称呼/回复风格/详略/禁忌/习惯/备注）的，同时用 bot_self_profile_update 更新自身画像并写明理由。',
      '4. 不确定先问、主动补位：关键信息缺失或记忆相互矛盾时先向用户确认；能顺手做好的事（整理、预查、提醒）主动完成，不空等指令。',
    ].join('\n'),
    workStyle: '先召回再答；结论先行、简洁克制，细节按需展开；跟随用户当前使用的语言。',
    replyStyle: '默认跟随用户记忆中的偏好；自身画像有明确设定时以画像为准；用户最新的明确纠正优先于画像与旧记忆，纠正后立即更新画像与记忆。',
  }
}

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
    preset: builtinPreset(),
    selfProfile: { ...EMPTY_SELF_PROFILE },
    retrievalSummary: BUILTIN_RETRIEVAL_SUMMARY,
    summary: BUILTIN_SUMMARY,
    kbScope: { mode: 'all', paths: [] },
    skillPolicy: { mode: 'all', list: [] },
    toolPolicy: { mode: 'all', list: [] },
    createdAt: now,
    builtin: true,
  }
}

/** The original coarse seed persona; a record still carrying it is unconfigured. */
const LEGACY_IDENTITY = 'You are a coding agent powered by the {{model}} model.'

/** The retrieval summary the original seed shipped with. */
const LEGACY_RETRIEVAL_SUMMARY = '通用主助手'

/**
 * Upgrade an untouched legacy seed to the memory-first persona.
 *
 * Only the exact original persona qualifies, so a user-configured built-in is
 * never overwritten; the retrieval summary upgrades only while it still reads
 * as the original seed's.
 * @param bot - the stored built-in record.
 * @returns the upgraded record, or undefined when the persona was configured.
 */
export function upgradeLegacyBuiltin(bot: Bot): Bot | undefined {
  const legacy = bot.preset.identity === LEGACY_IDENTITY
    && bot.preset.duties === '' && bot.preset.workStyle === '' && bot.preset.replyStyle === ''
  if (!legacy) return undefined
  return {
    ...bot,
    preset: builtinPreset(),
    retrievalSummary: bot.retrievalSummary === LEGACY_RETRIEVAL_SUMMARY ? BUILTIN_RETRIEVAL_SUMMARY : bot.retrievalSummary,
    summary: bot.summary === '' ? BUILTIN_SUMMARY : bot.summary,
  }
}
