/**
 * One bot avatar: the catalog's shape and color drawn as a colored mark with
 * two eyes on a dark rounded tile, the market reference's per-item recipe.
 * Self-written and offline-safe; the same component serves the grid card, the
 * detail header, the picker, and the session-row seat at the size each surface
 * asks for. Tile fill and hairline follow the shared alias tokens.
 *
 * @module @sparkelf/dsh-bot-agent/client/BotAvatar
 */
import type { ReactNode } from 'react'
import { AVATAR_SHAPES, avatarDef } from './avatars.ts'

/** Props of one avatar render. */
export interface BotAvatarProps {
  /** Stored avatar key. */
  avatar: string
  /** Edge length in pixels. */
  size: number
  /** Accessible name; omitted renders a decorative glyph. */
  label?: string
  /** Fill the frame with the mark itself: no outer tile, padding, or hairline (detail header). */
  fill?: boolean
}

/**
 * Render the avatar tile.
 * @param props - avatar key, edge size, and optional accessible name.
 * @returns the avatar SVG with the colored shape and eye pair.
 */
export function BotAvatar({ avatar, size, label, fill = false }: BotAvatarProps): ReactNode {
  const def = avatarDef(avatar)
  const mark = AVATAR_SHAPES[def.shape] as (typeof AVATAR_SHAPES)[number]
  const [cx, cy] = mark.eyes
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      style={{ display: 'block', flex: 'none' }}
      data-bot-avatar={avatar}
      data-avatar-shape={def.shape}
      data-avatar-color={def.color}
      data-avatar-fill={fill ? 'true' : undefined}
    >
      {fill ? null : (
        <rect
          x="0.5"
          y="0.5"
          width="23"
          height="23"
          rx="6"
          style={{ fill: 'var(--dsw-alias-bg-layer-2)', stroke: 'var(--dsw-alias-border-l2)' }}
          strokeWidth={24 / size}
        />
      )}
      <g transform={fill ? undefined : 'translate(12 12) scale(0.8) translate(-12 -12)'}>
        <path d={mark.path} fill={def.color} />
        <circle cx={cx - 2.7} cy={cy} r="2.3" fill="#fff" />
        <circle cx={cx + 2.7} cy={cy} r="2.3" fill="#fff" />
        <circle cx={cx - 2.7} cy={cy} r="1.05" style={{ fill: 'var(--dsw-alias-bg-base)' }} />
        <circle cx={cx + 2.7} cy={cy} r="1.05" style={{ fill: 'var(--dsw-alias-bg-base)' }} />
      </g>
    </svg>
  )
}
