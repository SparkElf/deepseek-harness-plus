/**
 * Cockpit copilot ask endpoint: lineage-scoped follow-up questions over one artifact.
 *
 * Trust model (docs/design/cockpit-copilot.md §8):
 * - DataOps owns resource permissions: the artifact HTML is fetched with the workspace
 *   credential (signed-in) or the issuer's credential (share), and every re-run goes
 *   through the same `data.query` gateway contract that validates aliases, coverage
 *   and private columns. The plugin replicates no grant policy.
 * - The plugin owns artifact-level scoping: execution sources are rebuilt from the
 *   artifact HTML's own `data-provenance` declarations, never from the request body;
 *   the seed SQL must hit a declared caliber, and a foreign resourceRef is refused.
 * - Conversations are ephemeral plugin-instance memory: never a DSH session, never disk.
 * - Credentials never enter logs, audit, SSE frames or error copy.
 *
 * @module ask
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { ArtifactApi, DataOpsError } from './api.ts'
import { readJsonBody, writeJson } from './http.ts'

/** Same-origin ask route for the signed-in DSH viewer. */
export const ASK_PATH = '/dsh-artifact-app/ask'

/** One declared query source: a DataOps resource ref bound to the SQL alias it serves. */
export interface AskSource {
  resourceRef: string
  alias: string
}

/** sql-variant provenance carried by a self-authored semantic block. */
export interface SqlProvenance {
  kind?: 'sql'
  resourceRef: string
  sql: string
  aggKey?: string
  asOf?: string
  label?: string
  sources?: AskSource[]
  key?: string
}

/** pivot-variant provenance for managed Wyn blocks (bridge-injected; execution staged). */
export interface PivotProvenance {
  kind: 'pivot'
  dashboardId: string
  datasetId: string
  scenarioId?: string
  chartType?: string
  aggKey?: string
  caliber?: string
}

export type AskProvenance = SqlProvenance | PivotProvenance

/** One caliber declaration parsed from the artifact HTML's data-provenance attributes. */
export interface CaliberDeclaration {
  resourceRef: string
  sql: string
  normalizedSql: string
  sources?: AskSource[]
  aggKey?: string
  label?: string
}

/** One ephemeral conversation turn kept for follow-up context. */
export interface AskTurn {
  question: string
  sql: string
  answer: string
}

/** One ephemeral conversation: artifact-bound, TTL-evicted, never persisted. */
export interface AskConversation {
  id: string
  artifactId: string
  provenance: SqlProvenance
  turns: AskTurn[]
  expiresAt: number
}

/** One ask failure with an HTTP status, written as JSON before the SSE stream starts. */
export class AskHttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = 'AskHttpError'
  }
}

/** Minimal structural face of the host llm service (optional, resolved per call). */
export interface AskLlmFace {
  stream(options: {
    provider: string
    model: string
    system?: string
    messages: Array<{ role: 'user'; content: Array<{ type: 'text'; text: string }> }>
    maxTokens?: number
    temperature?: number
    /** JSON-mode output constraint; host adapters whose wire protocol lacks it ignore the field and reply in prose. */
    responseFormat?: 'text' | 'json_object'
    signal?: AbortSignal
  }): AsyncIterable<{ type: string; text?: string; reason?: { kind: string; failure?: { message?: string } } }>
}

/** Minimal structural face of the host default-model service. */
export interface AskModelFace {
  currentSelection(): { provider: string; model: string }
}

/** Sliding-window rate limiter keyed by caller (IP or share token). */
export class AskRateLimiter {
  private readonly hits = new Map<string, number[]>()

  constructor(private readonly limitPerMinute: number, private readonly maxKeys = 1000) {}

  /** Record one hit; false when the key already spent its window budget. */
  take(key: string): boolean {
    const now = Date.now()
    const window = (this.hits.get(key) ?? []).filter((at) => now - at < 60_000)
    if (window.length >= this.limitPerMinute) {
      this.hits.set(key, window)
      return false
    }
    window.push(now)
    if (this.hits.size >= this.maxKeys && !this.hits.has(key)) {
      const oldest = this.hits.keys().next().value
      if (oldest !== undefined) this.hits.delete(oldest)
    }
    this.hits.set(key, window)
    return true
  }
}

