/**
 * The same-origin API surface shared by this package's two halves.
 *
 * The Host registers one prefix and dispatches on the trailing method name; the
 * browser calls the same strings. Keeping them in one module stops the halves
 * drifting apart. This module stays dependency-free so both bundles can import
 * it: the Client bundle rejects Node builtins and non-platform packages. The
 * only import is type-only — the Remote failure vocabulary merge below — and
 * erases from both bundles.
 *
 * @module @sparkelf/dsh-bot-agent/api
 */

import type {} from '@deepseek-ai/dsh-typert-protocol'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /**
     * An archive named the built-in super assistant's dedicated session. The
     * session is archive-protected on every path; reinitializing it is the
     * sanctioned replacement. `sessionId` is the protected session.
     */
    'super-session/archive-protected': { readonly sessionId: string }
  }
}

/** The Remote failure code an archive of the dedicated super-assistant session raises. */
export const SUPER_SESSION_ARCHIVE_PROTECTED = 'super-session/archive-protected'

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
  /** One bot's read-only tool/skill surface; an empty request reads the deployment universes. */
  composition: 'composition',
  /** Spawn one bot subagent inside an existing session; the child reports back to that session. */
  dispatch: 'dispatch',
  /** Archive the dedicated super-assistant session and create a fresh greeted one. */
  superReinit: 'super-reinit',
} as const

/** One bot's persona prose, composed into its agent preset's system prompt. */
export interface BotPresetWire {
  identity: string
  duties: string
  workStyle: string
  replyStyle: string
}

/**
 * The bot's self-profile: the serving settings it accumulates about its user.
 * Every field is free prose; an empty string means the setting is unset.
 */
export interface BotSelfProfileWire {
  /** How the bot addresses the user. */
  address: string
  /** The reply tone and format the bot commits to. */
  replyStyle: string
  /** How detailed replies should be. */
  verbosity: string
  /** Topics or behaviors the user forbids. */
  taboos: string
  /** User habits the bot should respect. */
  habits: string
  /** Free-form serving notes. */
  notes: string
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
  selfProfile: BotSelfProfileWire
  /** Short user-facing blurb shown on list rows and cards, and preferred for retrieval routing. */
  summary: string
  kbScope: BotKbScopeWire
  skillPolicy: BotPolicyWire
  toolPolicy: BotPolicyWire
  createdAt: number
  builtin: boolean
  /** Hidden bots bind sessions but stay out of the management list. */
  hidden: boolean
  /** Marketplace template this bot was copied from; absent for hand-made bots. */
  templateId?: string
}

/** Fields a create or update accepts; the Host fills id, createdAt, and builtin. */
export interface BotDraftWire {
  name: string
  avatar: string
  preset: BotPresetWire
  /** Self-profile edit; an update that omits it keeps the stored profile. */
  selfProfile?: BotSelfProfileWire
  /** User-facing blurb; an update that omits it keeps the stored summary. */
  summary?: string
  kbScope?: BotKbScopeWire
  skillPolicy?: BotPolicyWire
  toolPolicy?: BotPolicyWire
  /** Marketplace template id when the draft copies a template. */
  templateId?: string
}

/** One policy as the detail displays it: the mode, the names it enables, and the names it excludes. */
export interface BotPolicyViewWire {
  mode: 'all' | 'allow' | 'deny'
  enabled: string[]
  excluded: string[]
}

/** The spawned child of one in-session dispatch. */
export interface BotDispatchWire {
  /** The child session id, cataloged under the dispatching session. */
  childId: string
  /** The child's model-facing name in its subagent tree. */
  name: string
}

/** The outcome of one super-session reinitialization: the fresh dedicated session. */
export interface BotSuperReinitWire {
  /** The new dedicated session id; the previous one is archived. */
  sessionId: string
  /** True when this call created the session and delivered its greeting. */
  created: boolean
}

/** One offered tool or skill with the routing description the scope selector shows. */
export interface BotCatalogEntryWire {
  name: string
  description: string
}

/** The effective tool and skill surface of one bot, derived from its stored policies over the live universes. */
export interface BotCompositionWire {
  tools: BotPolicyViewWire
  skills: BotPolicyViewWire
  /** The deployment tool universe with descriptions, for the scope selector's rows. */
  toolUniverse: BotCatalogEntryWire[]
  /** The deployment skill universe with descriptions, for the scope selector's rows. */
  skillUniverse: BotCatalogEntryWire[]
}
