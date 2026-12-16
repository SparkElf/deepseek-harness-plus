/**
 * The session-row avatar seat occupant: draws the bot avatar for a session bound
 * to a bot this plugin owns, reading the direct `agentId` first and falling back
 * to the recorded preset for older sessions, and nothing otherwise. Reading the
 * shared bot store activates no session.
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
 * Render the row's bot avatar, or nothing for a bot this plugin does not own.
 * @param props - the row's session identity, agent binding, and recorded preset, plus the shared bot store.
 * @returns the avatar element, or null.
 */
export function SessionRowAvatar({ agentId, agentPreset, useStore }: SessionRowAvatarProps): ReactNode {
  const bots = useStore(state => state.bots)
  const botId = agentId ?? agentPreset
  if (botId === undefined) return null
  const bot = bots.find(candidate => candidate.id === botId)
  if (bot === undefined) return null
  return <BotAvatar avatar={bot.avatar} size={20} fill />
}
