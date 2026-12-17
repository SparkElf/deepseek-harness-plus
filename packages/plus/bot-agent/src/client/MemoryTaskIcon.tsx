/**
 * Per-kind gradient logo for memory task cards: organizing (violet layered
 * stack), extraction (blue document flash), and proactive perception (amber
 * radar eye). Transparent ground, 36×36 viewBox, unique gradient ids per
 * instance, self-contained SVG with no text or external assets.
 *
 * @module @sparkelf/dsh-bot-agent/client/MemoryTaskIcon
 */
import { useId, type ReactNode } from 'react'
import type { MemoryTaskKindWire } from '../api.ts'

/** Props of one memory task icon. */
export interface MemoryTaskIconProps {
  /** Task kind selecting the artwork. */
  kind: MemoryTaskKindWire
  /** Edge length in pixels. */
  size?: number
}

/**
 * Render one memory task kind icon.
 * @param props - task kind and optional edge length.
 * @returns the inline SVG artwork.
 */
export function MemoryTaskIcon({ kind, size = 40 }: MemoryTaskIconProps): ReactNode {
  const rawId = useId().replace(/[^\w-]/gu, '')
  const id = `mti${rawId}`
  if (kind === 'organize') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" data-memory-task-icon="organize">
        <defs>
          <linearGradient id={`${id}-a`} x1="4" y1="5" x2="30" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#C4B5FD" />
            <stop offset="50%" stopColor="#8B5CF6" />
            <stop offset="100%" stopColor="#4F46E5" />
          </linearGradient>
          <linearGradient id={`${id}-b`} x1="11" y1="12" x2="26" y2="27" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDF4FF" />
            <stop offset="100%" stopColor="#E9D5FF" />
          </linearGradient>
          <linearGradient id={`${id}-c`} x1="25" y1="2" x2="35" y2="12" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="100%" stopColor="#FB923C" />
          </linearGradient>
        </defs>
        <rect x="3" y="8" width="26" height="22" rx="8" fill={`url(#${id}-a)`} />
        <rect x="8" y="4" width="24" height="22" rx="7" fill={`url(#${id}-b)`} fillOpacity="0.92" />
        <rect x="12" y="10" width="16" height="3.4" rx="1.7" fill="#7C3AED" fillOpacity="0.65" />
        <rect x="12" y="16" width="11" height="3.4" rx="1.7" fill="#8B5CF6" fillOpacity="0.5" />
        <path d="M29.5 2.2C30.1 5 31.1 6 33.9 6.6C31.1 7.2 30.1 8.2 29.5 11C28.9 8.2 27.9 7.2 25.1 6.6C27.9 6 28.9 5 29.5 2.2Z" fill={`url(#${id}-c)`} />
      </svg>
    )
  }
  if (kind === 'extract') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" data-memory-task-icon="extract">
        <defs>
          <linearGradient id={`${id}-a`} x1="6" y1="4" x2="29" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7DD3FC" />
            <stop offset="55%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#1E3A8A" />
          </linearGradient>
          <linearGradient id={`${id}-b`} x1="11" y1="8" x2="25" y2="27" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#DBEAFE" />
          </linearGradient>
          <linearGradient id={`${id}-c`} x1="17" y1="12" x2="28" y2="26" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="100%" stopColor="#F97316" />
          </linearGradient>
        </defs>
        <rect x="5" y="3.5" width="23" height="29" rx="7.5" fill={`url(#${id}-a)`} />
        <rect x="9.5" y="8" width="14" height="20" rx="4.5" fill={`url(#${id}-b)`} />
        <rect x="12.5" y="12" width="8" height="2.4" rx="1.2" fill="#2563EB" fillOpacity="0.55" />
        <rect x="12.5" y="16.5" width="6" height="2.4" rx="1.2" fill="#3B82F6" fillOpacity="0.45" />
        <path d="M22.5 13.5L18.5 21H22L20.8 27L26 19.2H22.4L22.5 13.5Z" fill={`url(#${id}-c)`} />
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" data-memory-task-icon="perception">
      <defs>
        <linearGradient id={`${id}-a`} x1="2" y1="8" x2="34" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="50%" stopColor="#FB923C" />
          <stop offset="100%" stopColor="#EC4899" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="9" y1="12" x2="27" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#FFEDD5" />
        </linearGradient>
      </defs>
      <path d="M2.5 18C6.6 10.6 11.8 7.2 18 7.2C24.2 7.2 29.4 10.6 33.5 18C29.4 25.4 24.2 28.8 18 28.8C11.8 28.8 6.6 25.4 2.5 18Z" fill={`url(#${id}-a)`} />
      <circle cx="18" cy="18" r="7.4" fill={`url(#${id}-b)`} />
      <circle cx="18" cy="18" r="4.2" fill="#7C2D12" />
      <circle cx="20.6" cy="15.6" r="1.5" fill="#FFFFFF" />
      <path d="M28.5 3.5V6.5M27 5H30M9 27.5V30.5M7.5 29H10.5" stroke="#FDBA74" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}