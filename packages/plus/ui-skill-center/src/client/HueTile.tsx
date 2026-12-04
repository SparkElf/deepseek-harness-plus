/**
 * One hue tile: a rounded SVG square with a vertical hue gradient, a top
 * highlight, a hairline, and a white lucide-style stroke glyph. Self-written
 * and offline-safe; the category tile behind the skill center's market rows,
 * following the Plus design reference (radius, hairline, highlight).
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/HueTile
 */
import { useId, type ReactNode } from 'react'

/** Props of one hue-tile render. */
export interface HueTileProps {
  /** Tile hue in degrees. */
  hue: number
  /** SVG path data stroked white over the tile in a 24×24 viewBox. */
  glyph: string
  /** Edge length in pixels. */
  size: number
  /** Tile saturation percent; defaults to 72, lowered for the slate `general` tile. */
  sat?: number | undefined
  /** Accessible name; omitted renders a decorative glyph. */
  label?: string | undefined
}

/**
 * Render the hue tile.
 * @param props - hue, glyph path, edge size, optional saturation and accessible name.
 * @returns the tile SVG.
 */
export function HueTile({ hue, glyph, size, sat = 72, label }: HueTileProps): ReactNode {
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
          <stop offset="0" stopColor={`hsl(${hue} ${sat}% 64%)`} />
          <stop offset="1" stopColor={`hsl(${hue} ${Math.max(sat - 6, 0)}% 46%)`} />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="23" height="23" rx="7" fill={`url(#${gradient})`} stroke="rgba(0,0,0,0.14)" strokeWidth="1" />
      <path d="M1 7a6 6 0 0 1 6-6h10a6 6 0 0 1 6 6v3H1V7Z" fill="#fff" fillOpacity="0.14" />
      <path d={glyph} fill="none" stroke="#fff" strokeOpacity="0.96" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
