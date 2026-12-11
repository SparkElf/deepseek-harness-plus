/**
 * Model argument schemas, normalization, and filter construction.
 *
 * @module @deepseek-ai/dsh-tool-session-query/input
 */

import {
  type SessionEventType,
  type SessionId as SessionIdValue,
} from '@deepseek-ai/dsh-session'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  SessionQueryError,
  type SessionAvailability,
  type SessionEventMetadataFilter,
  type SessionEventSurface,
  type SessionResultFilter,
} from '@deepseek-ai/dsh-session-query'

interface SessionSearchArgs {
  query?: string
  limit?: number
  session_ids?: string[]
  created_at_from?: string
  created_at_to?: string
  parent_session_ids?: string[]
  include_root_sessions?: boolean
  availability?: SessionAvailability[]
  event_seq_from?: number
  event_seq_to?: number
  event_time_from?: string
  event_time_to?: string
  event_types?: string[]
  event_surfaces?: SessionEventSurface[]
}

interface EventFilterInput {
  readonly seqFrom?: number | undefined
  readonly seqTo?: number | undefined
  readonly timeFrom?: string | undefined
  readonly timeTo?: string | undefined
  readonly eventTypes?: string[] | undefined
  readonly surfaces?: SessionEventSurface[] | undefined
}

const sessionSearchParameters = {
  query: { type: 'string', description: 'Optional literal full-text query over prior session history. Use specific keywords or phrases; single-character stopwords (的, a), punctuation-only, and blank queries are rejected. Omit it to list the most recent sessions by creation time instead of searching.' },
  limit: { type: 'integer', description: 'Maximum recent sessions returned when query is omitted. Defaults to 20, capped by the deployment result bound. Ignored when query is provided.' },
  session_ids: { type: 'array', items: { type: 'string' }, description: 'Optional session ids to include.' },
  created_at_from: { type: 'string', description: 'Inclusive timezone-qualified ISO 8601 creation-time lower bound.' },
  created_at_to: { type: 'string', description: 'Inclusive timezone-qualified ISO 8601 creation-time upper bound.' },
  parent_session_ids: { type: 'array', items: { type: 'string' }, description: 'Optional direct parent session ids.' },
  include_root_sessions: { type: 'boolean', description: 'Include sessions with no parent in the parent filter.' },
  availability: {
    type: 'array',
    items: { type: 'string', enum: ['live', 'persisted'] },
    description: 'Require at least one selected source availability.',
  },
  event_seq_from: { type: 'integer', description: 'Inclusive event sequence lower bound.' },
  event_seq_to: { type: 'integer', description: 'Inclusive event sequence upper bound.' },
  event_time_from: { type: 'string', description: 'Inclusive timezone-qualified ISO 8601 event-time lower bound.' },
  event_time_to: { type: 'string', description: 'Inclusive timezone-qualified ISO 8601 event-time upper bound.' },
  event_types: { type: 'array', items: { type: 'string' }, description: 'Event types to include.' },
  event_surfaces: {
    type: 'array',
    items: { type: 'string', enum: ['current', 'shadowed', 'log-only'] },
    description: 'Event surfaces to include.',
  },
} as const

const eventSearchParameters = {
  session_id: { type: 'string', description: 'Target session id. Omit for the current session.' },
  query: { type: 'string', required: true, description: 'Literal full-text query over the target session. Use specific keywords or phrases; single-character stopwords, punctuation-only, and blank queries are rejected.' },
  seq_from: { type: 'integer', description: 'Inclusive event sequence lower bound.' },
  seq_to: { type: 'integer', description: 'Inclusive event sequence upper bound.' },
  time_from: { type: 'string', description: 'Inclusive timezone-qualified ISO 8601 event-time lower bound.' },
  time_to: { type: 'string', description: 'Inclusive timezone-qualified ISO 8601 event-time upper bound.' },
  event_types: { type: 'array', items: { type: 'string' }, description: 'Event types to include.' },
  surfaces: {
    type: 'array',
    items: { type: 'string', enum: ['current', 'shadowed', 'log-only'] },
    description: 'Event surfaces to include.',
  },
} as const

