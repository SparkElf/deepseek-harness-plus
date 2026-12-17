/**
 * Shared presentation helpers for memory task cards and the agent memory-policy
 * picker: kind labels, dimension/type labels, and the one-line description
 * summarizing kind and dimensions or memory types.
 *
 * @module @sparkelf/dsh-bot-agent/client/memoryTaskView
 */
import type { MemoryTaskKindWire, MemoryTaskWire } from '../api.ts'
import type { BotLocaleKey } from './locales.ts'

/** Copy key for one memory task kind. */
export const MEMORY_TASK_KIND_LABEL: Record<MemoryTaskKindWire, BotLocaleKey> = {
  perception: 'memoryTaskKindPerception',
  extract: 'memoryTaskKindExtract',
  organize: 'memoryTaskKindOrganize',
}

/** Perception dimension copy keys (1–9). */
export const MEMORY_TASK_DIM_LABEL: Record<number, BotLocaleKey> = {
  1: 'dim1', 2: 'dim2', 3: 'dim3', 4: 'dim4', 5: 'dim5', 6: 'dim6', 7: 'dim7', 8: 'dim8', 9: 'dim9',
}

/** Five semantic memory type copy keys. */
export const MEMORY_TASK_TYPE_LABEL: Record<string, BotLocaleKey> = {
  preference: 'typePreference', lesson: 'typeLesson', fact: 'typeFact', episodic: 'typeEpisodic', sop: 'typeSop',
}

/**
 * One-line description of a memory task: kind and dims or memory types.
 * @param task - memory task.
 * @param t - locale resolver.
 * @returns the localized description line.
 */
export function memoryTaskMetaText(task: Pick<MemoryTaskWire, 'kind' | 'dims' | 'types'>, t: (key: BotLocaleKey) => string): string {
  const kind = t(MEMORY_TASK_KIND_LABEL[task.kind])
  const scope = task.kind === 'perception'
    ? `${t('memoryTaskDims')} ${task.dims.join(', ')}`
    : `${t('memoryTaskTypes')} ${task.types.map(type => t(MEMORY_TASK_TYPE_LABEL[type] ?? 'typeFact')).join(' / ')}`
  return `${kind} · ${scope}`
}
