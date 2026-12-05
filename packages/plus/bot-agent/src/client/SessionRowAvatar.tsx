/**
 * The session-row avatar seat occupant: draws the bot avatar for a session whose
 * recorded preset names a bot this plugin owns, and nothing otherwise. Reading
 * the shared bot store activates no session.
 *
 * @module @sparkelf/dsh-bot-agent/client/SessionRowAvatar
 */
import type { ReactNode } from 'react'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots/client'
import { BotAvatar } from './BotAvatar.tsx'
import type { createBotStore } from './store.ts'

/** The shared bot store handle type. */
export type BotStoreHandle = ReturnType<typeof createBotStore>

/** Props of one avatar seat occurrence. */
export type SessionRowAvatarProps = PropsRuntime<'sidebar.session.row.avatar'> & PropsStore<BotStoreHandle>

/**
 * Render the row's bot avatar, or nothing for a preset this plugin does not own.
 * @param props - the row's session identity and preset, plus the shared bot store.
 * @returns the avatar element, or null.
 */
export function SessionRowAvatar({ agentPreset, useStore }: SessionRowAvatarProps): ReactNode {
  const bots = useStore(state => state.bots)
  if (agentPreset === undefined) return null
  const bot = bots.find(candidate => candidate.id === agentPreset)
  if (bot === undefined) return null
  return <BotAvatar avatar={bot.avatar} size={20} fill />
}