const targetSessionParameter = {
  session_id: { type: 'string', description: 'Target session id. Omit for the current session.' },
} as const

function buildSessionFilters(args: SessionSearchArgs): SessionResultFilter[] {
  const filters: SessionResultFilter[] = []
  if (args.session_ids !== undefined) {
    assertNonEmptyArray('session_ids', args.session_ids)
    filters.push({ kind: 'id', values: args.session_ids.map(value => brandString<SessionIdValue>(value)) })
  }
  const created = timestampRange('created_at', args.created_at_from, args.created_at_to)
  if (created !== undefined) filters.push({ kind: 'created-at', ...created })
  if (args.availability !== undefined) {
    assertNonEmptyArray('availability', args.availability)
    filters.push({ kind: 'availability', values: args.availability })
  }
  return filters
}

function materializeParentSessionIds(values: readonly string[] | undefined): SessionIdValue[] | undefined {
  if (values === undefined) return undefined
  assertNonEmptyArray('parent_session_ids', values)
  return [...new Set(values.map(value => brandString<SessionIdValue>(value)))]
}

function buildEventFilters(input: EventFilterInput): SessionEventMetadataFilter[] {
  const filters: SessionEventMetadataFilter[] = []
  const seq = sequenceRange(input.seqFrom, input.seqTo)
  if (seq.from !== undefined || seq.to !== undefined) filters.push({ kind: 'seq', ...seq })
  const time = timestampRange('time', input.timeFrom, input.timeTo)
  if (time !== undefined) filters.push({ kind: 'time', ...time })
  if (input.eventTypes !== undefined) {
    assertNonEmptyArray('event_types', input.eventTypes)
    filters.push({ kind: 'type', values: input.eventTypes as SessionEventType[] })
  }
  if (input.surfaces !== undefined) {
    assertNonEmptyArray('surfaces', input.surfaces)
    filters.push({ kind: 'surface', values: input.surfaces })
  }
  return filters
}

function normalizeQuery(value: string): string {
  const query = value.trim().replace(/\s+/gu, ' ')
  if (query.includes('\0')) {
    throw new SessionQueryError(
      'session-search query must not contain NUL',
      'SESSION_QUERY_INVALID_QUERY',
    )
  }
  if (!hasMeaningfulQueryToken(query)) {
    throw new SessionQueryError(
      '请提供至少一个有意义的关键词后再检索：去掉「的」「a」等单字停用词、纯标点或空白后没有有效词。'
      + '回顾会话请先用 memory_search 做场景召回，再用具体关键词或时间窗调用 session_search。',
      'SESSION_QUERY_INVALID_QUERY',
    )
  }
  return query
}

/**
 * Common Chinese and English function words that carry no retrieval signal on
 * their own, including single-character stopwords (的, a). A non-stopword single
 * character (钱, C, q) is a valid keyword; an unsegmented CJK phrase stays one
 * token and is never matched against this set.
 */
