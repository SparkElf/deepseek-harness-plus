/** Pure option builders and display helpers for the connect-page selects. */

/** One bot from the bot-agent list as the connector needs it. */
export interface AgentOption {
  id: string
  name: string
  /** Hidden bots bind sessions but stay out of the management list. */
  hidden?: boolean
  builtin?: boolean
}

/** One agent preset from the deployment roster. */
export interface PresetOption {
  id: string
  name: string
  /** Why this preset cannot compose a session; absent when usable. */
  broken?: string
  isDefault?: boolean
}

/** One native select option. */
export interface SelectOption {
  value: string
  label: string
}

/**
 * Build agent select options: visible agents in roster order, then the stored
 * current value when the list does not carry it, so a legacy binding is never
 * silently dropped.
 * @param agents - the full bot list returned by the bot-agent API.
 * @param current - the stored agent id, or '' when no agent is selected.
 * @param missingLabel - label for a stored id absent from the list.
 * @returns selectable agent options, excluding the caller-owned empty option.
 */
export function buildAgentOptions(
  agents: readonly AgentOption[],
  current: string,
  missingLabel: (id: string) => string,
): SelectOption[] {
  const options = agents
    .filter(agent => agent.hidden !== true)
    .map(agent => ({ value: agent.id, label: agent.name.trim() !== '' ? agent.name.trim() : agent.id }))
  if (current !== '' && !options.some(option => option.value === current)) {
    options.push({ value: current, label: missingLabel(current) })
  }
  return options
}

/**
 * Build legacy preset select options. Bot presets belong to the agent select
 * when the bot list is available and broken presets are not offered; a stored
 * current value always remains selectable.
 * @param presets - the deployment preset roster.
 * @param agents - the bot list whose ids are bot presets to leave to the agent select.
 * @param current - the stored preset id, or '' for the deployment default.
 * @param missingLabel - label for a stored id absent from the usable roster.
 * @returns selectable preset options, excluding the caller-owned empty option.
 */
export function buildPresetOptions(
  presets: readonly PresetOption[],
  agents: readonly AgentOption[],
  current: string,
  missingLabel: (id: string) => string,
): SelectOption[] {
  const botIds = new Set(agents.map(agent => agent.id))
  const options = presets
    .filter(preset => preset.broken === undefined && !botIds.has(preset.id))
    .map(preset => ({ value: preset.id, label: preset.name.trim() !== '' ? preset.name.trim() : preset.id }))
  if (current !== '' && !options.some(option => option.value === current)) {
    options.push({ value: current, label: missingLabel(current) })
  }
  return options
}

/**
 * Validate the optional Windows service endpoint. Empty means not configured
 * yet; a non-empty value must be an absolute HTTP(S) URL.
 * @param value - raw endpoint input.
 * @returns whether the value is valid to save.
 */
export function isValidEndpoint(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed === '') return true
  try {
    const url = new URL(trimmed)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Shorten an opaque session id for display while the full value stays in a
 * tooltip.
 * @param id - full session id.
 * @returns the id unchanged up to 12 characters, otherwise 8 characters plus an ellipsis.
 */
export function shortSessionId(id: string): string {
  if (id.length <= 12) return id
  return `${id.slice(0, 8)}…`
}
