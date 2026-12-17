/**
 * Shared presentation helpers for memory task cards and the agent memory-policy
 * picker: kind/trigger labels, trigger wording, and the one-line description
 * summarizing kind, dimensions or memory types, and trigger.
 *
 * @module @sparkelf/dsh-bot-agent/client/memoryTaskView
 */
import type { MemoryTaskKindWire, MemoryTaskTriggerWire, MemoryTaskWire } from '../api.ts'
import type { BotLocaleKey } from './locales.ts'

/** Copy key for one memory task kind. */
export const MEMORY_TASK_KIND_LABEL: Record<MemoryTaskKindWire, BotLocaleKey> = {
  perception: 'memoryTaskKindPerception',
  extract: 'memoryTaskKindExtract',
  organize: 'memoryTaskKindOrganize',
}

/** Copy key for one trigger kind. */
export const MEMORY_TASK_TRIGGER_LABEL: Record<MemoryTaskTriggerWire['kind'], BotLocaleKey> = {
  daily: 'memoryTaskTriggerDaily',
  weekly: 'memoryTaskTriggerWeekly',
  interval: 'memoryTaskTriggerInterval',
  event: 'memoryTaskTriggerEvent',
}

/** Perception dimension copy keys (1–9). */
export const MEMORY_TASK_DIM_LABEL: Record<number, BotLocaleKey> = {
  1: 'dim1', 2: 'dim2', 3: 'dim3', 4: 'dim4', 5: 'dim5', 6: 'dim6', 7: 'dim7', 8: 'dim8', 9: 'dim9',
}

/** Five semantic memory type copy keys. */
export const MEMORY_TASK_TYPE_LABEL: Record<string, BotLocaleKey> = {
  preference: 'typePreference', lesson: 'typeLesson', fact: 'typeFact', episodic: 'typeEpisodic', sop: 'typeSop',
}

/** Weekday copy keys (ISO Monday=1). */
export const MEMORY_TASK_WEEKDAY_LABEL: Record<number, BotLocaleKey> = {
  1: 'weekday1', 2: 'weekday2', 3: 'weekday3', 4: 'weekday4', 5: 'weekday5', 6: 'weekday6', 7: 'weekday7',
}

/**
 * Human summary of a task trigger.
 * @param trigger - task trigger.
 * @param t - locale resolver.
 * @returns the localized trigger text.
 */
export function memoryTaskTriggerText(
  trigger: MemoryTaskTriggerWire,
  t: (key: BotLocaleKey) => string,
): string {
  switch (trigger.kind) {
    case 'daily': return `${t('memoryTaskTriggerDaily')} ${trigger.time}`
    case 'weekly': return `${t('memoryTaskTriggerWeekly')} ${t(MEMORY_TASK_WEEKDAY_LABEL[trigger.weekday] ?? 'weekday1')} ${trigger.time}`
    case 'interval': return `${t('memoryTaskTriggerInterval')} ${String(trigger.minutes)} ${t('memoryTaskMinutesUnit')}`
    case 'event': return `${t('memoryTaskTriggerEvent')} ${trigger.event}`
  }
}

/**
 * One-line description of a memory task: kind, dims or memory types, trigger.
 * @param task - memory task.
 * @param t - locale resolver.
 * @returns the localized description line.
 */
export function memoryTaskMetaText(task: Pick<MemoryTaskWire, 'kind' | 'dims' | 'types' | 'trigger'>, t: (key: BotLocaleKey) => string): string {
  const kind = t(MEMORY_TASK_KIND_LABEL[task.kind])
  const scope = task.kind === 'perception'
    ? `${t('memoryTaskDims')} ${task.dims.join(', ')}`
    : `${t('memoryTaskTypes')} ${task.types.map(type => t(MEMORY_TASK_TYPE_LABEL[type] ?? 'typeFact')).join(' / ')}`
  return `${kind} · ${scope} · ${memoryTaskTriggerText(task.trigger, t)}`
}