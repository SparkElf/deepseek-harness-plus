/**
 * Pure type-name model: the five semantic memory types, the legacy-value
 * mapping and the row-lifecycle enum. No Node imports — the client bundle
 * imports this through `memoryDisplay.ts`, so it must stay platform-free.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-type-names
 */

/** The five memory types. No other type is added; see the design §15.1. */
export const MEMORY_TYPES = ['preference', 'lesson', 'episodic', 'fact', 'sop'] as const
export type MemoryType = typeof MEMORY_TYPES[number]

/** Legacy type values still accepted on read; migration rewrites them. */
export const LEGACY_MEMORY_TYPES: Readonly<Record<string, MemoryType>> = { pitfall: 'lesson' }

/** Map a legacy type value (`pitfall`) to its current name; unknown values stay unknown. */
export function normalizeMemoryType(value: unknown): MemoryType | undefined {
  if (typeof value !== 'string') return undefined
  const legacy = LEGACY_MEMORY_TYPES[value]
  if (legacy !== undefined) return legacy
  return (MEMORY_TYPES as readonly string[]).includes(value) ? value as MemoryType : undefined
}

/** Lifecycle of one entry row: recall only reads `active` (the default). */
export const MEMORY_ENTRY_STATUSES = ['active', 'superseded', 'archived'] as const
export type MemoryEntryStatus = typeof MEMORY_ENTRY_STATUSES[number]

export const isMemoryType = (value: unknown): value is MemoryType =>
  typeof value === 'string' && (MEMORY_TYPES as readonly string[]).includes(value)

export const isMemoryEntryStatus = (value: unknown): value is MemoryEntryStatus =>
  typeof value === 'string' && (MEMORY_ENTRY_STATUSES as readonly string[]).includes(value)