/**
 * The `@bot` trigger source: an explicit dispatch picker over the shared bot list.
 *
 * Picking a bot (or typing `@name` and submitting) claims the token as a command
 * whose submit spawns a subagent running that bot's preset inside the current
 * session; the child's result reports back to this session and no new session is
 * opened. The built-in super assistant is offered like any other bot. Candidate
 * search follows the shared client search rule over the bot's name and label.
 * @module @sparkelf/dsh-bot-agent/client/mention
 */
import type { Context } from '@deepseek-ai/cordis'
import type {
  CandidateRequest, ClientSessionContext, CommandClaim, InputTriggerCandidate, InputTriggerPick,
  InputTriggerSource, PickOutcome, SubmitEnvelope, SubmitOutcome,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import type { BotWire } from '../api.ts'
import type { BotLocaleKey } from './locales.ts'

/** Everything the `@bot` source reads from its owning plugin. */
export interface BotMentionDeps {
  /** The hot shared bot list (built-in first). */
  readonly bots: () => readonly BotWire[]
  /** Spawn one bot subagent inside the current session with the message as its task. */
  readonly dispatch: (bot: BotWire, args: string, actx: Context) => Promise<SubmitOutcome>
  /** The bot-agent dictionary translator. */
  readonly t: (key: BotLocaleKey, params?: Record<string, unknown>) => string
}

/**
 * Build the `@bot` source. The claim token carries the bot's display name; the
 * input machine strips it to reach the message, so names with spaces dispatch too.
 * @param deps - the bot list, the dispatch verb, and the copy translator.
 * @returns the trigger source to register on `inputTriggers`.
 */
export function createBotMentionSource(deps: BotMentionDeps): InputTriggerSource {
  /** The claim one bot's token makes; submit dispatches the args inside this session. */
  const claimFor = (bot: BotWire): CommandClaim => ({
    name: bot.id,
    token: `@${bot.name} `,
    submit: async (args, actx, attachments) => {
      if (attachments.length > 0) {
        throw new Error(deps.t('mentionAttachmentsUnsupported', { name: bot.name }))
      }
      return deps.dispatch(bot, args, actx)
    },
  })

  /** Bots whose name the line names, longest name first so a prefix never steals a longer match. */
  const byNameLength = (): BotWire[] => [...deps.bots()].sort((a, b) => b.name.length - a.name.length)

  /** The bot a leading `@name` token names, when the token is exactly the name. */
  const exactBot = (token: string): BotWire | undefined =>
    deps.bots().find(bot => `@${bot.name}` === token)

  return {
    trigger: '@',
    name: 'bot',
    label: deps.t('mentionGroup'),
    order: -1,
    candidates(_session: ClientSessionContext, req: CandidateRequest): Promise<readonly InputTriggerCandidate[]> {
      const rows: InputTriggerCandidate[] = deps.bots().map(bot => ({
        name: bot.name,
        label: bot.name,
        description: bot.retrievalSummary.trim() || bot.preset.duties.trim() || deps.t('dutiesFallback'),
        value: bot.id,
      }))
      return Promise.resolve(
        req.query === '' ? rows : new TextSearchIndex(rows, row => ({ fuzzy: [row.name, row.label] })).search(req.query),
      )
    },
    onPick(pick: InputTriggerPick): PickOutcome {
      const bot = deps.bots().find(item => item.id === pick.candidate.value)
      return bot === undefined ? undefined : { claim: claimFor(bot) }
    },
    matchSpace(_session: ClientSessionContext, token: string): PickOutcome {
      const bot = exactBot(token)
      return bot === undefined ? undefined : { claim: claimFor(bot) }
    },
    async matchEnter(_session: ClientSessionContext, line: string, _signal: AbortSignal, envelope: SubmitEnvelope): Promise<PickOutcome> {
      const trimmed = line.trim()
      if (!trimmed.startsWith('@')) return undefined
      for (const bot of byNameLength()) {
        const mention = `@${bot.name}`
        if (!trimmed.startsWith(mention)) continue
        const rest = trimmed.slice(mention.length)
        if (rest !== '' && !/^\s/u.test(rest)) continue
        if (envelope.attachments > 0) {
          throw new Error(deps.t('mentionAttachmentsUnsupported', { name: bot.name }))
        }
        return { claim: claimFor(bot) }
      }
      return undefined
    },
    async matchClaim(_session: ClientSessionContext, token: string): Promise<CommandClaim | undefined> {
      const bot = exactBot(token)
      return bot === undefined ? undefined : claimFor(bot)
    },
  }
}