/** Ephemeral conversation store owned by one plugin instance. */
export class AskConversations {
  private readonly entries = new Map<string, AskConversation>()

  constructor(
    private readonly ttlMs = 30 * 60_000,
    private readonly maxEntries = 100,
    private readonly maxTurns = 8,
  ) {}

  private prune(): void {
    const now = Date.now()
    for (const [id, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(id)
    }
  }

  /** Create one artifact-bound conversation. */
  create(artifactId: string, provenance: SqlProvenance): AskConversation {
    this.prune()
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value
      if (oldest !== undefined) this.entries.delete(oldest)
    }
    const conversation: AskConversation = {
      id: randomUUID(),
      artifactId,
      provenance,
      turns: [],
      expiresAt: Date.now() + this.ttlMs,
    }
    this.entries.set(conversation.id, conversation)
    return conversation
  }

  /** Read one live conversation; expired or unknown ids return undefined. */
  get(id: string): AskConversation | undefined {
    this.prune()
    return this.entries.get(id)
  }

  /** Append one turn, keeping only the most recent maxTurns. */
  appendTurn(id: string, turn: AskTurn): void {
    const entry = this.entries.get(id)
    if (entry === undefined) return
    entry.turns.push({ ...turn, answer: turn.answer.slice(0, 2000) })
    if (entry.turns.length > this.maxTurns) entry.turns.splice(0, entry.turns.length - this.maxTurns)
    entry.expiresAt = Date.now() + this.ttlMs
  }

  /** Drop every conversation (plugin disposer). */
  dispose(): void {
    this.entries.clear()
  }
}

