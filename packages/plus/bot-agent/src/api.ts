/**
 * The same-origin API surface shared by this package's two halves.
 *
 * The Host registers one prefix and dispatches on the trailing method name; the
 * browser calls the same strings. Keeping them in one module stops the halves
 * drifting apart. This module stays dependency-free so both bundles can import
 * it: the Client bundle rejects Node builtins and non-platform packages.
 *
 * @module @sparkelf/dsh-bot-agent/api
 */

/** Prefix the Host registers and the browser calls. */
export const BOT_API_PREFIX = '/bot-agent/api'

/** Method names the Host dispatches on. */
export const BOT_API = {
  /** Every bot, built-in first. */
  list: 'list',
  /** One bot by id. */
  get: 'get',
  /** Create a custom bot. */
  create: 'create',
  /** Update a bot's editable fields. */
  update: 'update',
  /** Delete a custom bot; the built-in is refused. */
  delete: 'delete',
} as const

/** One bot's persona prose, composed into its agent preset's system prompt. */
export interface BotPresetWire {
  identity: string
  duties: string
  workStyle: string
  replyStyle: string
}

/** A skill or tool black/white list. `all` admits everything; the list is unused. */
export interface BotPolicyWire {
  mode: 'all' | 'allow' | 'deny'
  list: string[]
}

/** Knowledge-base scope. `all` admits the whole library; the paths narrow it. */
export interface BotKbScopeWire {
  mode: 'all' | 'include' | 'exclude'
  paths: string[]
}

/** One bot as the browser receives it. */
export interface BotWire {
  id: string
  name: string
  avatar: string
  preset: BotPresetWire
  retrievalSummary: string
  kbScope: BotKbScopeWire
  skillPolicy: BotPolicyWire
  toolPolicy: BotPolicyWire
  createdAt: number
  builtin: boolean
  /** Marketplace template this bot was copied from; absent for hand-made bots. */
  templateId?: string
}

/** Fields a create or update accepts; the Host fills id, createdAt, and builtin. */
export interface BotDraftWire {
  name: string
  avatar: string
  preset: BotPresetWire
  retrievalSummary: string
  kbScope?: BotKbScopeWire
  skillPolicy?: BotPolicyWire
  toolPolicy?: BotPolicyWire
  /** Marketplace template id when the draft copies a template. */
  templateId?: string
}