const QUERY_STOPWORDS = new Set([
  'a', 'i',
  '的', '了', '着', '过', '是', '在', '有', '无', '没', '不', '别', '未',
  '我', '你', '他', '她', '它', '们', '咱', '您', '这', '那', '此', '其',
  '该', '每', '各', '某', '些', '个', '只', '条', '种', '样', '和', '与',
  '或', '及', '而', '且', '但', '因', '所', '如', '虽', '然', '于', '以',
  '为', '被', '把', '让', '给', '对', '从', '到', '向', '往', '之', '就',
  '都', '也', '还', '又', '很', '太', '最', '更', '吗', '呢', '吧', '啊',
  '啦', '嘛', '呗', '哟', '唉', '哦', '嗯', '等',
  'the', 'of', 'and', 'to', 'in', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'it', 'its', 'this', 'that', 'these', 'those', 'you', 'he', 'she', 'we', 'they',
  'what', 'which', 'who', 'whom', 'whose', 'how', 'why', 'when', 'where', 'do', 'does',
  'did', 'done', 'have', 'has', 'had', 'having', 'will', 'would', 'shall', 'should',
  'can', 'could', 'may', 'might', 'must', 'for', 'on', 'at', 'by', 'with', 'from',
  'as', 'if', 'then', 'than', 'so', 'such', 'very', 'just', 'also', 'too', 'not',
  'no', 'nor', 'or', 'but', 'yet', 'both', 'either', 'neither', 'each', 'every',
  'all', 'any', 'few', 'more', 'most', 'other', 'some', 'only', 'own', 'same',
  'about', 'into', 'over', 'after', 'before', 'between', 'during', 'without', 'within',
  '什么', '怎么', '为什么', '我们', '你们', '他们', '她们', '它们', '这个', '那个',
  '这些', '那些', '这里', '那里', '自己', '大家', '时候', '东西', '事情', '这样',
  '那样', '如何', '是否', '可以', '能够', '应该', '需要', '已经', '正在', '一下',
  '一些', '一种', '一个', '没有', '不是', '就是', '还是', '或者', '以及', '因为',
  '所以', '但是', '而且', '如果', '虽然', '然后', '于是', '不过', '只是', '总是',
  '经常', '通常', '一般', '主要', '相关', '进行', '通过', '根据', '关于', '对于',
  '由于', '为了', '除了', '随着', '作为', '成为', '出现', '存在', '具有', '包括',
  '例如', '比如', '等等', '的话', '而已', '罢了', '如此', '怎样', '怎么样', '多少',
  '几个', '哪些', '哪里', '哪儿',
])

/**
 * Whether the query keeps at least one retrieval-bearing token once whitespace,
 * punctuation, and stopwords are removed. A non-stopword single character is
 * meaningful. Tokenizing on whitespace and punctuation keeps an unsegmented CJK
 * phrase intact, so a normal multi-character Chinese query is never rejected as a
 * bag of single characters.
 */
function hasMeaningfulQueryToken(query: string): boolean {
  return query
    .split(/[\s\p{P}\p{S}]+/u)
    .some(token => token.length > 0 && !QUERY_STOPWORDS.has(token.toLowerCase()))
}

function sequenceRange(
  from: number | undefined,
  to: number | undefined,
): { from?: number; to?: number } {
  if (from !== undefined) assertNonNegativeSafeInteger('sequence lower bound', from)
  if (to !== undefined) assertNonNegativeSafeInteger('sequence upper bound', to)
  if (from !== undefined && to !== undefined && from > to) {
    throw invalidRange('sequence', 'from must be less than or equal to to')
  }
  return {
    ...from === undefined ? {} : { from },
    ...to === undefined ? {} : { to },
  }
}

function timestampRange(
  name: string,
  from: string | undefined,
  to: string | undefined,
): { from?: number; to?: number } | undefined {
  if (from === undefined && to === undefined) return undefined
  const fromTimestamp = from === undefined ? undefined : parseIsoTimestamp(`${name}_from`, from)
  const toTimestamp = to === undefined ? undefined : parseIsoTimestamp(`${name}_to`, to)
  if (
    fromTimestamp !== undefined
    && toTimestamp !== undefined
    && compareTimestamps(fromTimestamp, toTimestamp) > 0
  ) {
    throw invalidRange(name, 'from must be less than or equal to to')
  }
  return {
    ...fromTimestamp === undefined ? {} : { from: timestampLowerBound(fromTimestamp) },
    ...toTimestamp === undefined ? {} : { to: timestampUpperBound(toTimestamp) },
  }
}

const ISO_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|([+-])(\d{2}):(\d{2}))$/

