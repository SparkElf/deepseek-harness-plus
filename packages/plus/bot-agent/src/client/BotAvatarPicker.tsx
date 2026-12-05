/**
 * Avatar picker: the curated SVG catalog as a selectable grid.
 *
 * @module @sparkelf/dsh-bot-agent/client/BotAvatarPicker
 */
import type { ReactNode } from 'react'
import { AVATARS } from './avatars.ts'
import { BotAvatar } from './BotAvatar.tsx'
import type { BotLocaleKey } from './locales.ts'
import css from './BotAvatarPicker.module.css'

/** Props of the avatar picker. */
export interface BotAvatarPickerProps {
  value: string
  onChange: (key: string) => void
  t: (key: BotLocaleKey) => string
}

/**
 * Render the avatar catalog as a radio-like grid.
 * @param props - selected key, change callback, and copy resolver.
 * @returns the picker grid.
 */
export function BotAvatarPicker({ value, onChange, t }: BotAvatarPickerProps): ReactNode {
  return (
    <div className={css.grid} role="radiogroup" aria-label={t('avatarPicker')}>
      {AVATARS.map(avatar => (
        <button
          key={avatar.key}
          type="button"
          role="radio"
          aria-checked={value === avatar.key}
          className={value === avatar.key ? `${css.cell} ${css.selected}` : css.cell}
          onClick={() => { onChange(avatar.key) }}
        >
          <BotAvatar avatar={avatar.key} size={40} />
        </button>
      ))}
    </div>
  )
}
