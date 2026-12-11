/**
 * Display projection shared by the memory page and the model-facing context.
 *
 * The memory page caps a row title at 24 characters and hides internal words
 * (tool names, paths, session ids) behind neutral fallbacks. `memory_context`
 * must show the same title for the same entry, otherwise a user comparing the
 * page with the model's answer sees two names for one memory. Keeping the
 * heuristics here is what makes "the list and the context agree" a property of
 * the data rather than of two copies that happen to match today.
 *
 * Nothing in this module reads or writes the filesystem; it is a pure
 * projection over one parsed entry.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-display
 */

import { normalizeMemoryType } from './memoryTypeNames.ts'
import type { AnyMemoryEntry } from './memoryTypes.ts'

/** Title budget for one memory row (design §22.3: short, ≤20 characters). */
export const MEMORY_TITLE_MAX_CHARS = 24

/** Collapse whitespace and cap one display line. */
export function clipMemoryLine(value: string, max = 80): string {
  const clean = value.replace(/\s+/gu, ' ').trim()
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`
}

/** A technical token that should never be the first thing a reader sees in a row. */
export function looksTechnicalMemoryValue(value: string): boolean {
  if (/[\\/]|session-|kb_[a-z]|\.md\b|\bSOP\b|[a-z]+_[a-z]+/iu.test(value)) return true
  // Long all-ASCII kebab/underscore tokens are internal identifiers, not titles.
  return value.trim().length > 12 && /^[a-z0-9._-]+$/u.test(value.trim())
}

/** 旧类型值（pitfall）归一成当前类型，投影函数据此窄化。 */
function normalizedEntry(entry: AnyMemoryEntry): AnyMemoryEntry {
  const type = normalizeMemoryType(entry.type)
  return type === undefined || type === entry.type ? entry : { ...entry, type } as AnyMemoryEntry
}

/** Short, non-technical fallback for entries written before displayTitle existed. */
export function memoryEntryFallbackTitle(entry: AnyMemoryEntry): string {
  entry = normalizedEntry(entry)
  switch (entry.type) {
    case 'preference':
      return clipMemoryLine(looksTechnicalMemoryValue(entry.value) ? entry.topic : entry.value, 20)
    case 'lesson':
      return looksTechnicalMemoryValue(entry.errorSignature) ? '踩坑记录' : clipMemoryLine(entry.errorSignature, 20)
    case 'episodic': {
      if (entry.tags?.includes('SOP评估')) return '方法评估'
      if (entry.tags?.includes('SOP晋升')) return '方法晋升'
      if (entry.tags?.includes('idle')) return '空闲触发'
      if (entry.tags?.includes('compaction')) return '压缩触发'
      if (entry.tags?.includes('dream')) return '记忆整理'
      return '情景记录'
    }
    case 'fact':
      return looksTechnicalMemoryValue(entry.key) ? '事实记录' : clipMemoryLine(entry.key, 20)
    case 'sop':
      return clipMemoryLine(entry.title, 20)
  }
}

/** The table's 「记忆」 column: a short user-facing title, never an internal id. */
export function memoryEntryTitle(entry: AnyMemoryEntry): string {
  if (typeof entry.displayTitle === 'string' && entry.displayTitle.trim() !== '') {
    return clipMemoryLine(entry.displayTitle, MEMORY_TITLE_MAX_CHARS)
  }
  return memoryEntryFallbackTitle(entry)
}

/** The detail drawer's editable content, in a type-appropriate shape. */
export function memoryEntryContent(entry: AnyMemoryEntry): string {
  entry = normalizedEntry(entry)
  switch (entry.type) {
    case 'preference':
      return entry.value
    case 'lesson':
      return entry.solution
    case 'episodic':
      return entry.summary
    case 'fact':
      return entry.statement
    case 'sop':
      return entry.steps.map((step, index) => `${String(index + 1)}. ${step}`).join('\n')
  }
}

/** One display summary line: a single sentence, capped around 60 characters. */
export const MEMORY_SUMMARY_MAX_CHARS = 60

/**
 * The first sentence of a text as ONE display line: whitespace collapsed, cut at
 * the first sentence terminator (。！？!?), capped at {@link MEMORY_SUMMARY_MAX_CHARS}
 * characters with an ellipsis. Never contains a newline, so a graph block can
 * show it as the second line under the title.
 */
export function firstMemorySentence(value: string, max = MEMORY_SUMMARY_MAX_CHARS): string {
  const clean = value.replace(/\s+/gu, ' ').trim()
  if (clean === '') return ''
  // An ASCII period only ends a sentence when followed by a space or the end,
  // so `e.g.` inside a sentence does not cut it in half.
  const match = /^.*?(?:[。！？!?]|\.(?=\s|$))/u.exec(clean)
  let sentence = match === null ? clean : match[0]
  if (sentence.length > max) sentence = `${sentence.slice(0, max - 1)}…`
  return sentence
}

/**
 * One entry's display summary: the episodic summary, else the type-appropriate
 * content field, else the free body — reduced to one capped sentence. Shared by
 * the memory graph writer (manifest display cache) and any read surface that
 * shows a one-line preview, so both agree on the same sentence.
 */
export function memoryEntrySummary(entry: AnyMemoryEntry): string {
  entry = normalizedEntry(entry)
  // A SOP's one-liner is its trigger (the condition that fires it). The numbered
  // steps projection ("1. …") would otherwise cut at the "1." list marker, since
  // a period followed by a space reads as a sentence terminator.
  const content = entry.type === 'sop'
    ? (entry.trigger || entry.steps[0] || entry.title)
    : memoryEntryContent(entry)
  const body = typeof entry.body === 'string' ? entry.body : ''
  return firstMemorySentence(content.trim() !== '' ? content : body)
}

/**
 * 一条记忆 entry 的可检索全文（标题 + 各类型内容字段 + 标签 + 自由正文）。
 *
 * 索引把每条 entry 作为一个原子 chunk 写入 FTS，chunk.content 用这段文本，
 * 使 memory_search 的 BM25 召回与 kb_search 命中同一套正文。它是派生投影，
 * 不是第二份事实源：正文事实源仍是 entry 文件。
 *
 * 检索面比展示正文宽：fact/preference/lesson 的 aliases（中英别名）与
 * Sources 证据段的人读引文（entry.evidence 剥 raw 指针）都进这段文本——
 * 跨语言召回与「词只在证据里」的查询靠它们命中；展示正文不受影响。
 */
export function memoryEntrySearchText(entry: AnyMemoryEntry): string {
  entry = normalizedEntry(entry)
  const parts: string[] = [memoryEntryTitle(entry)]
  switch (entry.type) {
    case 'preference':
      parts.push(entry.topic, entry.value)
      // 中英别名进检索正文（lesson 同款机制）：单语偏好的另一语问法靠它命中。
      if (entry.aliases !== undefined) parts.push(entry.aliases.join(' '))
      break
    case 'lesson':
      parts.push(entry.errorSignature, entry.context, entry.solution)
      if (entry.appliesTo !== undefined) parts.push(entry.appliesTo.join(' '))
      // 中英别名/同义触发词进检索正文，拉高纯 BM25 召回下限。
      if (entry.aliases !== undefined) parts.push(entry.aliases.join(' '))
      break
    case 'episodic':
      parts.push(entry.summary)
      if (entry.request !== undefined) parts.push(entry.request)
      if (entry.outcome !== undefined) parts.push(entry.outcome)
      break
    case 'fact':
      parts.push(entry.key, entry.statement)
      if (entry.scope !== undefined) parts.push(entry.scope)
      // 中英别名进检索正文（lesson 同款机制）：单语事实的另一语问法靠它命中。
      if (entry.aliases !== undefined) parts.push(entry.aliases.join(' '))
      break
    case 'sop':
      parts.push(entry.title, entry.trigger, entry.steps.join('\n'))
      if (entry.tools !== undefined) parts.push(entry.tools.join(' '))
      if (entry.successCriteria !== undefined) parts.push(entry.successCriteria.join(' '))
      break
  }
  if (entry.tags !== undefined) parts.push(entry.tags.join(' '))
  if (entry.app !== undefined) parts.push(entry.app)
  if (entry.scenario !== undefined) parts.push(entry.scenario)
  if (typeof entry.body === 'string' && entry.body.trim() !== '') parts.push(entry.body.trim())
  // Sources 证据段入检索：来源快照标题 + 人读引文（剥 raw session-id/seq 前缀，
  // 纯指针剥完为空则跳过）。评测发现「汇报风格」只在证据引文里，正文查不到。
  if (entry.sourceLabel !== undefined && entry.sourceLabel.trim() !== '') parts.push(entry.sourceLabel.trim())
  for (const item of entry.evidence ?? []) {
    const quote = humanizeMemoryEvidence(item)
    if (quote !== '') parts.push(quote)
  }
  return parts.filter(part => part.trim() !== '').join('\n')
}

/**
 * 一条记忆 entry 的干净正文投影（md 降噪后的「正文」事实源）。
 *
 * 只渲染用户内容：各类型的内容字段 + 自由正文，绝不带 id/createdAt/privacy/
 * sourceSession/sourceSeqs/tags/evidence/supersedes 等元信息 frontmatter——那些
 * 由 SQLite kb_memory_meta 承接。与模型上下文投影 {@link personalEntryBody} 同形，
 * 但额外保留自由正文，供人读。结构化无损回读走 SQLite entry_json，不解析本投影。
 */
export function renderMemoryEntryBody(entry: AnyMemoryEntry): string {
  entry = normalizedEntry(entry)
  const lines: string[] = []
  switch (entry.type) {
    case 'preference':
      if (entry.app !== undefined && entry.app !== '') lines.push(`app: ${entry.app}`)
      lines.push(`topic: ${entry.topic}`, entry.value)
      break
    case 'lesson':
      lines.push(`error: ${entry.errorSignature}`, `context: ${entry.context}`, `solution: ${entry.solution}`)
      if (entry.appliesTo !== undefined && entry.appliesTo.length > 0) lines.push(`applies to: ${entry.appliesTo.join(', ')}`)
      if (entry.aliases !== undefined && entry.aliases.length > 0) lines.push(`aliases: ${entry.aliases.join(', ')}`)
      break
    case 'fact':
      if (entry.scope !== undefined && entry.scope !== '') lines.push(`scope: ${entry.scope}`)
      lines.push(`key: ${entry.key}`, `statement: ${entry.statement}`)
      break
    case 'episodic':
      lines.push(`summary: ${entry.summary}`)
      if (entry.request !== undefined && entry.request !== '') lines.push(`request: ${entry.request}`)
      if (entry.outcome !== undefined && entry.outcome !== '') lines.push(`outcome: ${entry.outcome}`)
      break
    case 'sop':
      lines.push(`status: ${entry.status}; version: ${String(entry.version)}`, `trigger: ${entry.trigger}`, 'steps:')
      lines.push(...entry.steps.map((step, index) => `${String(index + 1)}. ${step}`))
      if (entry.successCriteria !== undefined && entry.successCriteria.length > 0) {
        lines.push('success criteria:', ...entry.successCriteria.map(item => `- ${item}`))
      }
      if (entry.tools !== undefined && entry.tools.length > 0) lines.push(`tools: ${entry.tools.join(', ')}`)
      break
  }
  if (typeof entry.body === 'string' && entry.body.trim() !== '') lines.push('', entry.body.trim())
  return lines.join('\n')
}

/**
 * Display source label. The snapshot written at record time wins; then the
 * scenario/app the guardian knew; only then the neutral label. A raw session id
 * is never used as the label.
 *
 * The neutral fallback follows the display locale through the SAME dictionary
 * the Sources projection uses (历史会话 ↔ History), so a list row and the
 * entry's own Sources section never disagree about the language.
 */
export function memoryEntrySourceLabel(entry: AnyMemoryEntry, locale?: MemorySourcesLocale): string {
  const label = entry.sourceLabel?.trim()
  if (label !== undefined && label !== '') return label
  const scenario = entry.scenario?.trim()
  if (scenario !== undefined && scenario !== '') return scenario
  const app = entry.app?.trim()
  if (app !== undefined && app !== '') return app
  return MEMORY_SOURCES_COPY[locale ?? 'zh'].fallback
}

/** When the remembered thing happened; falls back to `createdAt`. */
export function memoryEntrySourceTime(entry: AnyMemoryEntry): string {
  return entry.sourceTime ?? entry.createdAt
}

/** Last update, used for deterministic ordering. */
export function memoryEntryUpdatedAt(entry: AnyMemoryEntry): string {
  return entry.updatedAt ?? entry.createdAt
}

// ---------------------------------------------------------------------------
// Sources 人读投影（host md 渲染与记忆页共用；locale 跟随 DSH 设置语言）
// ---------------------------------------------------------------------------

/** Sources 投影的语言；zh 为缺省（读不到设置语言时的兜底）。 */
export type MemorySourcesLocale = 'zh' | 'en'

/** Sources 标签词典：来源/时间/证据/替代 ↔ Source/Time/Evidence/Supersedes。 */
export const MEMORY_SOURCES_COPY: Record<MemorySourcesLocale, {
  source: string
  time: string
  evidence: string
  supersedes: string
  fallback: string
}> = {
  zh: { source: '来源', time: '时间', evidence: '证据', supersedes: '替代', fallback: '历史会话' },
  en: { source: 'Source', time: 'Time', evidence: 'Evidence', supersedes: 'Supersedes', fallback: 'History' },
}

/** 把一个开放的 locale 标签（如 `zh-CN` / `en-US`）归一到 Sources 词典语言。 */
export function memorySourcesLocale(locale?: string): MemorySourcesLocale {
  return typeof locale === 'string' && locale.trim().toLowerCase().startsWith('en') ? 'en' : 'zh'
}

/**
 * 证据指针前缀：短 session id / 完整 session-id / seq 号 / 角色词的组合，
 * 如 `934c76da USER seq4975：`、`934c76da seq3725 USER：`、`seq3940 ASSISTANT：`、
 * `ASST seq2261 `、`session-acec1089 seq 21 tool/result: `、`seq43725/43726：`。
 * seq 号是必需核心：纯 commit hash 或散文开头不会被误剥。
 */
const SESSION_TOKEN = String.raw`(?:session-[0-9a-z][0-9a-z-]*|[0-9a-f]{8})`
const ROLE_TOKEN = String.raw`(?:USER|ASSISTANT|ASST|SYSTEM)`
const TOOL_TOKEN = String.raw`(?:tool[-/ ]?result|edit)`
const SEQ_TOKEN = String.raw`seq\s*\d+(?:\s*[/、,，]\s*\d+)*`
const RAW_EVIDENCE_PREFIX = new RegExp(
  String.raw`^(?:${SESSION_TOKEN}\s+)?(?:${ROLE_TOKEN}\s+)?${SEQ_TOKEN}(?:\s+(?:${ROLE_TOKEN}|${TOOL_TOKEN}))?(?:\s*[:：])?\s*`,
  'iu',
)

/**
 * 剥离一条证据的 raw session-id/seq 前缀，只保留人读引文。
 * 无指针前缀的条目（路径、散文）原样保留；剥完为空返回 ''（调用方跳过，
 * raw 指针仍完整保存在 SQLite entry_json，不上人读面）。
 */
export function humanizeMemoryEvidence(item: string): string {
  return item.replace(RAW_EVIDENCE_PREFIX, '').trim()
}

/** 记忆 id 的人读短形式：`mem-<uuid>` 只留前 8 位 hex，绝不上完整 uuid。 */
export function shortMemoryId(id: string): string {
  const match = /^mem-([0-9a-f]{8})/iu.exec(id.trim())
  if (match !== null) return `mem-${match[1] as string}`
  return clipMemoryLine(id, 12)
}

/** Sources 投影选项：语言 + 被替代条目的人读标题（权威可解析时）。 */
export interface MemorySourcesOptions {
  locale?: MemorySourcesLocale
  /** 被替代条目的可读标题；缺省时 supersedes 显示短 id。 */
  supersededTitle?: string
}

/**
 * 一条 entry 的 Sources 人读 bullet 行（不含 `## Sources` 标题与 marker）。
 * host 的 per-entry md 渲染与记忆页详情共用这一份投影，保证两处同形。
 * 证据逐条成 bullet 且剥离 raw 指针；supersedes 显示标题/短 id 而非长 uuid。
 */
export function memorySourcesLines(entry: AnyMemoryEntry, options: MemorySourcesOptions = {}): string[] {
  const locale = options.locale ?? 'zh'
  const copy = MEMORY_SOURCES_COPY[locale]
  const sep = locale === 'en' ? ': ' : '：'
  const label = entry.sourceLabel?.trim() || entry.scenario?.trim() || entry.app?.trim() || copy.fallback
  const lines = [`- ${copy.source}${sep}${label}`, `- ${copy.time}${sep}${entry.sourceTime ?? entry.createdAt}`]
  const evidence = (entry.evidence ?? []).map(humanizeMemoryEvidence).filter(item => item !== '')
  if (evidence.length > 0) {
    lines.push(`- ${copy.evidence}${sep.trimEnd()}`)
    for (const item of evidence) lines.push(`  - ${item}`)
  }
  if (entry.supersedes !== undefined && entry.supersedes !== '') {
    const display = options.supersededTitle?.trim() || shortMemoryId(entry.supersedes)
    lines.push(`- ${copy.supersedes}${sep}${display}`)
  }
  return lines
}
