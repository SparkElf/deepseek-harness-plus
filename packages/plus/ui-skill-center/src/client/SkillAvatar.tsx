/**
 * One skill avatar: a dark rounded tile carrying the skill's seeded colored
 * shape with two eyes, the market reference's per-item mark. Self-written and
 * offline-safe; the tile fill and hairline follow the shared alias tokens so
 * the mark reads on both themes.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillAvatar
 */
import type { ReactNode } from 'react'
import { AVATAR_PALETTE, AVATAR_SHAPES, skillAvatarSeed } from './skillAvatar.ts'

/** Props of one skill-avatar render. */
export interface SkillAvatarProps {
  /** Seed text, normally the skill name. */
  seed: string
  /** Edge length in pixels. */
  size: number
  /** Accessible name; omitted renders a decorative mark. */
  label?: string | undefined
}

/**
 * Render the seeded avatar tile.
 * @param props - seed text, edge size, and optional accessible name.
 * @returns the tile SVG with the colored shape and eye pair.
 */
export function SkillAvatar({ seed, size, label }: SkillAvatarProps): ReactNode {
  const { shape, color } = skillAvatarSeed(seed)
  const mark = AVATAR_SHAPES[shape] as (typeof AVATAR_SHAPES)[number]
  const [cx, cy] = mark.eyes
  const fill = AVATAR_PALETTE[color] as string
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      style={{ display: 'block', flex: 'none' }}
      data-skill-avatar={seed}
      data-avatar-shape={shape}
      data-avatar-color={fill}
    >
      <rect
        x="0.5"
        y="0.5"
        width="23"
        height="23"
        rx="6"
        style={{ fill: 'var(--dsw-alias-bg-layer-2)', stroke: 'var(--dsw-alias-border-l2)' }}
        strokeWidth={24 / size}
      />
      <g transform="translate(12 12) scale(0.8) translate(-12 -12)">
        <path d={mark.path} fill={fill} />
        <circle cx={cx - 2.7} cy={cy} r="2.3" fill="#fff" />
        <circle cx={cx + 2.7} cy={cy} r="2.3" fill="#fff" />
        <circle cx={cx - 2.7} cy={cy} r="1.05" style={{ fill: 'var(--dsw-alias-bg-base)' }} />
        <circle cx={cx + 2.7} cy={cy} r="1.05" style={{ fill: 'var(--dsw-alias-bg-base)' }} />
      </g>
    </svg>
  )
}
