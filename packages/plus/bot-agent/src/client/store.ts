/**
 * Shared bot viewing store: the loaded bot list plus the page's selection and
 * active view. The management page and the session-row avatar seat read the same
 * handle, so a created or edited bot reaches every row without a second fetch.
 * The view and selection survive a panel remount, so switching away and back
 * returns the user to the same place.
 *
 * @module @sparkelf/dsh-bot-agent/client/store
 */
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'
import type { BotWire } from '../api.ts'

/** Load lifecycle of the bot list. */
export type BotStatus = 'idle' | 'loading' | 'ready' | 'error'

/** Which surface the management page shows: the user's agents, the marketplace, or memory tasks. */
export type BotView = 'mine' | 'market' | 'tasks'

/** Shared bot viewing state. */
export interface BotState {
  bots: BotWire[]
  status: BotStatus
  error: string | null
  selectedId: string | null
  view: BotView
}

/** The complete mutation API of the bot store. */
export type BotActions = {
  setBots: (draft: BotState, bots: BotWire[]) => void
  setLoading: (draft: BotState) => void
  setError: (draft: BotState, error: string) => void
  select: (draft: BotState, id: string | null) => void
  setView: (draft: BotState, view: BotView) => void
}

/**
 * Create the bot viewing store handle.
 * @returns the store handle shared by the page and the avatar seat.
 */
export function createBotStore(): EngineStoreHandle<BotState, BotActions> {
  return defineStore({
    init: (): BotState => ({ bots: [], status: 'idle', error: null, selectedId: null, view: 'mine' }),
    actions: {
      setBots: (draft, bots) => { draft.bots = bots; draft.status = 'ready'; draft.error = null },
      setLoading: (draft) => { draft.status = 'loading' },
      setError: (draft, error) => { draft.status = 'error'; draft.error = error },
      select: (draft, id) => { draft.selectedId = id },
      setView: (draft, view) => { draft.view = view },
    },
  })
}
