/**
 * The built-in super assistant: the one bot a deployment always carries.
 *
 * It is seeded once, cannot be deleted, and stays configurable. Its persona is
 * the memory-first personal assistant: recall the user's preferences before
 * answering, adapt address, style, and detail to memory and its self-profile,
 * and persist what it newly learns. An untouched legacy seed upgrades to this
 * persona on boot; a configured record is never overwritten. A summary still
 * reading as a retired seed value is unset rather than a user choice and
 * reseeds to the current blurb, so a deployment that skipped the intermediate
 * releases does not keep the oldest blurb forever.
 * @module @sparkelf/dsh-bot-agent/builtin
 */
import { brandString } from '@deepseek-ai/dsh-brand'
import { defaultMemoryPolicy, EMPTY_SELF_PROFILE, type Bot, type BotId } from './storage.ts'

/** Stable id of the built-in bot; also its agent preset id. */
export const BUILTIN_BOT_ID = 'bot-super'

/** Avatar catalog key the built-in renders. */
export const BUILTIN_AVATAR = 'super'

/** Stable id of the built-in proactive resident bot; also its agent preset id. */
export const RESIDENT_BOT_ID = 'bot-proactive-resident'

/** The resident wears the super assistant's avatar so the backend reads as one assistant. */
export const RESIDENT_AVATAR = BUILTIN_AVATAR

/** The user-facing blurb the resident ships with. */
export const RESIDENT_SUMMARY = '超级助手后台常驻执行体：按 proactive-agent 技能跑后台心跳，不写记忆'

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
    summary: BUILTIN_SUMMARY,
    kbScope: { mode: 'all', paths: [] },
    skillPolicy: { mode: 'all', list: [] },
    toolPolicy: { mode: 'all', list: [] },
    createdAt: now,
    builtin: true,
    hidden: false,
    memoryPolicy: defaultMemoryPolicy(),
  }
}

/**
 * The resident's persona: a background executor, deliberately NOT the super
/**
 * The resident's persona: a background executor, deliberately NOT the super
 * assistant's memory-writing persona. The proactive resident must never write
 * memory (it dispatches memory work to the guardian), so its preset reinforces
 * that iron rule instead of carrying the built-in's learning duties.
 * @returns the four persona fields of the resident preset.
 */
export function residentPreset(): Bot['preset'] {
  return {
    identity: '你是「超级助手后台」，超级助手的后台常驻执行体，由 {{model}} 模型驱动。你按 proactive-agent 技能执行后台心跳与定时任务，不面向用户对话。',
    duties: [
      '1. 加载 proactive-agent 技能执行本轮任务；先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做。',
      '2. 不写记忆：一切记忆处理请求经 memory_guardian_send 投递记忆守护会话，本会话绝不自行写记忆。',
      '3. 无真实输入源 NO_ACTION，禁补造输入；高危/不可逆操作只产提案待拍板，不盲执行。',
      '4. 每轮收尾写 summary（产物链接/tokens/交付状态），产物落 proactive-agent 账本。',
    ].join('\n'),
    workStyle: '后台静默执行；结论与产物落账本；无异常不打扰用户。',
    replyStyle: '不面向用户输出；决策与简报经统一载荷投递超级助手用户会话。',
  }
}

/**
 * The seed record for the built-in proactive resident bot. Hidden from the
 * management list; it exists to bind the resident session's preset and avatar.
 * @param now - creation instant, epoch milliseconds.
 * @returns the resident bot, marked `builtin` and `hidden`.
 */
export function residentBot(now: number): Bot {
  return {
    id: brandString<BotId>(RESIDENT_BOT_ID),
    name: '超级助手后台',
    avatar: RESIDENT_AVATAR,
    preset: residentPreset(),
    selfProfile: { ...EMPTY_SELF_PROFILE },
    summary: RESIDENT_SUMMARY,
    kbScope: { mode: 'all', paths: [] },
    skillPolicy: { mode: 'all', list: [] },
    toolPolicy: { mode: 'all', list: [] },
    createdAt: now,
    builtin: true,
    hidden: true,
    memoryPolicy: defaultMemoryPolicy(),
  }
}

/** The original coarse seed persona; a record still carrying it is unconfigured. */
const LEGACY_IDENTITY = 'You are a coding agent powered by the {{model}} model.'

/**
 * Retired seed blurbs in seed order: the original `retrievalSummary`, then the
 * first memory-first blurb. The storage transform folds a retired
 * `retrievalSummary` into an empty `summary`, so a deployment that jumped past
 * the releases which replaced these values carries them in `summary` today.
 */
const RETIRED_BUILTIN_SUMMARIES: readonly string[] = ['通用主助手', '最懂用户的私人助理']

/**
 * Whether the built-in blurb is unset: empty, or still a retired seed value
 * verbatim. Any other text is a user choice and stays untouched.
 * @param summary - the stored built-in summary.
 * @returns true when seeding the current blurb overwrites no user choice.
 */
export function isUnsetBuiltinSummary(summary: string): boolean {
  return summary === '' || RETIRED_BUILTIN_SUMMARIES.includes(summary)
}

/**
 * Sunset for the legacy-seed auto-upgrade (2026-12-31 UTC). After this instant
 * the original persona is left as stored; delete this upgrade path once the
 * date passes and no deployment still carries the original seed.
 */
const LEGACY_UPGRADE_SUNSET_MS = Date.UTC(2026, 11, 31)

/**
 * Upgrade an untouched legacy seed to the memory-first persona.
 *
 * Only the exact original persona qualifies, so a user-configured built-in is
 * never overwritten; the summary upgrades only while it is empty or still
 * reads as a retired seed value.
 * @param bot - the stored built-in record.
 * @returns the upgraded record, or undefined when the persona was configured.
 */
export function upgradeLegacyBuiltin(bot: Bot): Bot | undefined {
  if (Date.now() > LEGACY_UPGRADE_SUNSET_MS) return undefined
  const legacy = bot.preset.identity === LEGACY_IDENTITY
    && bot.preset.duties === '' && bot.preset.workStyle === '' && bot.preset.replyStyle === ''
  if (!legacy) return undefined
  return {
    ...bot,
    preset: builtinPreset(),
    summary: isUnsetBuiltinSummary(bot.summary) ? BUILTIN_SUMMARY : bot.summary,
  }
}
