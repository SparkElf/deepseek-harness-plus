/**
 * The hero preset-menu avatar seat occupant: draws the bot avatar for a menu
 * entry whose preset id names a bot this plugin owns, and nothing otherwise.
 * Reading the shared bot store activates no session.
 *
 * @module @sparkelf/dsh-bot-agent/client/PresetSeatAvatar
 */
import type { ReactNode } from 'react'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots/client'
import { BotAvatar } from './BotAvatar.tsx'
import type { BotStoreHandle } from './SessionRowAvatar.tsx'
import css from './PresetSeatAvatar.module.css'

/** Props of one menu-item avatar occurrence. */
export type PresetSeatAvatarProps = PropsRuntime<'agentPreset.seat.item.avatar'> & PropsStore<BotStoreHandle>

/**
 * Render the entry's bot avatar, or nothing for a preset this plugin does not own.
 * @param props - the entry's preset id plus the shared bot store.
 * @returns the avatar element, or null.
 */
export function PresetSeatAvatar({ presetId, useStore }: PresetSeatAvatarProps): ReactNode {
  const bots = useStore(state => state.bots)
  const bot = bots.find(candidate => candidate.id === presetId)
  if (bot === undefined) return null
  return (
    <span className={css.slot}>
      <BotAvatar avatar={bot.avatar} size={16} />
    </span>
  )
}
