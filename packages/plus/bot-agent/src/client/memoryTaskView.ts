/**
 * Shared presentation helpers for memory task cards and the agent memory-policy
 * picker: kind labels, dimension/type labels, the one-line introduction summary,
 * and the kind/dimensions meta line.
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

/** Maximum length of the prompt-derived fallback summary. */
const PROMPT_SUMMARY_MAX_LENGTH = 60

/** First line and sentence of a prompt, shortened for a one-line summary. */
function promptSummary(prompt: string): string {
  const line = prompt.trim().split(/\r?\n/u, 1)[0]?.trim() ?? ''
  if (line === '') return ''
  const sentenceEnd = line.search(/[。！？]|[.!?](?:\s|$)/u)
  const sentence = sentenceEnd === -1 ? line : line.slice(0, sentenceEnd + 1).trim()
  return sentence.length > PROMPT_SUMMARY_MAX_LENGTH
    ? `${sentence.slice(0, PROMPT_SUMMARY_MAX_LENGTH - 1)}…`
    : sentence
}

/**
 * Meta line of a memory task: kind and dims or memory types. Card rows show it
 * in the hover tooltip; the visible second line comes from `memoryTaskSummary`.
 * @param task - memory task.
 * @param t - locale resolver.
 * @returns the localized meta line.
 */
export function memoryTaskMetaText(task: Pick<MemoryTaskWire, 'kind' | 'dims' | 'types'>, t: (key: BotLocaleKey) => string): string {
  const kind = t(MEMORY_TASK_KIND_LABEL[task.kind])
  const scope = task.kind === 'perception'
    ? `${t('memoryTaskDims')} ${task.dims.join(', ')}`
    : `${t('memoryTaskTypes')} ${task.types.map(type => t(MEMORY_TASK_TYPE_LABEL[type] ?? 'typeFact')).join(' / ')}`
  return `${kind} · ${scope}`
}

/**
 * One-line introduction shown under a memory task's title: its own
 * `description` when set, otherwise the first sentence of its prompt, and the
 * kind/dimensions meta line only when both are empty.
 * @param task - memory task.
 * @param t - locale resolver.
 * @returns the localized summary line.
 */
export function memoryTaskSummary(
  task: Pick<MemoryTaskWire, 'description' | 'prompt' | 'kind' | 'dims' | 'types'>,
  t: (key: BotLocaleKey) => string,
): string {
  const description = task.description.trim()
  if (description !== '') return description
  const fallback = promptSummary(task.prompt)
  if (fallback !== '') return fallback
  return memoryTaskMetaText(task, t)
}