interface ExactTimestamp {
  readonly millisecond: number
  /** Canonical decimal digits strictly below one millisecond; no trailing zeroes. */
  readonly remainder: string
}

function parseIsoTimestamp(name: string, value: string): ExactTimestamp {
  const match = ISO_TIMESTAMP.exec(value)
  if (match === null) {
    throw invalidRange(name, 'must be an ISO 8601 timestamp with Z or a numeric offset')
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6] ?? 0)
  const offsetHour = Number(match[10] ?? 0)
  const offsetMinute = Number(match[11] ?? 0)
  if (
    month < 1 || month > 12
    || day < 1 || day > daysInMonth(year, month)
    || hour > 23 || minute > 59 || second > 59
    || offsetHour > 23 || offsetMinute > 59
  ) {
    throw invalidRange(name, 'must be a valid ISO 8601 timestamp')
  }
  const fraction = match[7] ?? ''
  const millisecondDigits = fraction.slice(0, 3).padEnd(3, '0')
  const normalized = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}`
    + `:${match[6] ?? '00'}.${millisecondDigits}${match[8]}`
  const timestamp = Date.parse(normalized)
  if (!Number.isSafeInteger(timestamp)) {
    throw invalidRange(name, 'must be a valid ISO 8601 timestamp')
  }
  return {
    millisecond: timestamp,
    remainder: fraction.slice(3).replace(/0+$/u, ''),
  }
}

function compareTimestamps(left: ExactTimestamp, right: ExactTimestamp): number {
  if (left.millisecond !== right.millisecond) {
    return left.millisecond < right.millisecond ? -1 : 1
  }
  const length = Math.max(left.remainder.length, right.remainder.length)
  for (let index = 0; index < length; index += 1) {
    const leftDigit = left.remainder[index] ?? '0'
    const rightDigit = right.remainder[index] ?? '0'
    if (leftDigit !== rightDigit) return leftDigit < rightDigit ? -1 : 1
  }
  return 0
}

function timestampLowerBound(timestamp: ExactTimestamp): number {
  return timestamp.remainder.length === 0
    ? timestamp.millisecond
    : nextUpFinite(timestamp.millisecond)
}

function timestampUpperBound(timestamp: ExactTimestamp): number {
  return timestamp.remainder.length === 0
    ? timestamp.millisecond
    : nextDownFinite(timestamp.millisecond + 1)
}

function nextUpFinite(value: number): number {
  if (value === 0) return Number.MIN_VALUE
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, value)
  const bits = view.getBigUint64(0)
  view.setBigUint64(0, value > 0 ? bits + 1n : bits - 1n)
  return view.getFloat64(0)
}

function nextDownFinite(value: number): number {
  if (value === 0) return -Number.MIN_VALUE
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, value)
  const bits = view.getBigUint64(0)
  view.setBigUint64(0, value > 0 ? bits - 1n : bits + 1n)
  return view.getFloat64(0)
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

function invalidRange(name: string, detail: string): SessionQueryError {
  return new SessionQueryError(
    `session ${name} range ${detail}`,
    'SESSION_QUERY_INVALID_FILTER',
  )
}

function assertNonNegativeSafeInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new SessionQueryError(
      `${name} must be a non-negative safe integer`,
      'SESSION_QUERY_INVALID_FILTER',
    )
  }
}

function assertNonEmptyArray(name: string, values: readonly unknown[]): void {
  if (values.length === 0) {
    throw new SessionQueryError(
      `${name} must contain at least one value when supplied`,
      'SESSION_QUERY_INVALID_FILTER',
    )
  }
}

/** Model schemas and model-owned value normalization shared by tool operations. */
export const toolInput = {
  sessionSearchParameters,
  eventSearchParameters,
  targetSessionParameter,
  buildSessionFilters,
  materializeParentSessionIds,
  buildEventFilters,
  normalizeQuery,
  sequenceRange,
  assertNonNegativeSafeInteger,
}