/** Whether the artifact HTML carries the aiCopilot meta switch in the on position. */
export function cockpitCopilotEnabled(html: string): boolean {
  return /<meta(?=[^>]*\bname\s*=\s*["']artifact-app-ai-copilot["'])(?=[^>]*\bcontent\s*=\s*["']true["'])[^>]*>/iu.test(html)
}

/** Normalize one SQL for caliber comparison: case, whitespace and trailing semicolon. */
export function normalizeSql(sql: string): string {
  return sql.trim().replace(/;+\s*$/u, '').replace(/\s+/gu, ' ').toLowerCase()
}

const ENTITY_MAP: Record<string, string> = { '&quot;': '"', '&#34;': '"', '&apos;': "'", '&#39;': "'", '&amp;': '&', '&lt;': '<', '&gt;': '>' }

/** Decode the HTML entities a JSON attribute value can carry. */
function decodeEntities(value: string): string {
  return value.replace(/&(?:quot|#34|apos|#39|amp|lt|gt);/gu, (entity) => ENTITY_MAP[entity] ?? entity)
}

/** Read one positive string field from a parsed provenance record. */
function readString(record: Record<string, unknown>, field: string): string | undefined {
  const value = record[field]
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

/** Parse one data-provenance attribute value into a declaration; invalid JSON is skipped. */
function parseDeclaration(raw: string): CaliberDeclaration | undefined {
  let parsed: unknown
  try { parsed = JSON.parse(decodeEntities(raw)) } catch { return undefined }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const record = parsed as Record<string, unknown>
  const resourceRef = readString(record, 'resourceRef')
  const sql = readString(record, 'sql')
  if (resourceRef === undefined || sql === undefined) return undefined
  const sources = Array.isArray(record.sources)
    ? (record.sources as unknown[]).flatMap((item) => {
      if (item === null || typeof item !== 'object') return []
      const source = item as Record<string, unknown>
      const ref = readString(source, 'resourceRef')
      const alias = readString(source, 'alias')
      return ref !== undefined && alias !== undefined ? [{ resourceRef: ref, alias }] : []
    })
    : undefined
  return {
    resourceRef,
    sql,
    normalizedSql: normalizeSql(sql),
    ...(sources !== undefined && sources.length > 0 ? { sources } : {}),
    ...(readString(record, 'aggKey') !== undefined ? { aggKey: readString(record, 'aggKey') } : {}),
    ...(readString(record, 'label') !== undefined ? { label: readString(record, 'label') } : {}),
  }
}

/** Extract every caliber declaration the artifact HTML carries in data-provenance attributes. */
export function extractCaliberDeclarations(html: string): CaliberDeclaration[] {
  const declarations: CaliberDeclaration[] = []
  for (const match of html.matchAll(/\bdata-provenance\s*=\s*(?:'([^']*)'|"([^"]*)")/giu)) {
    const declaration = parseDeclaration(match[1] ?? match[2] ?? '')
    if (declaration !== undefined) declarations.push(declaration)
  }
  return declarations
}

/** Table identifiers a SQL reads: FROM/JOIN targets including comma lists. */
export function sqlTableIdentifiers(sql: string): string[] {
  const identifiers: string[] = []
  for (const match of sql.matchAll(/\b(?:from|join)\s+([a-zA-Z_][\w]*(?:\s*,\s*[a-zA-Z_][\w]*)*)/giu)) {
    for (const part of (match[1] ?? '').split(',')) {
      const identifier = part.trim()
      if (identifier !== '') identifiers.push(identifier)
    }
  }
  return identifiers
}

/** SQL guard verdict: the cleaned SQL or a refusal reason. */
export type SqlGuardResult = { ok: true; sql: string } | { ok: false; reason: string }

const FORBIDDEN_SQL = /\b(?:insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|export|outfile|into|call|exec|execute|attach|detach|vacuum|load_file)\b/iu
const MAX_ASK_SQL_LENGTH = 4000
const MAX_ASK_ROWS = 200

/**
 * Guard one model-modified SQL before it reaches the DataOps gateway:
 * single SELECT/WITH statement, no write/DDL/admin keywords, declared aliases only,
 * and a LIMIT ceiling of 200 (appended when missing, rewritten when over).
 * @param sql - the modified SQL text.
 * @param allowedAliases - aliases declared by the matched caliber's sources.
 */
export function guardAskSql(sql: string, allowedAliases: string[]): SqlGuardResult {
  let cleaned = sql.trim().replace(/;+\s*$/u, '')
  if (cleaned === '') return { ok: false, reason: '模型未返回 SQL' }
  if (cleaned.length > MAX_ASK_SQL_LENGTH) return { ok: false, reason: 'SQL 超过长度上限' }
  if (cleaned.includes(';')) return { ok: false, reason: '只允许单条语句' }
  if (!/^(?:select|with)\b/iu.test(cleaned)) return { ok: false, reason: '只允许 SELECT 查询' }
  if (FORBIDDEN_SQL.test(cleaned)) return { ok: false, reason: 'SQL 含禁止关键字' }
  const allowed = new Set(allowedAliases.map((alias) => alias.toLowerCase()))
  const identifiers = sqlTableIdentifiers(cleaned)
  if (identifiers.length === 0) return { ok: false, reason: 'SQL 缺少 FROM 来源' }
  for (const identifier of identifiers) {
    if (!allowed.has(identifier.toLowerCase())) return { ok: false, reason: 'SQL 访问了声明之外的表：' + identifier }
  }
  const limitMatch = /\blimit\s+(\d+)(\s+offset\s+\d+)?\s*$/iu.exec(cleaned)
  if (limitMatch === null) {
    cleaned += ' LIMIT ' + String(MAX_ASK_ROWS)
  } else if (Number(limitMatch[1]) > MAX_ASK_ROWS) {
    cleaned = cleaned.slice(0, limitMatch.index) + 'LIMIT ' + String(MAX_ASK_ROWS) + (limitMatch[2] ?? '')
  }
  return { ok: true, sql: cleaned }
}

/** The scoped execution context resolved from the artifact's own declarations. */
export interface AskContext {
  declaration: CaliberDeclaration
  sources: AskSource[]
  aliases: string[]
}

/**
 * Resolve the ask context: the provenance must name a declared resource and its seed
 * SQL must hit a declared caliber; execution sources come from the declaration only.
 * @param html - the artifact HTML fetched with the caller's authority.
 * @param provenance - the block context the client read.
 * @throws AskHttpError 409 when the copilot switch is off, 403 on cross-source or seed mismatch,
 *   400 when a single-source declaration cannot cover a multi-table seed.
 */
export function resolveAskContext(html: string, provenance: AskProvenance): AskContext {
  if (!cockpitCopilotEnabled(html)) throw new AskHttpError(409, '该驾驶舱未开启「问一问」')
  if (provenance.kind === 'pivot') throw new AskHttpError(501, '托管块续问通道未开通：请等待 bi-proxy 注入 bridge 落地')
  const declarations = extractCaliberDeclarations(html)
  const allowedRefs = new Set(declarations.flatMap((item) => [
    item.resourceRef,
    ...(item.sources ?? []).map((source) => source.resourceRef),
  ]))
  if (!allowedRefs.has(provenance.resourceRef)) throw new AskHttpError(403, '越源拒绝：该资源不在驾驶舱声明的数据源内')
  const normalized = normalizeSql(provenance.sql)
  const declaration = declarations.find((item) => item.resourceRef === provenance.resourceRef && item.normalizedSql === normalized)
  if (declaration === undefined) throw new AskHttpError(403, '种子 SQL 不在该驾驶舱声明的口径内')
  const identifiers = sqlTableIdentifiers(declaration.sql)
  const sources = declaration.sources ?? [{ resourceRef: declaration.resourceRef, alias: identifiers[0] ?? '' }]
  const aliases = sources.map((source) => source.alias)
  const declared = new Set(aliases.map((alias) => alias.toLowerCase()))
  if (identifiers.some((identifier) => !declared.has(identifier.toLowerCase()))) {
    throw new AskHttpError(400, '该口径声明的 sources 无法覆盖 SQL 的全部表：请在 data-provenance 写全 sources')
  }
  return { declaration, sources, aliases }
}

/** Write one SSE frame in the AG-UI event subset. */
function sse(response: ServerResponse, event: string, data: unknown): void {
  response.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n')
}

/** Collect the text of one bounded model call; `extra` carries sampling and output-format knobs. */
async function collectText(llm: AskLlmFace, route: { provider: string; model: string }, system: string, user: string, maxTokens: number, signal: AbortSignal, extra?: { temperature?: number; responseFormat?: 'text' | 'json_object' }): Promise<string> {
  let text = ''
  for await (const chunk of llm.stream({
    provider: route.provider,
    model: route.model,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
    maxTokens,
    ...(extra?.temperature === undefined ? {} : { temperature: extra.temperature }),
    ...(extra?.responseFormat === undefined ? {} : { responseFormat: extra.responseFormat }),
    signal,
  })) {
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
    if (chunk.type === 'finish' && chunk.reason?.kind === 'error') {
      throw new Error(chunk.reason.failure?.message ?? '模型调用失败')
    }
  }
  return text
}

/** Parse the first JSON object or array a model call returned. */
function parseModelJson<T>(text: string): T | undefined {
  const match = /[\[{][\s\S]*[\]}]/u.exec(text)
  if (match === null) return undefined
  try { return JSON.parse(match[0]) as T } catch { return undefined }
}

/** Read a question list from a model response, bounded to 3 non-empty strings. */
/**
 * Salvage a single SELECT/WITH statement when the model answers in prose or a code fence
 * instead of the requested JSON. The SQL guard still validates aliases/shape afterwards.
 * @param text - raw model response.
 * @returns the extracted statement, or undefined when none is present.
 */
function extractSqlFromProse(text: string): string | undefined {
  const fence = /```(?:sql)?\s*([\s\S]*?)```/iu.exec(text)
  const candidate = fence !== null ? fence[1]! : text
  const start = /\b(?:SELECT|WITH)\b/iu.exec(candidate)
  if (start === null) return undefined
  const sql = candidate.slice(start.index).split(';')[0]!.trim()
  return sql === '' ? undefined : sql
}

function readQuestions(text: string): string[] {
  const parsed = parseModelJson<unknown>(text)
  const list = Array.isArray(parsed) ? parsed : []
  const fromJson = list.flatMap((item) => typeof item === 'string' && item.trim() !== '' ? [item.trim().slice(0, 120)] : []).slice(0, 3)
  if (fromJson.length > 0) return fromJson
  const lines = text.split(/\n+/u).map((line) => line.replace(/^[\s\d.\-、)）]+/u, '').trim()).filter((line) => /[？?]$/u.test(line) && line.length <= 60)
  return [...new Set(lines)].slice(0, 3)
}

/** Truth rows capped for the popover table and the explanation prompt. */
const MAX_TABLE_ROWS = 50

/** One ask request body after validation. */
interface AskRequest {
  artifactId: string
  provenance: AskProvenance
  mode: 'suggest' | 'ask'
  question: string
  conversationId?: string
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u

/** Read and validate the ask body; throws AskHttpError on malformed input. */
export function readAskRequest(body: Record<string, unknown>): AskRequest {
  const artifactId = typeof body.artifactId === 'string' ? body.artifactId.trim() : ''
  if (!ID_PATTERN.test(artifactId)) throw new AskHttpError(400, 'artifactId 必填')
  const provenance = body.provenance
  if (provenance === null || typeof provenance !== 'object' || Array.isArray(provenance)) throw new AskHttpError(400, 'provenance 必填')
  const record = provenance as Record<string, unknown>
  if (record.kind === 'pivot') {
    const dashboardId = readString(record, 'dashboardId')
    const datasetId = readString(record, 'datasetId')
    if (dashboardId === undefined || datasetId === undefined) throw new AskHttpError(400, 'pivot provenance 缺少 dashboardId/datasetId')
    return { artifactId, provenance: { ...(record as unknown as PivotProvenance), kind: 'pivot' }, mode: 'suggest', question: '' }
  }
  const resourceRef = readString(record, 'resourceRef')
  const sql = readString(record, 'sql')
  if (resourceRef === undefined || sql === undefined) throw new AskHttpError(400, 'provenance 缺少 resourceRef/sql')
  const mode = body.mode === 'suggest' ? 'suggest' : 'ask'
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 500) : ''
  if (mode === 'ask' && question === '') throw new AskHttpError(400, 'question 必填')
  const conversationId = typeof body.conversationId === 'string' && body.conversationId !== '' ? body.conversationId : undefined
  return {
    artifactId,
    provenance: {
      kind: 'sql',
      resourceRef,
      sql,
      ...(readString(record, 'aggKey') !== undefined ? { aggKey: readString(record, 'aggKey') } : {}),
      ...(readString(record, 'asOf') !== undefined ? { asOf: readString(record, 'asOf') } : {}),
      ...(readString(record, 'label') !== undefined ? { label: readString(record, 'label') } : {}),
      ...(Array.isArray(record.sources) ? { sources: record.sources as AskSource[] } : {}),
    },
    mode,
    question,
    ...(conversationId !== undefined ? { conversationId } : {}),
  }
}

/** Everything one ask run needs; the handler resolves authority and fetches the HTML. */
export interface AskRunDeps {
  api: ArtifactApi
  conversations: AskConversations
  llm: () => AskLlmFace | undefined
  model: () => AskModelFace | undefined
  logger: { warn(message: string): void }
}

/**
 * Fetch the declared resources' column schema for the SQL-modification prompt, so a
 * time/dimension follow-up can reference columns the seed SQL does not select. Scoped to
 * the same sources the ask is allowed to touch; fail-soft to an empty hint on any error.
 * @param deps - service faces carrying the gateway client.
 * @param artifactId - cockpit whose gateway authority is used.
 * @param context - resolved ask context with the declared sources.
 * @param authorization - caller authority forwarded to the gateway.
 * @returns a `表结构：…\n` hint line, or '' when unavailable.
 */
async function fetchSchemaHint(deps: AskRunDeps, artifactId: string, context: AskContext, authorization: string): Promise<string> {
  try {
    const refs = [...new Set(context.sources.map((source) => source.resourceRef))]
    if (refs.length === 0) return ''
    const res = await deps.api.gateway(
      '/api/artifact-apps/' + encodeURIComponent(artifactId) + '/query',
      { method: 'POST', body: JSON.stringify({ operationRef: 'resource.metadata', args: { resourceRefs: refs, include: ['columns'] } }) },
      authorization,
    )
    if (res.status !== 200) return ''
    const payload = JSON.parse(res.body) as { resources?: Array<{ resourceRef?: unknown; columns?: unknown }> }
    const parts: string[] = []
    for (const resource of payload.resources ?? []) {
      const columns = Array.isArray(resource.columns) ? resource.columns as Array<Record<string, unknown>> : []
      const desc = columns
        .map((column) => `${String(column.name ?? column.columnName ?? column.column_name ?? column.field ?? '')}:${String(column.dataType ?? column.data_type ?? column.type ?? '')}`)
        .filter((entry) => !entry.startsWith(':'))
        .join(', ')
      if (desc !== '') parts.push(`${String(resource.resourceRef ?? '')} 列：${desc}`)
    }
    return parts.length === 0 ? '' : '表结构：' + parts.join('；') + '\n'
  } catch { return '' }
}

/**
 * Run one validated ask against the fetched artifact HTML and stream AG-UI events.
 * Validation failures throw AskHttpError before any SSE byte; streaming failures emit RUN_ERROR.
 * @param deps - service faces and the ephemeral store.
 * @param options - request, response, authority and the parsed ask input.
 */
export async function runAsk(deps: AskRunDeps, options: {
  request: IncomingMessage
  response: ServerResponse
  html: string
  authorization: string
  ask: AskRequest
  audit?: (detail: string) => void
}): Promise<void> {
  const { request, response, html, authorization, ask } = options
  const context = resolveAskContext(html, ask.provenance)
  const llm = deps.llm()
  const model = deps.model()
  if (llm === undefined || model === undefined) throw new AskHttpError(503, '模型服务不可用：请确认工作区已配置可用模型')
  const route = model.currentSelection()
  const provenance = ask.provenance as SqlProvenance
  const label = provenance.label ?? provenance.aggKey ?? '该指标'
  const caliber = `指标：${label}\n种子 SQL：${context.declaration.sql}\n聚合口径：${provenance.aggKey ?? '未标注'}\n数据时刻：${provenance.asOf ?? '未标注'}`

  const controller = new AbortController()
  request.on('close', () => controller.abort())

  let conversation: AskConversation | undefined
  if (ask.mode === 'ask') {
    conversation = ask.conversationId === undefined ? undefined : deps.conversations.get(ask.conversationId)
    if (ask.conversationId !== undefined && (conversation === undefined || conversation.artifactId !== ask.artifactId)) {
      throw new AskHttpError(404, '会话已过期或不属于该驾驶舱')
    }
    conversation ??= deps.conversations.create(ask.artifactId, provenance)
  }

  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  })
  const runId = randomUUID()
  const threadId = conversation?.id ?? randomUUID()
  sse(response, 'RUN_STARTED', { threadId, runId })

  const historyText = (conversation?.turns ?? [])
    .map((turn) => `问：${turn.question}\nSQL：${turn.sql}\n答：${turn.answer.slice(0, 400)}`)
    .join('\n---\n')

  try {
    if (ask.mode === 'suggest') {
      const suggestSystem = '你是驾驶舱问数助手。基于给定指标口径，生成 2-3 条用户最可能想问的中文问题（覆盖口径、环比、下钻构成、异常），每条不超过 25 字。只输出一个 JSON 字符串数组，形如 ["问题1","问题2","问题3"]，禁止解释、markdown 代码块或任何 JSON 之外的文字。'
      const suggestUser = caliber + (historyText === '' ? '' : '\n最近问答：\n' + historyText)
      let text = await collectText(llm, route, suggestSystem, suggestUser, 300, controller.signal, { responseFormat: 'json_object' })
      let questions = readQuestions(text)
      if (questions.length === 0) {
        options.audit?.(`suggest json retry raw=${text.slice(0, 120)}`)
        text = await collectText(llm, route, suggestSystem + '\n上次输出不是合法 JSON 数组。务必只输出 JSON 字符串数组，不要任何其他文字。', suggestUser, 300, controller.signal, { responseFormat: 'json_object' })
        questions = readQuestions(text)
      }
      if (questions.length === 0) throw new Error('模型未返回有效推荐问题')
      sse(response, 'CUSTOM', { name: 'suggestions', value: { questions } })
      sse(response, 'RUN_FINISHED', { threadId, runId })
      response.end()
      options.audit?.('mode=suggest ok')
      return
    }

    // ask: modify the seed SQL within the declared aliases, guard it, then execute for truth.
    const schemaHint = await fetchSchemaHint(deps, ask.artifactId, context, authorization)
    const modifySystem = '你是驾驶舱问数助手。把用户问题翻译成对种子 SQL 的改参：只改维度、过滤、时间窗或聚合口径，可用「表结构」列出的列（含种子 SQL 未选中的列，如时间列）。硬约束：单条 SELECT（可 WITH）；FROM/JOIN 只能逐字使用给定 alias，不得访问其他表；结尾 LIMIT 不超过 200；口径类问题原样返回种子 SQL。只输出一个 JSON 对象，形如 {"sql":"SELECT ... LIMIT 200"}，sql 值为单条 SELECT 字符串；禁止解释、markdown 代码块或任何 JSON 之外的文字。'
    const modifyUser = `${caliber}\n可用 alias：${context.aliases.join(', ')}\n${schemaHint}用户问题：${ask.question}` + (historyText === '' ? '' : '\n最近问答：\n' + historyText)
    let modifyText = await collectText(llm, route, modifySystem, modifyUser, 600, controller.signal, { temperature: 0, responseFormat: 'json_object' })
    let modified = parseModelJson<{ sql?: unknown }>(modifyText)
    let modifySql = typeof modified?.sql === 'string' ? modified.sql : extractSqlFromProse(modifyText)
    if (modifySql === undefined) {
      options.audit?.(`modify json retry raw=${modifyText.slice(0, 160)}`)
      modifyText = await collectText(llm, route, modifySystem + '\n上次输出不是合法 JSON。务必只输出 {"sql":"..."} 单个 JSON 对象，不要任何其他文字。', modifyUser, 600, controller.signal, { temperature: 0.3, responseFormat: 'json_object' })
      modified = parseModelJson<{ sql?: unknown }>(modifyText)
      modifySql = typeof modified?.sql === 'string' ? modified.sql : extractSqlFromProse(modifyText)
    }
    if (modifySql === undefined) throw new Error('模型未返回有效 SQL')
    const guarded = guardAskSql(modifySql, context.aliases)
    if (!guarded.ok) throw new Error(guarded.reason)

    const toolCallId = randomUUID()
    sse(response, 'TOOL_CALL_START', { toolCallId, toolCallName: 'execute_sql' })
    sse(response, 'TOOL_CALL_ARGS', { toolCallId, delta: JSON.stringify({ sql: guarded.sql }) })
    const gateway = await deps.api.gateway(
      '/api/artifact-apps/' + encodeURIComponent(ask.artifactId) + '/query',
      { method: 'POST', body: JSON.stringify({ operationRef: 'data.query', args: { sources: context.sources, sql: guarded.sql, maxRows: MAX_ASK_ROWS } }) },
      authorization,
    )
    sse(response, 'TOOL_CALL_END', { toolCallId })
    if (gateway.status !== 200) {
      let message = '取数失败（HTTP ' + String(gateway.status) + '）'
      try {
        const payload = JSON.parse(gateway.body) as { message?: unknown; error?: unknown }
        if (typeof payload.message === 'string') message = payload.message
        else if (typeof payload.error === 'string') message = payload.error
      } catch { /* keep the HTTP message */ }
      throw new Error(message)
    }
    const payload = JSON.parse(gateway.body) as { columns?: unknown; rows?: unknown; rowCount?: unknown }
    const columns = Array.isArray(payload.columns)
      ? payload.columns.map((column) => typeof column === 'string' ? column : (column as { name?: unknown })?.name ?? String(column))
      : []
    const rows = Array.isArray(payload.rows) ? payload.rows.slice(0, MAX_TABLE_ROWS) : []
    const asOf = new Date().toISOString()
    sse(response, 'CUSTOM', { name: 'truth-table', value: { columns, rows, sql: guarded.sql, asOf, rowCount: typeof payload.rowCount === 'number' ? payload.rowCount : rows.length } })

    const messageId = randomUUID()
    sse(response, 'TEXT_MESSAGE_START', { messageId, role: 'assistant' })
    let answer = ''
    for await (const chunk of llm.stream({
      provider: route.provider,
      model: route.model,
      system: '你是驾驶舱问数助手。基于真值表用中文简洁回答用户问题，150 字以内。数字只能来自真值表，不得编造；说明本次改参相对种子口径改了什么。真值表为空时如实说明无数据。',
      messages: [{ role: 'user', content: [{ type: 'text', text: `${caliber}\n用户问题：${ask.question}\n本次 SQL：${guarded.sql}\n真值表（列：${JSON.stringify(columns)}）：${JSON.stringify(rows)}` + (historyText === '' ? '' : '\n最近问答：\n' + historyText) }] }],
      maxTokens: 800,
      signal: controller.signal,
    })) {
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
        answer += chunk.text
        sse(response, 'TEXT_MESSAGE_CONTENT', { messageId, delta: chunk.text })
      }
      if (chunk.type === 'finish' && chunk.reason?.kind === 'error') {
        throw new Error(chunk.reason.failure?.message ?? '模型调用失败')
      }
    }
    sse(response, 'TEXT_MESSAGE_END', { messageId })
    if (conversation !== undefined) deps.conversations.appendTurn(conversation.id, { question: ask.question, sql: guarded.sql, answer })

    const followText = await collectText(llm, route,
      '你是驾驶舱问数助手。基于刚完成的问答，生成 2-3 条值得继续追问的中文问题，每条不超过 25 字。只输出 JSON 字符串数组，不要解释。',
      `${caliber}\n刚问：${ask.question}\n刚答：${answer.slice(0, 600)}`,
      300, controller.signal)
    const followUps = readQuestions(followText)
    if (followUps.length > 0) sse(response, 'CUSTOM', { name: 'follow-ups', value: { questions: followUps, conversationId: threadId } })
    sse(response, 'RUN_FINISHED', { threadId, runId })
    response.end()
    options.audit?.('mode=ask ok')
  } catch (error) {
    if (controller.signal.aborted) {
      response.end()
      options.audit?.('mode=' + ask.mode + ' aborted')
      return
    }
    const message = error instanceof Error ? error.message : String(error)
    deps.logger.warn('artifact-app: ask run failed: ' + message)
    sse(response, 'RUN_ERROR', { message })
    response.end()
    options.audit?.('mode=' + ask.mode + ' error')
  }
}

/** Everything the ask routes need from the plugin instance. */
export interface AskRouteDeps extends AskRunDeps {
  ctx: Context
  rate: AskRateLimiter
}

/** Caller IP for rate limiting, honoring the proxy chain's first hop. */
function callerKey(request: IncomingMessage): string {
  const forwarded = request.headers['x-forwarded-for']
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim()
  return first || request.socket.remoteAddress || 'unknown'
}

/** Fetch the artifact HTML with the workspace credential, mapping DataOps denials to ask errors. */
export async function fetchArtifactHtml(api: ArtifactApi, artifactId: string, version?: number): Promise<string> {
  try {
    return (await api.getAppHtml(artifactId, version)).html
  } catch (error) {
    if (error instanceof DataOpsError) throw new AskHttpError(error.status === 404 ? 404 : error.status, error.message)
    throw error
  }
}

/**
 * Register the signed-in ask route.
 * @param deps - plugin context, API client, config, ephemeral store and rate limiter.
 */
export function registerAskRoute(deps: AskRouteDeps): void {
  const { ctx, api, rate } = deps
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ASK_PATH,
    handler: async (request, response) => {
      if (request.method !== 'POST') { writeJson(response, 405, { error: 'POST only' }); return }
      try {
        if (!rate.take('ip:' + callerKey(request))) throw new AskHttpError(429, '提问过于频繁，请稍后再试')
        const body = await readJsonBody(request, 64 * 1024)
        const ask = readAskRequest(body)
        const html = await fetchArtifactHtml(api, ask.artifactId)
        const authorization = 'Bearer ' + await api.token()
        await runAsk(deps, { request, response, html, authorization, ask })
      } catch (error) {
        if (response.headersSent) { response.end(); return }
        if (error instanceof AskHttpError) { writeJson(response, error.status, { error: error.message }); return }
        if (error instanceof DataOpsError) { writeJson(response, error.status, { error: error.message }); return }
        writeJson(response, 500, { error: error instanceof Error ? error.message : String(error) })
      }
    },
  }), 'artifact-app: ask route')
}
