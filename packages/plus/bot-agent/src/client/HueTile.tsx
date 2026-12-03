/**
 * One hue tile: a rounded SVG square with a vertical hue gradient, a top
 * highlight, a hairline, and a white glyph. Self-written and offline-safe; the
 * shared recipe behind both the bot avatar catalog and the marketplace category
 * color table, following the Plus design reference (radius, hairline, highlight).
 *
 * @module @sparkelf/dsh-bot-agent/client/HueTile
 */
import { useId, type ReactNode } from 'react'

/** Props of one hue-tile render. */
export interface HueTileProps {
  /** Tile hue in degrees. */
  hue: number
  /** SVG path data drawn in a 24×24 viewBox, filled white over the tile. */
  glyph: string
  /** Edge length in pixels. */
  size: number
  /** Accessible name; omitted renders a decorative glyph. */
  label?: string | undefined
}

/**
 * Render the hue tile.
 * @param props - hue, glyph path, edge size, and optional accessible name.
 * @returns the tile SVG.
 */
export function HueTile({ hue, glyph, size, label }: HueTileProps): ReactNode {
  const gradient = `g${useId().replace(/:/g, '')}`
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      style={{ display: 'block', flex: 'none' }}
    >
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={`hsl(${hue} 72% 64%)`} />
          <stop offset="1" stopColor={`hsl(${hue} 66% 46%)`} />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="23" height="23" rx="7" fill={`url(#${gradient})`} stroke="rgba(0,0,0,0.14)" strokeWidth="1" />
      <path d="M1 7a6 6 0 0 1 6-6h10a6 6 0 0 1 6 6v3H1V7Z" fill="#fff" fillOpacity="0.14" />
      <path d={glyph} fill="#fff" fillOpacity="0.96" />
    </svg>
  )
}
