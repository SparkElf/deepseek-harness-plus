/**
 * Per-bot agent presets: the deployment's base composition with the bot's
 * persona swapped in.
 *
 * A bot composes a session through the official preset registry, so its tools,
 * prompt, and durable `agentId`/`agentPreset` headers are the harness's own. The composition
 * is the base preset's declared child list — read through the registry's document
 * surface and parsed in the Loader's own YAML dialect, so `!!js` rows and groups
 * round-trip losslessly — with the persona row's prefix replaced by the bot's
 * prose. This is the registry's "duplicate, then edit" authoring path.
 * @module @sparkelf/dsh-bot-agent/presets
 */
import { setTimeout as sleep } from 'node:timers/promises'
import type { Context } from '@deepseek-ai/cordis'
import { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'
import type { PresetDefinition } from '@deepseek-ai/dsh-agent-preset-registry'
import type { AgentPresetDocument } from '@deepseek-ai/dsh-agent-preset-registry/types'
import type { BotPolicyWire } from './api.ts'
import type { Bot } from './storage.ts'

/** The persona row every shipped composition carries. */
const PERSONA_MODULE = '@deepseek-ai/dsh-persona'

/** The skill catalog/loader row whose name filter enforces a bot's skill policy. */
const TOOL_SKILL_MODULE = '@deepseek-ai/dsh-tool-skill'

/** Self-profile fields in injection order, with their model-facing labels. */
export const SELF_PROFILE_FIELDS = [
  ['address', '称呼用户'],
  ['replyStyle', '回复风格'],
  ['verbosity', '详略'],
  ['taboos', '禁忌'],
  ['habits', '习惯'],
  ['notes', '备注'],
] as const satisfies ReadonlyArray<readonly [keyof Bot['selfProfile'], string]>

/** One parsed composition row; the Loader's dialect keeps unknown fields literal. */
interface CompositionRow {
  name?: unknown
  group?: unknown
  config?: unknown
  [key: string]: unknown
}

/**
 * Compose the self-profile section injected beside the persona prose.
 *
 * Only non-empty fields appear, so an unset profile adds nothing to the prompt.
 * @param profile - the bot's stored self-profile.
 * @returns the labelled section, or '' when every field is empty.
 */
export function selfProfileSection(profile: Bot['selfProfile']): string {
  const lines: string[] = []
  for (const [field, label] of SELF_PROFILE_FIELDS) {
    const value = profile[field].trim()
    if (value !== '') lines.push(`- ${label}：${value}`)
  }
  if (lines.length === 0) return ''
  return `自身画像（selfProfile）：\n${lines.join('\n')}`
}

/**
 * Compose the bot's persona prefix from its four prose fields.
 *
 * An empty identity keeps the base composition's own prefix, so a bot that only
 * sets duties still runs the deployment's coding-agent prompt. The non-empty
 * fields append as labelled sections.
 * @param bot - the bot whose prose composes the prefix.
 * @param basePrefix - the base composition's persona prefix, the identity fallback.
 * @returns the persona prefix template.
 */
export function botPersonaPrefix(bot: Bot, basePrefix: string): string {
  const sections = [bot.preset.identity.trim() || basePrefix]
  const duties = bot.preset.duties.trim()
  const workStyle = bot.preset.workStyle.trim()
  const replyStyle = bot.preset.replyStyle.trim()
  if (duties !== '') sections.push(`Duties:\n${duties}`)
  if (workStyle !== '') sections.push(`Work style:\n${workStyle}`)
  if (replyStyle !== '') sections.push(`Reply style:\n${replyStyle}`)
  const profile = selfProfileSection(bot.selfProfile)
  if (profile !== '') sections.push(profile)
  return sections.join('\n\n')
}

/**
 * Locate one module's row in a parsed composition, descending into groups.
 * @param rows - parsed child rows.
 * @param name - the module specifier to find.
 * @returns the row, or undefined when the composition declares none.
 */
function findModule(rows: readonly unknown[], name: string): CompositionRow | undefined {
  for (const value of rows) {
    if (typeof value !== 'object' || value === null) continue
    const row = value as CompositionRow
    if (row.group === true && Array.isArray(row.config)) {
      const nested = findModule(row.config, name)
      if (nested !== undefined) return nested
    }
    if (row.name === name) return row
  }
  return undefined
}

/**
 * Locate the persona row in a parsed composition, descending into groups.
 * @param rows - parsed child rows.
 * @returns the persona row and its current prefix, or undefined when none is declared.
 */
function findPersona(rows: readonly unknown[]): { row: CompositionRow; basePrefix: string } | undefined {
  const row = findModule(rows, PERSONA_MODULE)
  if (row === undefined) return undefined
  const config = typeof row.config === 'object' && row.config !== null ? row.config as Record<string, unknown> : {}
  return { row, basePrefix: typeof config.prefix === 'string' ? config.prefix : '' }
}

/**
 * Impose a bot's skill policy on the composition's `tool-skill` row.
 *
 * The skill catalog, named loads, and user invocations all read that row's name
 * filter, so `deny` sets `excludedSkills` and `allow` sets `includedSkills`. A
 * composition without a `tool-skill` row offers no skill surface to narrow.
 * @param rows - parsed child rows, edited in place.
 * @param policy - the bot's stored skill policy.
 */
function applySkillPolicy(rows: unknown[], policy: BotPolicyWire): void {
  if (policy.mode === 'all') return
  const row = findModule(rows, TOOL_SKILL_MODULE)
  if (row === undefined) return
  const config = typeof row.config === 'object' && row.config !== null ? row.config as Record<string, unknown> : {}
  row.config = policy.mode === 'deny'
    ? { ...config, excludedSkills: [...policy.list] }
    : { ...config, includedSkills: [...policy.list] }
}

/**
 * Read the base preset's document, waiting out the boot ordering where the base
 * declaration registers after this plugin activates.
 * @param ctx - host context carrying the preset registry.
 * @param baseId - the preset identity to copy.
 * @param deadlineMs - how long to wait for the declaration to appear.
 * @returns the base document.
 * @throws the last read failure once the deadline passes.
 */
export async function readBaseDocument(ctx: Context, baseId: string, deadlineMs: number): Promise<AgentPresetDocument> {
  const start = Date.now()
  for (;;) {
    try {
      return await ctx.agentPresets.readDocument(baseId)
    } catch (error) {
      if (Date.now() - start >= deadlineMs) throw error
      await sleep(100)
    }
  }
}

/**
 * Build the bot's preset definition from the base composition.
 * @param document - the base preset's declared document.
 * @param bot - the bot whose persona and metadata the preset carries.
 * @returns a definition ready for `agentPresets.register`.
 */
export function buildBotPreset(document: AgentPresetDocument, bot: Bot): PresetDefinition {
  const parsed = parseEntryYaml(document.content)
  const rows: unknown[] = Array.isArray(parsed) ? parsed : []
  const persona = findPersona(rows)
  const prefix = botPersonaPrefix(bot, persona?.basePrefix ?? '')
  if (persona !== undefined) {
    const config = typeof persona.row.config === 'object' && persona.row.config !== null
      ? persona.row.config as Record<string, unknown>
      : {}
    persona.row.config = { ...config, prefix }
  } else {
    rows.unshift({ id: 'persona', name: PERSONA_MODULE, config: { prefix } })
  }
  applySkillPolicy(rows, bot.skillPolicy)
  const description = bot.summary.trim() || bot.preset.duties.trim() || bot.name
  return {
    id: bot.id,
    name: bot.name,
    description,
    ...(bot.hidden ? { availability: 'hidden' as const } : {}),
    plugins: rows as PresetDefinition['plugins'],
  }
}
