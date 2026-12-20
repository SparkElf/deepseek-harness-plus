/**
 * Robot logo for memory task cards: one rounded robot head with an antenna,
 * side ears, two eyes, and a mouth, drawn with a gradient fill. Transparent
 * ground, 36×36 viewBox, unique gradient ids per instance, self-contained SVG
 * with no text or external assets.
 *
 * @module @sparkelf/dsh-bot-agent/client/MemoryTaskIcon
 */
import { useId, type ReactNode } from 'react'
import type { MemoryTaskKindWire } from '../api.ts'

/** Props of one memory task icon. */
export interface MemoryTaskIconProps {
  /** Task kind, exposed through the `data-memory-task-icon` attribute. */
  kind?: MemoryTaskKindWire
  /** Edge length in pixels. */
  size?: number
}

/**
 * Render the memory task robot icon.
 * @param props - task kind and optional edge length.
 * @returns the inline SVG artwork.
 */
export function MemoryTaskIcon({ kind, size = 40 }: MemoryTaskIconProps): ReactNode {
  const rawId = useId().replace(/[^\w-]/gu, '')
  const id = `mti${rawId}`
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" data-memory-task-icon={kind ?? 'robot'}>
      <defs>
        <linearGradient id={`${id}-head`} x1="5" y1="7" x2="31" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="55%" stopColor="#6366F1" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>
        <linearGradient id={`${id}-antenna`} x1="16" y1="2" x2="20" y2="6" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="100%" stopColor="#FB923C" />
        </linearGradient>
      </defs>
      <path d="M18 8.5V5.6" stroke={`url(#${id}-head)`} strokeWidth="2" strokeLinecap="round" />
      <circle cx="18" cy="4.3" r="2.1" fill={`url(#${id}-antenna)`} />
      <rect x="2.4" y="15.2" width="3.6" height="9" rx="1.8" fill={`url(#${id}-head)`} />
      <rect x="30" y="15.2" width="3.6" height="9" rx="1.8" fill={`url(#${id}-head)`} />
      <rect x="5" y="8.5" width="26" height="22" rx="8" fill={`url(#${id}-head)`} />
      <rect x="9" y="12.5" width="18" height="14" rx="5" fill="#0F172A" fillOpacity="0.86" />
      <circle cx="14.2" cy="19.2" r="2.3" fill="#E0F2FE" />
      <circle cx="21.8" cy="19.2" r="2.3" fill="#E0F2FE" />
      <rect x="14.4" y="23.4" width="7.2" height="1.6" rx="0.8" fill="#93C5FD" />
    </svg>
  )
}