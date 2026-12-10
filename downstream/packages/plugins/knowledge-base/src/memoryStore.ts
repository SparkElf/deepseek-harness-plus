/**
 * Personal memory layout: pure per-entry files plus the raw daily logs.
 *
 * ```text
 * <root>/
 * ├── 记忆日志/YYYY-MM-DD.md   # raw extraction + audit, append-only
 * ├── preference/<id>.md      # one current preference per file (merge key: app+topic)
 * ├── lesson/<id>.md          # one current lesson per file (merge key: errorSignature)
 * ├── fact/<id>.md            # one current fact per file (merge key: app+scope+kind+key)
 * ├── scenes/<id>.md          # derived scene views (graph-owned, not memory entries)
 * ├── 遗忘记录.md             # append-only tombstone/audit for user-forgotten entries
 * └── SOP/<slug>.md           # one executable draft per file, versioned
 * ```
 *
 * The daily log and the tombstone record are the append-only surfaces. The three
 * deduplicating types live ONE ENTRY PER FILE: an upsert replaces the old
 * effective value and never leaves two ACTIVE files for the same merge key, so
 * "what is true now" has one home. A superseded entry keeps its file but carries
 * `status: superseded` + `supersededBy`, so recall (which reads active rows only)
 * never sees it while the replacement chain stays auditable. Old values also
 * remain in the daily log. The legacy `pitfall/` directory is read as `lesson`
 * until {@link MemoryStore.migrateToPerEntry} moves it. The
 * legacy aggregate files (`偏好.md` / `踩坑.md` / `事实.md`) are no longer read or
 * written; {@link MemoryStore.migrateToPerEntry} backs them up and deletes them.
 * {@link renderAggregateView} survives only as an optional pure export for
 * callers that want a combined view; it never touches disk. A SOP has its own
 * lifecycle and version; promoting it into a skill deletes the SOP file
 * (the guardian owns that step).
 *
 * Every write is atomic (`tmp` + `rename`, shared with `memoryBindings.ts`) and
 * runs the same entry validation as the model, including the "secret means a
 * credentialRef, never a value" rule. Single-writer assumption: the guardian
 * session is the only process writing one personal memory root.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-store
 */

import { copyFile, mkdir, readFile, readdir, rmdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parseSimpleYaml, stringifySimpleYaml, writeFileAtomic } from './memoryBindings.ts'
import { MEMORY_MIGRATE_BACKUP_PREFIX } from './viewMetadata.ts'
import { recoverMemoryEntryFromCleanFile, type MemoryEntryRecoveryHints } from './memoryRecovery.ts'
import {
  memoryEntryTitle,
  memorySourcesLines,
  renderMemoryEntryBody,
  type MemorySourcesLocale,
  type MemorySourcesOptions,
} from './memoryDisplay.ts'
import {
  MEMORY_ENTRY_MARKER,
  MEMORY_SOURCES_MARKER,
  assertValidMemoryEntry,
  isSafeMemorySlug,
  isSopStatus,
  newMemoryId,
  normalizeMemoryType,
  parseMemoryEntries,
  serializeMemoryEntry,
  type AnyMemoryEntry,
  type AppId,
  type Fact,
  type FactInput,
  type FactKind,
  type Lesson,
  type LessonInput,
  type MemoryOrigin,
  type MemoryEntryInput,
  type MemoryEntryStatus,
  type MemoryType,
  type MemoryValidationIssue,
  type Preference,
  type PreferenceInput,
  type Privacy,
  type Sop,
  type SopInput,
  type SopStatus,
} from './memoryTypes.ts'

/** Directory holding one append-only document per day. */
export const MEMORY_LOG_DIR = '记忆日志'
/** Directory holding one SOP draft per file. */
export const MEMORY_SOP_DIR = 'SOP'
/** 主动感知根目录：9 维子目录存放感知观察条目（设计 §5.1，目录表达维度）。 */
export const MEMORY_PERCEPTION_DIR = '主动感知'
/** 9 个感知维度子目录名（下标=维度-1）；5 语义类型锁死，维度由目录+tags 表达。 */
export const PERCEPTION_DIM_DIRS = [
  '01-主线与目标', '02-行为规律与摩擦', '03-跨主题关联',
  '04-认知与盲区', '05-情绪与负荷', '06-工具与环境',
  '07-外部信息流', '08-社会与协作', '09-反馈与信任',
] as const
/** 维度号（1–9）→ 子目录名；越界即错（唯一写入入口校验）。 */
export function perceptionDimDir(dim: number): string {
  if (!Number.isInteger(dim) || dim < 1 || dim > PERCEPTION_DIM_DIRS.length) {
    throw new MemoryStoreError('invalid-option', `perception dim must be an integer 1–9, got ${JSON.stringify(dim)}`)
  }
  return PERCEPTION_DIM_DIRS[dim - 1]!
}
/** dims 语法糖：维度 N → glob `主动感知/0N-*`（SQLite GLOB 的 `*` 跨 `/`，命中维度目录下条目文件）。 */
export function perceptionDimGlob(dim: number): string {
  return `${MEMORY_PERCEPTION_DIR}/${String(dim).padStart(2, '0')}-*`
}
/** 路径是否落在主动感知目录下（聚类排除/开关召回排除用）。 */
export function isPerceptionPath(relPath: string): boolean {
  return relPath === MEMORY_PERCEPTION_DIR || relPath.startsWith(MEMORY_PERCEPTION_DIR + '/')
}
/** Default memory tree folder inside a personal scope. */
export const PERSONAL_MEMORY_FOLDER = '个人记忆图谱'

/** 一次迁移备份的相对目录名；知识树按该前缀整体排除（viewMetadata）。 */
export function migrateBackupRel(stamp: string): string {
  return `${MEMORY_MIGRATE_BACKUP_PREFIX}${stamp}`
}
/** LEGACY aggregate filename; no longer read or written. Migration backs it up and deletes it. */
export const MEMORY_PREFERENCE_FILE = '偏好.md'
/** LEGACY aggregate filename; no longer read or written. Migration backs it up and deletes it. */
export const MEMORY_PITFALL_FILE = '踩坑.md'
/** LEGACY aggregate filename; no longer read or written. Migration backs it up and deletes it. */
export const MEMORY_FACT_FILE = '事实.md'
/** Append-only tombstone/audit document for user-forgotten entries. */
export const MEMORY_FORGET_FILE = '遗忘记录.md'
/** 原子写失败且 meta 回滚也失败时的残留状态审计（纯文件，不依赖 SQLite）。 */
const MEMORY_WRITE_AUDIT_FILE = '记忆写入审计.md'
/** Marker that starts one tombstone record. */
export const MEMORY_FORGET_MARKER = '<!-- memory:forget -->'

/**
 * per-entry 布局：三类去重记忆（偏好/踩坑/事实）每条 entry 一个文件，
 * path = `<type>/<id>.md`（目录名即类型，文件名即 entry id）。这是唯一的
 * 正文权威布局；旧聚合文件（偏好.md/踩坑.md/事实.md）不再读、不再写，
 * 由 migrateToPerEntry 备份后删除。旧 `pitfall/` 目录按 lesson 双读，迁移时搬成 `lesson/`。
 */
export const MEMORY_ENTRY_DIRS = { preference: 'preference', lesson: 'lesson', fact: 'fact' } as const
export type PerEntryMemoryType = keyof typeof MEMORY_ENTRY_DIRS
/** 旧类型目录 → 当前目录（pitfall→lesson）；读取兼容 + 迁移搬运。 */
export const LEGACY_ENTRY_DIRS: Readonly<Record<string, PerEntryMemoryType>> = { pitfall: 'lesson' }
/** per-entry 文件相对路径（path=id，type 目录）。 */
export function memoryEntryRelPath(type: PerEntryMemoryType, id: string): string {
  return `${MEMORY_ENTRY_DIRS[type]}/${id}.md`
}
/** 判断一个相对路径是否是 per-entry 文件。 */
export function isPerEntryPath(relPath: string): boolean {
  const segs = relPath.split('/')
  if (segs.length === 2) {
    return (segs[0] === 'preference' || segs[0] === 'lesson' || segs[0] === 'fact' || segs[0] === 'pitfall')
      && segs[1]!.endsWith('.md')
  }
  // 三段感知路径：主动感知/0N-维度/<id>.md（设计 §5.5 索引接入②）。
  return segs.length === 3
    && segs[0] === MEMORY_PERCEPTION_DIR
    && /^0[1-9]-/u.test(segs[1]!)
    && segs[2]!.endsWith('.md')
}
/** 召回只读 active 行；缺省 status 视为 active（旧数据兼容）。 */
export function entryIsActive(entry: { status?: string }): boolean {
  return entry.status === undefined || entry.status === 'active'
}

/** 把 Sources 的替代显示（短 id / 标题 / 完整 id）解析成唯一 entry id；歧义即未解析。 */
function resolveSupersedesDisplay(display: string, universe: ReadonlyMap<string, AnyMemoryEntry>): string | undefined {
  const trimmed = display.trim()
  if (universe.has(trimmed)) return trimmed
  if (/^mem-[0-9a-f]{8}$/iu.test(trimmed)) {
    const matches = [...universe.keys()].filter(id => id.toLowerCase().startsWith(trimmed.toLowerCase()))
    return matches.length === 1 ? matches[0] : undefined
  }
  const byTitle = [...universe.values()].filter(entry => memoryEntryTitle(entry) === trimmed)
  return byTitle.length === 1 ? byTitle[0]!.id : undefined
}

/** per-entry 文件里「## Sources」段的界定 marker，读取时剥离以免回写累积。 */
export { MEMORY_SOURCES_MARKER }

/**
 * 元信息权威 seam（SQLite kb_memory_meta）。注入后 md 降噪为零 frontmatter 的
 * 「正文 + ## Sources」，元信息+结构化内容由 SQLite 承接、write 即 populated；
 * 读取面以 SQLite 为权威 join md 正文，未迁移文件回退 frontmatter（双读）。
 * 缺省（无 seam）保持旧的全 frontmatter 文件布局，作兼容/回退与测试基线。
 */
export interface MemoryMetaSeam {
  /** 一条 entry 的权威结构化记录；未落库返回 undefined（调用方回退 frontmatter）。 */
  getEntry(id: string): Promise<AnyMemoryEntry | undefined>
  /** 某 owner 全部权威 entry（entry_json 已落库），按 id 键控。 */
  listEntries(): Promise<Map<string, AnyMemoryEntry>>
  /** 写入/更新权威行；rootRelPath 是相对记忆根的路径，seam 自行映射 owner/全路径。 */
  putEntry(entry: AnyMemoryEntry, rootRelPath: string): Promise<void>
  /** 删除权威行（遗忘/被替代）。 */
  removeEntry(id: string): Promise<void>
}

/** Store construction options; `now` is injectable for deterministic tests. */
export interface MemoryStoreOptions {
  now?: () => Date
  meta?: MemoryMetaSeam
  /** Sources 人读投影的语言（DSH 设置语言）；缺省 zh。 */
  locale?: MemorySourcesLocale
}

/** Why a store operation failed before or during a write. */
export type MemoryStoreErrorCode =
  | 'invalid-root'
  | 'unsafe-path'
  | 'invalid-log-date'
  | 'invalid-memory-file'
  | 'duplicate-id'
  | 'sop-exists'
  | 'sop-not-found'
  | 'sop-terminal'
  | 'invalid-status-transition'
  | 'not-found'
  | 'duplicate-key'
  | 'invalid-patch'
  | 'invalid-option'

export class MemoryStoreError extends Error {
  readonly code: MemoryStoreErrorCode

  constructor(code: MemoryStoreErrorCode, message: string) {
    super(message)
    this.name = 'MemoryStoreError'
    this.code = code
  }
}

export interface AppendLogOptions {
  /** Override the document date (`YYYY-MM-DD`); otherwise `sourceTime` or the clock decides. */
  date?: string
}

export interface AppendLogResult { id: string; date: string; path: string }
export interface PreferenceUpsertResult { id: string; path: string; created: boolean; superseded?: string }
export interface LessonUpsertResult { id: string; path: string; created: boolean; merged: boolean }
export interface FactUpsertResult {
  id: string
  path: string
  created: boolean
  superseded?: string
  /** True when a different statement replaced the same fact key without an explicit supersede. */
  conflict: boolean
}
export interface SopWriteResult { sop: Sop; path: string }
export interface SopUpdateResult { sop: Sop; path: string }

/** Fields `updateSop` may change; everything else is immutable per version. */
export interface SopPatch {
  title?: string
  trigger?: string
  steps?: string[]
  tools?: string[]
  successCriteria?: string[]
  evidence?: string[]
  status?: SopStatus
  privacy?: Privacy
  tags?: string[]
  app?: AppId
  scenario?: string
  sourceLabel?: string
  sourceSeqs?: number[]
  origin?: MemoryOrigin
  /** Skill name/path written when the SOP is promoted. */
  promotedTo?: string[]
}

/** One entry plus the document it was read from (relative to the memory root). */
export type ListedMemoryEntry = AnyMemoryEntry & { path: string }

/** Result of forgetting one entry. */
export interface ForgetEntryResult {
  id: string
  /** Whether the entry existed and was removed from its source document. */
  removed: boolean
  /** Whether a tombstone/audit record was appended. */
  tombstoned: boolean
}

/**
 * Correctable fields of one existing entry.
 *
 * `id`, `type`, `createdAt`, document path, SOP slug/version and lifecycle
 * status are immutable here. Merge-key fields are accepted for a correction but
 * must not collide with another current entry. Unknown keys are rejected so a
 * route typo cannot silently do nothing.
 */
export interface MemoryEntryPatch {
  // Common metadata
  privacy?: Privacy
  app?: AppId
  scenario?: string
  taskType?: string
  entities?: string[]
  sourceSession?: string
  sourceTime?: string
  sourceLabel?: string
  sourceSeqs?: number[]
  origin?: MemoryOrigin
  tags?: string[]
  evidence?: string[]
  credentialRef?: string
  supersedes?: string
  /** Row lifecycle correction (active/superseded/archived); recall reads active only. */
  status?: MemoryEntryStatus
  supersededBy?: string
  body?: string
  // Preference
  topic?: string
  value?: string
  // Lesson
  errorSignature?: string
  context?: string
  solution?: string
  appliesTo?: string[]
  aliases?: string[]
  // Episodic
  summary?: string
  request?: string
  outcome?: string
  sopUsed?: string[]
  promotedTo?: string[]
  // Fact
  factKind?: FactKind
  key?: string
  statement?: string
  scope?: string
  // SOP (slug, version and status stay owned by the SOP lifecycle)
  title?: string
  trigger?: string
  steps?: string[]
  tools?: string[]
  successCriteria?: string[]
}

/** Internal document classification for re-rendering after an edit/removal. */
type DocumentKind = 'preference' | 'lesson' | 'fact' | 'log' | 'sop'

interface LocatedEntry {
  entry: AnyMemoryEntry
  path: string
  kind: DocumentKind
  doc: ReadDocument
}

/** One daily log file in the index. */
export interface MemoryLogSummary { date: string; path: string; entries: number }

/** The current personal-memory snapshot, rebuilt from files on demand. */
export interface MemoryIndex {
  root: string
  preferences: Preference[]
  lessons: Lesson[]
  facts: Fact[]
  sops: Sop[]
  logs: MemoryLogSummary[]
  /** Parse problems in existing files; writes refuse to overwrite a file with issues. */
  issues: MemoryValidationIssue[]
}

interface ReadDocument {
  exists: boolean
  text: string
  entries: AnyMemoryEntry[]
  issues: MemoryValidationIssue[]
}

const PREFERENCE_HEADER = '# 偏好\n\n> 记忆守护会话维护的当前有效偏好。按 topic 去重；旧值留在记忆日志里。'
const LESSON_HEADER = '# 踩坑\n\n> 记忆守护会话维护的当前有效教训（lesson，原踩坑）。按 errorSignature 去重；解决方案更新会合并证据。'
const FACT_HEADER = '# 事实\n\n> 记忆守护会话维护的当前有效事实。按 app / scope 分节；同键冲突会覆盖旧值并标记 supersedes。'

const isErrnoCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null
  && 'code' in error
  && (error as { code?: unknown }).code === code

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Stable JSON for "did this change" comparisons, independent of key order. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(item => stableJson(item)).join(',')}]`
  if (isRecord(value)) {
    const keys = Object.keys(value).filter(key => value[key] !== undefined).sort()
    return `{${keys.map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** Identity of an entry's content, ignoring generated versioning fields. */
function contentKey(entry: AnyMemoryEntry): string {
  // path 是读取时附加的定位字段（per-entry 文件），不属于内容身份，比较时一并剔除。
  const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, supersedes: _supersedes, path: _path, ...content } =
    entry as AnyMemoryEntry & { path?: string }
  return stableJson(content)
}

/** Copy defined patch fields only; an explicit `undefined` never erases stored data. */
function applyDefined<T extends object>(base: T, patch: Partial<T>): T {
  const result = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    ;(result as Record<string, unknown>)[key] = value
  }
  return result
}

const unionSorted = (left?: string[], right?: string[]): string[] | undefined => {
  const values = [...new Set([...(left ?? []), ...(right ?? [])])].sort()
  return values.length > 0 ? values : undefined
}

const PRIVACY_RANK: Record<Privacy, number> = { normal: 0, private: 1, sensitive: 2, secret: 3 }

/** Keep the stricter of two privacy labels when merging an existing entry. */
const stricterPrivacy = (left: Privacy, right: Privacy): Privacy =>
  PRIVACY_RANK[right] >= PRIVACY_RANK[left] ? right : left

/** Local calendar date (`YYYY-MM-DD`) for a moment; personal days are local, not UTC. */
function localDateOf(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function isValidLogDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value)
  if (match === null) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function slugifyTitle(title: string): string {
  return title
    .trim()
    .replace(/[\\/:*?"<>|#\u0000-\u001f\u007f]+/gu, '-')
    .replace(/\s+/gu, '-')
    .replace(/^[.\-]+|[.\-]+$/gu, '')
    .slice(0, 80)
}

function renderDocument(header: string, entries: readonly AnyMemoryEntry[]): string {
  const body = entries.map(entry => serializeMemoryEntry(entry)).join('\n')
  return body === '' ? `${header}\n` : `${header}\n\n${body}`
}

function renderFactDocument(entries: readonly Fact[]): string {
  const groups = new Map<string, Fact[]>()
  for (const entry of entries) {
    const key = `${entry.app ?? '通用'}\u0000${entry.scope ?? '全局'}`
    const bucket = groups.get(key)
    if (bucket === undefined) groups.set(key, [entry])
    else bucket.push(entry)
  }
  const lines = [FACT_HEADER, '']
  for (const key of [...groups.keys()].sort()) {
    const [app, scope] = key.split('\u0000') as [string, string]
    lines.push(`## ${app} · ${scope}`, '')
    for (const entry of groups.get(key) ?? []) lines.push(serializeMemoryEntry(entry))
  }
  return `${lines.join('\n').replace(/\n+$/u, '')}\n`
}

/**
 * per-entry 文件的人类可读来源段：标签跟随 locale（zh/en），证据剥离 raw
 * session-id/seq 前缀逐条成 bullet，supersedes 显示标题/短 id。原始指针与长
 * uuid 只留在 frontmatter/SQLite 权威，不上人读面。
 */
function renderSourcesSection(entry: AnyMemoryEntry, options: MemorySourcesOptions = {}): string {
  return `## Sources\n${memorySourcesLines(entry, options).join('\n')}\n`
}

/** 渲染一个 per-entry 文件：entry frontmatter+正文，再附 ## Sources 段（marker 界定）。 */
function renderPerEntryFile(entry: AnyMemoryEntry, options: MemorySourcesOptions = {}): string {
  const base = serializeMemoryEntry(entry).replace(/\n+$/u, '')
  return `${base}\n\n${MEMORY_SOURCES_MARKER}\n${renderSourcesSection(entry, options)}`
}

/** 读取 per-entry 文件前剥离 ## Sources 段，避免回写时累积进 body。 */
function stripSourcesSection(text: string): string {
  const at = text.indexOf(MEMORY_SOURCES_MARKER)
  return at < 0 ? text : `${text.slice(0, at).replace(/\n+$/u, '')}\n`
}

/** 干净 md（零 frontmatter）判定：不含 entry marker 即已降噪。 */
function isCleanMemoryFile(text: string): boolean {
  return !text.includes(MEMORY_ENTRY_MARKER)
}

/**
 * 渲染降噪后的 per-entry 文件：标题 + 干净正文 + ## Sources，零 frontmatter、零
 * entry marker。id/type 由路径（目录=类型、文件名=id）承载，元信息权威在 SQLite。
 */
function renderCleanPerEntryFile(entry: AnyMemoryEntry, options: MemorySourcesOptions = {}): string {
  const body = renderMemoryEntryBody(entry).replace(/\n+$/u, '')
  return `# ${memoryEntryTitle(entry)}\n\n${body}\n\n${MEMORY_SOURCES_MARKER}\n${renderSourcesSection(entry, options)}`
}

/** 降噪后的聚合派生视图：标题 + 每条干净正文，零 frontmatter（纯派生，不承载权威）。 */
function renderCleanDocument(header: string, entries: readonly AnyMemoryEntry[]): string {
  const body = entries.map(entry => `## ${memoryEntryTitle(entry)}\n\n${renderMemoryEntryBody(entry)}`).join('\n\n')
  return body === '' ? `${header}\n` : `${header}\n\n${body}\n`
}

/** 降噪后的事实聚合视图：保留 app · scope 分节，节内每条干净正文。 */
function renderCleanFactDocument(entries: readonly Fact[]): string {
  const groups = new Map<string, Fact[]>()
  for (const entry of entries) {
    const key = `${entry.app ?? '通用'}\u0000${entry.scope ?? '全局'}`
    const bucket = groups.get(key)
    if (bucket === undefined) groups.set(key, [entry])
    else bucket.push(entry)
  }
  const lines = [FACT_HEADER, '']
  for (const key of [...groups.keys()].sort()) {
    const [app, scope] = key.split('\u0000') as [string, string]
    lines.push(`## ${app} · ${scope}`, '')
    for (const entry of groups.get(key) ?? []) {
      lines.push(`### ${memoryEntryTitle(entry)}`, '', renderMemoryEntryBody(entry), '')
    }
  }
  return `${lines.join('\n').replace(/\n+$/u, '')}\n`
}

/** Options for the optional aggregate view export. */
export interface AggregateViewOptions {
  /** True renders the zero-frontmatter clean projection (SQLite-authority layout). */
  clean?: boolean
}

/**
 * Optional pure export: render one type's current entries as a combined view.
 *
 * The aggregate FILES are retired -- the store never reads or writes them and
 * migration deletes them. This function survives only for callers that want a
 * combined human-readable projection (an export, a report); it returns a string
 * and never touches disk, so it cannot become a second authority.
 */
export function renderAggregateView(
  type: PerEntryMemoryType,
  entries: readonly AnyMemoryEntry[],
  options: AggregateViewOptions = {},
): string {
  const clean = options.clean ?? false
  if (type === 'preference') {
    const sorted = sortPreferences(entries as Preference[])
    return clean ? renderCleanDocument(PREFERENCE_HEADER, sorted) : renderDocument(PREFERENCE_HEADER, sorted)
  }
  if (type === 'lesson') {
    const sorted = sortLessons(entries as Lesson[])
    return clean ? renderCleanDocument(LESSON_HEADER, sorted) : renderDocument(LESSON_HEADER, sorted)
  }
  const sorted = sortFacts(entries as Fact[])
  return clean ? renderCleanFactDocument(sorted) : renderFactDocument(sorted)
}

function sortPreferences(entries: Preference[]): Preference[] {
  return [...entries].sort((left, right) => {
    const leftKey = `${left.app ?? ''}\u0000${left.topic}`
    const rightKey = `${right.app ?? ''}\u0000${right.topic}`
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0
  })
}

function sortLessons(entries: Lesson[]): Lesson[] {
  const key = (entry: Lesson): string => entry.errorSignature.trim().toLowerCase()
  return [...entries].sort((left, right) => {
    const leftKey = key(left)
    const rightKey = key(right)
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0
  })
}

function sortFacts(entries: Fact[]): Fact[] {
  const key = (entry: Fact): string => [entry.app ?? '', entry.scope ?? '', entry.factKind, entry.key.trim()].join('\u0000')
  return [...entries].sort((left, right) => {
    const leftKey = key(left)
    const rightKey = key(right)
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0
  })
}

/** Lifecycle: draft may be tested or dropped; testing may promote or drop; promoted/dropped end. */
const SOP_TRANSITIONS: Record<SopStatus, readonly SopStatus[]> = {
  draft: ['draft', 'testing', 'dropped'],
  testing: ['testing', 'promoted', 'dropped'],
  promoted: [],
  dropped: [],
}

const COMMON_PATCH_FIELDS = new Set([
  'privacy', 'app', 'scenario', 'taskType', 'entities', 'sourceSession', 'sourceTime',
  'displayTitle', 'sourceLabel', 'sourceSeqs', 'origin', 'tags', 'evidence', 'credentialRef', 'supersedes',
  'status', 'supersededBy', 'body',
])

/** Fields `updateEntry` accepts for each type; anything else is a route bug. */
const PATCH_FIELDS: Record<MemoryType, ReadonlySet<string>> = {
  preference: new Set([...COMMON_PATCH_FIELDS, 'topic', 'value', 'aliases']),
  lesson: new Set([...COMMON_PATCH_FIELDS, 'errorSignature', 'context', 'solution', 'appliesTo', 'aliases']),
  episodic: new Set([...COMMON_PATCH_FIELDS, 'summary', 'request', 'outcome', 'sopUsed', 'promotedTo']),
  fact: new Set([...COMMON_PATCH_FIELDS, 'factKind', 'key', 'statement', 'scope', 'aliases']),
  sop: new Set([...COMMON_PATCH_FIELDS, 'title', 'trigger', 'steps', 'tools', 'successCriteria']),
}

const ENTRY_TYPE_RANK: Record<MemoryType, number> = {
  preference: 0,
  lesson: 1,
  fact: 2,
  episodic: 3,
  sop: 4,
}

/** Merge key for the three deduplicating surfaces; other types have none. */
function mergeKeyOf(entry: AnyMemoryEntry): string | undefined {
  switch (entry.type) {
    case 'preference':
      return `${entry.app ?? ''}\u0000${entry.topic.trim()}`
    case 'lesson':
      return entry.errorSignature.trim().toLowerCase()
    case 'fact':
      return [entry.app ?? '', entry.scope ?? '', entry.factKind, entry.key.trim()].join('\u0000')
    default:
      return undefined
  }
}

/** Newest-first, then fixed type order and id. */
function compareListedEntries(left: ListedMemoryEntry, right: ListedMemoryEntry): number {
  const leftTime = left.updatedAt ?? left.createdAt
  const rightTime = right.updatedAt ?? right.createdAt
  if (leftTime !== rightTime) return leftTime < rightTime ? 1 : -1
  const type = ENTRY_TYPE_RANK[left.type] - ENTRY_TYPE_RANK[right.type]
  if (type !== 0) return type
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0
}

/** Short, non-secret line for the tombstone audit. */
function summarizeEntry(entry: AnyMemoryEntry): string {
  const value = entry.type === 'preference'
    ? entry.value
    : entry.type === 'lesson'
      ? entry.solution
      : entry.type === 'fact'
        ? entry.statement
        : entry.type === 'episodic'
          ? entry.summary
          : entry.title
  const clean = value.replace(/\s+/gu, ' ').trim()
  return clean.length <= 200 ? clean : `${clean.slice(0, 199)}…`
}

/**
 * One personal memory root. All methods are async and write atomically; the
 * returned paths are `/`-separated and relative to the root.
 */
export class MemoryStore {
  private readonly root: string
  private readonly clock: () => Date
  private readonly meta: MemoryMetaSeam | undefined
  private readonly locale: MemorySourcesLocale

  constructor(root: string, options: MemoryStoreOptions = {}) {
    if (typeof root !== 'string' || root.trim() === '') {
      throw new MemoryStoreError('invalid-root', 'memory root must be a non-empty path')
    }
    this.root = root
    this.clock = options.now ?? ((): Date => new Date())
    this.meta = options.meta
    this.locale = options.locale ?? 'zh'
  }

  /** Absolute root this store writes under. */
  get memoryRoot(): string { return this.root }

  private now(): string { return this.clock().toISOString() }

  private absolute(relPath: string): string {
    return join(this.root, ...relPath.split('/'))
  }

  private async readDocument(relPath: string): Promise<ReadDocument> {
    const absolute = this.absolute(relPath)
    let text: string
    try {
      text = await readFile(absolute, 'utf8')
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) {
        return { exists: false, text: '', entries: [], issues: [] }
      }
      throw error
    }
    const parsed = parseMemoryEntries(text)
    return { exists: true, text, entries: parsed.entries, issues: parsed.issues }
  }

  /** A write must not silently repair or clobber a file that already has issues. */
  private assertWritable(doc: ReadDocument, relPath: string): void {
    if (doc.issues.length === 0) return
    throw new MemoryStoreError(
      'invalid-memory-file',
      `${relPath} has ${String(doc.issues.length)} parse issue(s): ${doc.issues[0]?.message ?? 'unknown'}`,
    )
  }

  private entriesOfType<T extends AnyMemoryEntry['type']>(
    doc: ReadDocument,
    type: T,
  ): Extract<AnyMemoryEntry, { type: T }>[] {
    return doc.entries.filter((entry): entry is Extract<AnyMemoryEntry, { type: T }> => entry.type === type)
  }

  private materialize(input: MemoryEntryInput): AnyMemoryEntry {
    const now = this.now()
    // 旧类型值兼容：pitfall 写入归一成 lesson（读取/迁移同映射）。
    const normalizedType = normalizeMemoryType(input.type) ?? input.type
    const base = {
      ...input,
      type: normalizedType,
      id: input.id ?? newMemoryId(),
      createdAt: input.createdAt ?? now,
      privacy: input.privacy ?? 'private',
    }
    const entry: AnyMemoryEntry = normalizedType === 'sop'
      ? {
        ...base,
        type: 'sop',
        slug: (input as SopInput).slug ?? slugifyTitle((input as SopInput).title),
        status: (input as SopInput).status ?? 'draft',
        version: (input as SopInput).version ?? 1,
      } as Sop
      : (base as AnyMemoryEntry)
    assertValidMemoryEntry(entry)
    return entry
  }

  /**
   * Append one raw entry to the day document `记忆日志/YYYY-MM-DD.md`.
   *
   * The date comes from `options.date`, else the `YYYY-MM-DD` prefix of
   * `sourceTime`, else the store clock. The generated id is unique; an explicit
   * duplicate id in the same day document is refused.
   */
  async appendLog(input: MemoryEntryInput, options: AppendLogOptions = {}): Promise<AppendLogResult> {
    const entry = this.materialize(input)
    let date: string
    if (options.date !== undefined) {
      if (!isValidLogDate(options.date)) {
        throw new MemoryStoreError('invalid-log-date', `log date must be a real YYYY-MM-DD date, got ${JSON.stringify(options.date)}`)
      }
      date = options.date
    } else {
      const sourceDate = /^(\d{4}-\d{2}-\d{2})/u.exec(entry.sourceTime ?? '')?.[1]
      date = sourceDate !== undefined && isValidLogDate(sourceDate) ? sourceDate : localDateOf(this.clock())
    }
    const relPath = `${MEMORY_LOG_DIR}/${date}.md`
    const doc = await this.readDocument(relPath)
    this.assertWritable(doc, relPath)
    if (doc.entries.some(existing => existing.id === entry.id)) {
      throw new MemoryStoreError('duplicate-id', `memory id ${entry.id} already exists in ${relPath}`)
    }
    const header = `# 记忆日志 ${date}\n\n> 原始抽取与审计；按时间追加，不在此处编辑。`
    const content = doc.exists
      ? `${doc.text.replace(/\n+$/u, '')}\n\n${serializeMemoryEntry(entry)}`
      : `${header}\n\n${serializeMemoryEntry(entry)}`
    await writeFileAtomic(this.absolute(relPath), content)
    return { id: entry.id, date, path: relPath }
  }

  /**
   * 读某类型的当前 entry：只读 per-entry 文件 + SQLite 元信息权威。旧聚合文件
   * 不再参与读取（未迁移的遗留聚合由 migrateToPerEntry 一次性搬走并删除）。
   * 读取容忍解析问题（汇总到 issues），写入路径据此拒绝。
   * lesson 双读旧 `pitfall/` 目录（迁移前兼容）；默认只返回 status=active 的行，
   * superseded/archived 留在磁盘供审计，不进召回。
   */
  private async readTypeEntries(
    type: PerEntryMemoryType,
    includeInactive = false,
  ): Promise<{ entries: ListedMemoryEntry[]; issues: MemoryValidationIssue[] }> {
    const issues: MemoryValidationIssue[] = []
    const byId = new Map<string, ListedMemoryEntry>()
    // 元信息权威（SQLite）：注入 seam 时以 entry_json 为权威 join md 正文。
    const metaById = this.meta === undefined ? undefined : await this.meta.listEntries()
    // 当前目录优先；lesson 再读旧 pitfall 目录（同 id 以当前目录为准）。
    const dirs = [MEMORY_ENTRY_DIRS[type], ...(type === 'lesson' ? ['pitfall'] : [])]
    for (const dir of dirs) {
      let names: string[] = []
      try {
        names = (await readdir(this.absolute(dir), { withFileTypes: true }))
          .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
          .map(entry => entry.name).sort()
      } catch (error) {
        if (!isErrnoCode(error, 'ENOENT') && !isErrnoCode(error, 'ENOTDIR')) throw error
      }
      for (const name of names) {
        const relPath = `${dir}/${name}`
        const id = name.slice(0, -3)
        if (byId.has(id)) continue
        // per-entry 权威：SQLite entry_json 优先；缺失（未迁移）回退 frontmatter。
        const metaEntry = metaById?.get(id)
        const metaType = metaEntry === undefined ? undefined : normalizeMemoryType(metaEntry.type)
        if (metaEntry !== undefined && metaType === type) {
          if (includeInactive || entryIsActive(metaEntry)) byId.set(id, { ...metaEntry, type, path: relPath } as ListedMemoryEntry)
          continue
        }
        let text: string
        try {
          text = await readFile(this.absolute(relPath), 'utf8')
        } catch (error) {
          if (isErrnoCode(error, 'ENOENT')) continue
          throw error
        }
        const parsed = parseMemoryEntries(stripSourcesSection(text))
        issues.push(...parsed.issues)
        for (const entry of parsed.entries) {
          if (entry.type === type && (includeInactive || entryIsActive(entry))) byId.set(entry.id, { ...entry, path: relPath })
        }
      }
    }
    return { entries: [...byId.values()], issues }
  }

  /**
   * 读主动感知观察条目：`主动感知/<维度子目录>/<id>.md`，递归一层。
   * 与 readTypeEntries 同构的权威 join（SQLite entry_json 优先，frontmatter 回退），
   * 但不按类型目录过滤——观察条目取现成 5 语义类型之一（fact/episodic 为主），
   * 类型随 entry 自身。默认只返回 active；感知条目默认进召回池（strength=reference）。
   */
  private async readPerceptionEntries(includeInactive = false): Promise<{ entries: ListedMemoryEntry[]; issues: MemoryValidationIssue[] }> {
    const issues: MemoryValidationIssue[] = []
    const byId = new Map<string, ListedMemoryEntry>()
    const metaById = this.meta === undefined ? undefined : await this.meta.listEntries()
    let dimDirs: string[] = []
    try {
      dimDirs = (await readdir(this.absolute(MEMORY_PERCEPTION_DIR), { withFileTypes: true }))
        .filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
    } catch (error) {
      if (!isErrnoCode(error, 'ENOENT') && !isErrnoCode(error, 'ENOTDIR')) throw error
    }
    for (const dimDir of dimDirs) {
      const dirRel = `${MEMORY_PERCEPTION_DIR}/${dimDir}`
      let names: string[] = []
      try {
        names = (await readdir(this.absolute(dirRel), { withFileTypes: true }))
          .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
          .map(entry => entry.name).sort()
      } catch (error) {
        if (!isErrnoCode(error, 'ENOENT') && !isErrnoCode(error, 'ENOTDIR')) throw error
      }
      for (const name of names) {
        const relPath = `${dirRel}/${name}`
        const id = name.slice(0, -3)
        if (byId.has(id)) continue
        const metaEntry = metaById?.get(id)
        if (metaEntry !== undefined) {
          if (includeInactive || entryIsActive(metaEntry)) byId.set(id, { ...metaEntry, path: relPath } as ListedMemoryEntry)
          continue
        }
        let text: string
        try {
          text = await readFile(this.absolute(relPath), 'utf8')
        } catch (error) {
          if (isErrnoCode(error, 'ENOENT')) continue
          throw error
        }
        const parsed = parseMemoryEntries(stripSourcesSection(text))
        issues.push(...parsed.issues)
        for (const entry of parsed.entries) {
          if (includeInactive || entryIsActive(entry)) byId.set(entry.id, { ...entry, path: relPath })
        }
      }
    }
    return { entries: [...byId.values()], issues }
  }

  /** 写一个 per-entry 文件（path=id），返回相对路径。注入 seam 时降噪为零 frontmatter 并落 SQLite 权威。 */
  private async writePerEntryFile(type: PerEntryMemoryType, entry: AnyMemoryEntry): Promise<string> {
    const relPath = memoryEntryRelPath(type, entry.id)
    const sources = await this.sourcesOptionsFor(entry)
    if (this.meta === undefined) {
      await writeFileAtomic(this.absolute(relPath), renderPerEntryFile(entry, sources))
    } else {
      await this.writePerEntryAtomic(type, entry, relPath, renderCleanPerEntryFile(entry, sources))
    }
    return relPath
  }

  /**
   * 写一条主动感知观察条目（memory_record dim=1–9）：per-entry 文件落
   * `主动感知/0N-维度/<id>.md`，系统并 tags=[perception, dim-N]（目录+tags 单一事实源）。
   * 观察是带时点的信号：追加式新 id，不做跨目录 merge-key 去重（语义去重归守护 LLM）；
   * 生命周期复用现成 status。SOP 不是观察类型（自有目录+晋升链），拒绝。
   */
  async writePerceptionEntry(input: MemoryEntryInput, dim: number): Promise<{ id: string; path: string; dim: number }> {
    const dir = perceptionDimDir(dim)
    const normalized = normalizeMemoryType(input.type) ?? input.type
    if (normalized === 'sop') {
      throw new MemoryStoreError('invalid-option', 'sop is not a perception observation type; SOPs live in the SOP directory')
    }
    const tags = [...new Set([...(input.tags ?? []), 'perception', `dim-${String(dim)}`])].sort()
    const entry = this.materialize({ ...input, tags })
    const relPath = `${MEMORY_PERCEPTION_DIR}/${dir}/${entry.id}.md`
    const sources = await this.sourcesOptionsFor(entry)
    if (this.meta === undefined) {
      await writeFileAtomic(this.absolute(relPath), renderPerEntryFile(entry, sources))
    } else {
      await this.writePerEntryAtomic(entry.type as PerEntryMemoryType | 'episodic', entry, relPath, renderCleanPerEntryFile(entry, sources))
    }
    return { id: entry.id, path: relPath, dim }
  }

  /**
   * seam 模式的原子写：SQLite 权威先写，文件后写，失败补偿。
   * - putEntry 失败：文件零副作用，不留孤儿（旧「文件先写」顺序在此留永久孤儿）。
   * - 文件写失败：meta 回滚到写前快照——有旧行还原旧行，无旧行删新行。
   * - 回滚也失败：留审计记录（含完整 entry_json，可无损恢复）；恢复遍保留为兜底。
   */
  private async writePerEntryAtomic(type: PerEntryMemoryType | 'episodic', entry: AnyMemoryEntry, relPath: string, text: string): Promise<void> {
    const meta = this.meta!
    const previous = await meta.getEntry(entry.id)
    await meta.putEntry(entry, relPath)
    try {
      await writeFileAtomic(this.absolute(relPath), text)
    } catch (error) {
      try {
        if (previous === undefined) await meta.removeEntry(entry.id)
        else await meta.putEntry(previous, await this.metaRollbackPath(type, entry.id, relPath))
      } catch (rollbackError) {
        await this.auditWriteFailure(entry, relPath, error, rollbackError)
      }
      throw error
    }
  }

  /** 回滚旧行的路径：目标文件仍在即原路径；规范 lesson/ 路径迁移前旧文件在 pitfall/ 则还原到旧路径。 */
  private async metaRollbackPath(type: PerEntryMemoryType | 'episodic', id: string, relPath: string): Promise<string> {
    if (type === 'lesson' && relPath.startsWith(`${MEMORY_ENTRY_DIRS.lesson}/`) && !(await this.pathExists(relPath))) {
      const legacy = `pitfall/${id}.md`
      if (await this.pathExists(legacy)) return legacy
    }
    return relPath
  }

  /** 双失败（文件写 + meta 回滚都失败）的审计：纯文件 best-effort，entry_json 供无损恢复。 */
  private async auditWriteFailure(entry: AnyMemoryEntry, relPath: string, writeError: unknown, rollbackError: unknown): Promise<void> {
    try {
      const message = (error: unknown): string => error instanceof Error ? error.message : String(error)
      const record = `## ${this.now()} ${entry.id}\n- path: ${relPath}\n- writeError: ${message(writeError)}\n- rollbackError: ${message(rollbackError)}\n- entry_json: ${JSON.stringify(entry)}\n`
      const absolute = this.absolute(MEMORY_WRITE_AUDIT_FILE)
      const existing = await readFile(absolute, 'utf8').catch(() => '')
      const header = '# 记忆写入审计\n\n> 原子写失败且 meta 回滚也失败的残留状态；entry_json 可无损恢复，恢复遍仍兜底文件孤儿。\n\n'
      await writeFileAtomic(absolute, existing === '' ? `${header}${record}` : `${existing.replace(/\n+$/u, '')}\n\n${record}`)
    } catch {
      // 审计本身 best-effort：绝不掩盖原始写入错误。
    }
  }

  /** Sources 投影选项：store locale + 被替代条目的可读标题（权威可解析时）。 */
  private async sourcesOptionsFor(entry: AnyMemoryEntry): Promise<MemorySourcesOptions> {
    const supersededTitle = entry.supersedes === undefined || entry.supersedes === ''
      ? undefined
      : await this.entryTitleById(entry.supersedes)
    return { locale: this.locale, ...(supersededTitle === undefined ? {} : { supersededTitle }) }
  }

  /**
   * 按 id 取一条 entry 的人读标题，含已被替代、仅存于日文档的历史条目。
   * 权威（SQLite/per-entry/日文档）都查不到时返回 undefined，调用方回退短 id。
   */
  async entryTitleById(id: string): Promise<string | undefined> {
    if (typeof id !== 'string' || id.trim() === '') return undefined
    const located = await this.findEntry(id)
    return located === undefined ? undefined : memoryEntryTitle(located.entry)
  }

  /**
   * 只刷新一个干净（或兼容 frontmatter）文件的 ## Sources 段，正文保持原字节。
   * 迁移用它把已迁移文件的 Sources 刷新成当前 locale/证据可读化格式；渲染结果
   * 与磁盘一致时返回原文（幂等，不重写）。
   */
  private async refreshSourcesSection(text: string, entry: AnyMemoryEntry): Promise<string> {
    const at = text.indexOf(MEMORY_SOURCES_MARKER)
    const body = (at < 0 ? text : text.slice(0, at)).replace(/\n+$/u, '')
    const sources = await this.sourcesOptionsFor(entry)
    return `${body}\n\n${MEMORY_SOURCES_MARKER}\n${renderSourcesSection(entry, sources)}`
  }

  /** 删除一个 per-entry 文件（被替代/遗忘时）；缺失即无操作。同步删除 SQLite 权威行。 */
  private async removePerEntryFile(type: PerEntryMemoryType, id: string): Promise<void> {
    await rm(this.absolute(memoryEntryRelPath(type, id)), { force: true })
    if (this.meta !== undefined) await this.meta.removeEntry(id)
  }

  /**
   * supersede：旧条目文件保留，置 status=superseded + supersededBy 指向新条。
   * 召回（readTypeEntries/FTS/context）只读 active，旧值不再参与回答，但替代链
   * 在磁盘与 SQLite 里可审计。按原路径回写（迁移前的 pitfall/ 路径保持不动）。
   */
  private async markEntrySuperseded(old: (Preference | Lesson | Fact) & { path: string }, newId: string): Promise<void> {
    if (old.id === newId) return
    const { path: relPath, ...entry } = old
    const updated = { ...entry, status: 'superseded' as const, supersededBy: newId, updatedAt: this.now() }
    const sources = await this.sourcesOptionsFor(updated)
    const text = this.meta === undefined ? renderPerEntryFile(updated, sources) : renderCleanPerEntryFile(updated, sources)
    if (this.meta === undefined) await writeFileAtomic(this.absolute(relPath), text)
    else await this.writePerEntryAtomic(old.type, updated, relPath, text)
  }

  /** 显式 supersedes：新条目点名的旧条目若仍是 active 的 per-entry 条目，置 superseded。 */
  private async applyExplicitSupersedes(entry: AnyMemoryEntry): Promise<void> {
    const oldId = entry.supersedes
    if (oldId === undefined || oldId === '' || oldId === entry.id) return
    const located = await this.findEntry(oldId)
    if (located === undefined || !entryIsActive(located.entry)) return
    const old = located.entry
    if (old.type !== 'preference' && old.type !== 'lesson' && old.type !== 'fact') return
    await this.markEntrySuperseded({ ...old, path: located.path }, entry.id)
  }

  /** 某类型当前 entry 的解析问题会拒绝写入（与单文件时代的 assertWritable 同契约）。 */
  private assertTypeWritable(type: PerEntryMemoryType, issues: readonly MemoryValidationIssue[]): void {
    if (issues.length === 0) return
    throw new MemoryStoreError('invalid-memory-file', `${type} memory has ${String(issues.length)} parse issue(s): ${issues[0]?.message ?? 'unknown'}`)
  }

  /**
   * Merge one preference by `app + topic`.
   *
   * - identical content is a no-op (no new id, no duplicate);
   * - a changed value replaces the current entry with a new id that records
   *   `supersedes`; the old value stays only in the daily log;
   * - same value with changed metadata updates the existing entry in place.
   *
   * per-entry 布局：结果写入 `preference/<id>.md`，不写任何聚合文件。
   */
  async upsertPreference(input: PreferenceInput): Promise<PreferenceUpsertResult> {
    const candidate = this.materialize(input) as Preference
    const { entries: listed, issues } = await this.readTypeEntries('preference')
    this.assertTypeWritable('preference', issues)
    const entries = listed as Array<Preference & { path: string }>
    const index = entries.findIndex(entry => entry.app === candidate.app && entry.topic.trim() === candidate.topic.trim())
    if (index < 0) {
      const path = await this.writePerEntryFile('preference', candidate)
      await this.applyExplicitSupersedes(candidate)
      return { id: candidate.id, path, created: true }
    }

    const existing = entries[index] as Preference & { path: string }
    if (contentKey(existing) === contentKey(candidate)) {
      return { id: existing.id, path: existing.path, created: false }
    }
    if (existing.value === candidate.value) {
      const merged = applyDefined(existing, candidate)
      merged.id = existing.id
      merged.createdAt = existing.createdAt
      merged.updatedAt = this.now()
      merged.supersedes = existing.supersedes
      // 别名并集（lesson 同款）：重复写入补充触发词，不丢已积累的另一语别名。
      merged.aliases = unionSorted(existing.aliases, candidate.aliases)
      assertValidMemoryEntry(merged)
      const path = await this.writePerEntryFile('preference', merged)
      return { id: merged.id, path, created: false }
    }

    const replacement = applyDefined(candidate, candidate)
    replacement.supersedes = existing.id
    replacement.updatedAt = this.now()
    const path = await this.writePerEntryFile('preference', replacement)
    await this.markEntrySuperseded(existing, replacement.id)
    return { id: replacement.id, path, created: false, superseded: existing.id }
  }

  /**
   * Merge one lesson by `errorSignature` (trimmed, case-insensitive).
   *
   * A repeated lesson never duplicates: the existing entry keeps its id, the
   * latest solution/context wins, `appliesTo`/`evidence`/`tags` are unioned, and
   * the stricter privacy label survives.
   */
  async upsertLesson(input: LessonInput): Promise<LessonUpsertResult> {
    const candidate = this.materialize(input) as Lesson
    const { entries: listed, issues } = await this.readTypeEntries('lesson')
    this.assertTypeWritable('lesson', issues)
    const entries = listed as Array<Lesson & { path: string }>
    const signature = (entry: Lesson): string => entry.errorSignature.trim().toLowerCase()
    const index = entries.findIndex(entry => signature(entry) === signature(candidate))
    if (index < 0) {
      const path = await this.writePerEntryFile('lesson', candidate)
      await this.applyExplicitSupersedes(candidate)
      return { id: candidate.id, path, created: true, merged: false }
    }

    const existing = entries[index] as Lesson & { path: string }
    const merged = applyDefined(existing, candidate)
    merged.id = existing.id
    merged.createdAt = existing.createdAt
    merged.updatedAt = this.now()
    merged.supersedes = existing.supersedes
    merged.privacy = stricterPrivacy(existing.privacy, candidate.privacy)
    merged.credentialRef = candidate.credentialRef ?? existing.credentialRef
    merged.appliesTo = unionSorted(existing.appliesTo, candidate.appliesTo)
    merged.aliases = unionSorted(existing.aliases, candidate.aliases)
    merged.evidence = unionSorted(existing.evidence, candidate.evidence)
    merged.tags = unionSorted(existing.tags, candidate.tags)
    assertValidMemoryEntry(merged)
    if (contentKey(merged) === contentKey(existing)) {
      return { id: existing.id, path: existing.path, created: false, merged: true }
    }
    const path = await this.writePerEntryFile('lesson', merged)
    // 合并写入落规范 lesson/ 路径；迁移前的旧 pitfall/ 副本随即移除，不留双份。
    if (existing.path !== path) await rm(this.absolute(existing.path), { force: true })
    await this.applyExplicitSupersedes(merged)
    return { id: merged.id, path, created: false, merged: true }
  }

  /**
   * Merge one fact by `app + scope + factKind + key`.
   *
   * Same statement updates the existing entry in place. A different statement
   * for the same key replaces it and reports `conflict: true` unless the caller
   * explicitly named the entry to supersede; either way only one current entry
   * for that key remains and `supersedes` records the old id.
   */
  async upsertFact(input: FactInput): Promise<FactUpsertResult> {
    const candidate = this.materialize(input) as Fact
    const { entries: listed, issues } = await this.readTypeEntries('fact')
    this.assertTypeWritable('fact', issues)
    const entries = listed as Array<Fact & { path: string }>
    const factKey = (entry: Fact): string =>
      [entry.app ?? '', entry.scope ?? '', entry.factKind, entry.key.trim()].join('\u0000')

    const explicitIndex = candidate.supersedes === undefined
      ? -1
      : entries.findIndex(entry => entry.id === candidate.supersedes)
    if (explicitIndex >= 0) {
      const superseded = entries[explicitIndex] as Fact & { path: string }
      const replacement = applyDefined(candidate, candidate)
      replacement.supersedes = superseded.id
      replacement.updatedAt = this.now()
      const path = await this.writePerEntryFile('fact', replacement)
      await this.markEntrySuperseded(superseded, replacement.id)
      return {
        id: replacement.id,
        path,
        created: false,
        superseded: superseded.id,
        conflict: false,
      }
    }

    const index = entries.findIndex(entry => factKey(entry) === factKey(candidate))
    if (index < 0) {
      const path = await this.writePerEntryFile('fact', candidate)
      await this.applyExplicitSupersedes(candidate)
      return { id: candidate.id, path, created: true, conflict: false }
    }

    const existing = entries[index] as Fact & { path: string }
    if (existing.statement.trim() === candidate.statement.trim()) {
      const merged = applyDefined(existing, candidate)
      merged.id = existing.id
      merged.createdAt = existing.createdAt
      merged.updatedAt = this.now()
      merged.supersedes = existing.supersedes
      // 别名并集（lesson 同款）：同 statement 重复写入补充触发词，不丢已有别名。
      merged.aliases = unionSorted(existing.aliases, candidate.aliases)
      assertValidMemoryEntry(merged)
      if (contentKey(merged) === contentKey(existing)) {
        return { id: existing.id, path: existing.path, created: false, conflict: false }
      }
      const path = await this.writePerEntryFile('fact', merged)
      return { id: merged.id, path, created: false, conflict: false }
    }

    const replacement = applyDefined(candidate, candidate)
    replacement.supersedes = existing.id
    replacement.updatedAt = this.now()
    const path = await this.writePerEntryFile('fact', replacement)
    await this.markEntrySuperseded(existing, replacement.id)
    return {
      id: replacement.id,
      path,
      created: false,
      superseded: existing.id,
      conflict: true,
    }
  }

  /** Create a new SOP file (`draft`, version 1). An existing slug is refused. */
  async writeSop(input: SopInput): Promise<SopWriteResult> {
    const candidate = this.materialize(input) as Sop
    const relPath = `${MEMORY_SOP_DIR}/${candidate.slug}.md`
    if (await this.pathExists(relPath)) {
      throw new MemoryStoreError('sop-exists', `SOP ${candidate.slug} already exists; use updateSop to revise it`)
    }
    await writeFileAtomic(this.absolute(relPath), `# ${candidate.title}\n\n${serializeMemoryEntry(candidate)}`)
    return { sop: candidate, path: relPath }
  }

  /**
   * Revise one SOP, incrementing its version.
   *
   * `draft → testing | dropped`, `testing → promoted | dropped`; same-status
   * edits are revisions. `promoted`/`dropped` are terminal.
   */
  async updateSop(slug: string, patch: SopPatch): Promise<SopUpdateResult> {
    if (!isSafeMemorySlug(slug)) {
      throw new MemoryStoreError('unsafe-path', `SOP slug ${JSON.stringify(slug)} is not a safe file name`)
    }
    const relPath = `${MEMORY_SOP_DIR}/${slug}.md`
    const doc = await this.readDocument(relPath)
    if (!doc.exists) throw new MemoryStoreError('sop-not-found', `SOP ${slug} does not exist`)
    this.assertWritable(doc, relPath)
    const existing = this.entriesOfType(doc, 'sop')[0]
    if (existing === undefined) {
      throw new MemoryStoreError('invalid-memory-file', `${relPath} does not contain a SOP entry`)
    }
    if (SOP_TRANSITIONS[existing.status].length === 0) {
      throw new MemoryStoreError('sop-terminal', `SOP ${slug} is ${existing.status} and can no longer be updated`)
    }
    const nextStatus = patch.status ?? existing.status
    if (!isSopStatus(nextStatus) || !SOP_TRANSITIONS[existing.status].includes(nextStatus)) {
      throw new MemoryStoreError(
        'invalid-status-transition',
        `SOP ${slug} cannot move from ${existing.status} to ${String(patch.status)}`,
      )
    }

    const candidate: Sop = {
      ...applyDefined(existing, patch),
      status: nextStatus,
      version: existing.version + 1,
      updatedAt: this.now(),
    }
    assertValidMemoryEntry(candidate)
    await writeFileAtomic(this.absolute(relPath), `# ${candidate.title}\n\n${serializeMemoryEntry(candidate)}`)
    return { sop: candidate, path: relPath }
  }

  /** Delete one SOP file (the promote-to-skill step calls this). Missing is false, not an error. */
  async deleteSop(slug: string): Promise<boolean> {
    if (!isSafeMemorySlug(slug)) {
      throw new MemoryStoreError('unsafe-path', `SOP slug ${JSON.stringify(slug)} is not a safe file name`)
    }
    const relPath = `${MEMORY_SOP_DIR}/${slug}.md`
    if (!(await this.pathExists(relPath))) return false
    await rm(this.absolute(relPath), { force: true })
    return true
  }

  /** Current SOPs, sorted by slug. A corrupt SOP file is an error, not silently skipped. */
  async listSops(): Promise<Sop[]> {
    const { sops, issues } = await this.readSops()
    if (issues.length > 0) {
      throw new MemoryStoreError('invalid-memory-file', `SOP directory has ${String(issues.length)} parse issue(s): ${issues[0]?.message ?? 'unknown'}`)
    }
    return sops
  }

  /**
   * Read the current memory index: per-entry files, SOPs and daily-log counts.
   *
   * Unlike a write, an index read is tolerant: entries that fail validation are
   * reported in `issues` instead of blocking the rest of the snapshot.
   */
  async readMemoryIndex(): Promise<MemoryIndex> {
    const [preferenceRead, lessonRead, factRead, sopResult] = await Promise.all([
      this.readTypeEntries('preference'),
      this.readTypeEntries('lesson'),
      this.readTypeEntries('fact'),
      this.readSops(),
    ])
    const issues: MemoryValidationIssue[] = [
      ...preferenceRead.issues,
      ...lessonRead.issues,
      ...factRead.issues,
      ...sopResult.issues,
    ]
    return {
      root: this.root,
      preferences: sortPreferences(preferenceRead.entries as Preference[]),
      lessons: sortLessons(lessonRead.entries as Lesson[]),
      facts: sortFacts(factRead.entries as Fact[]),
      sops: sopResult.sops,
      logs: await this.listLogs(),
      issues,
    }
  }


  /**
   * List every current memory entry across the five surfaces.
   *
   * Per-entry files (`preference/`/`pitfall/`/`fact/`), daily logs (`记忆日志/`),
   * and SOP files are read directly; entries are deduped by id (first occurrence
   * wins) and sorted newest-first by `updatedAt ?? createdAt`, then by type and
   * id. `path` is the document relative to the memory root. Parse issues are
   * tolerated here so one bad file cannot blank the memory page; writes still
   * refuse them.
   */
  async listEntries(): Promise<ListedMemoryEntry[]> {
    const found: ListedMemoryEntry[] = []
    // 纯 per-entry：readTypeEntries 只读 per-entry 文件 + SQLite 权威，已按 id 去重。
    for (const type of ['preference', 'lesson', 'fact'] as const) {
      const { entries } = await this.readTypeEntries(type)
      found.push(...entries)
    }

    // 主动感知观察：三段 per-entry，与五面并列进召回池（设计 §5.1/§5.5④）。
    const perception = await this.readPerceptionEntries()
    found.push(...perception.entries)

    const logs = await this.listLogs()
    for (const log of [...logs].sort((left, right) => (left.date < right.date ? 1 : left.date > right.date ? -1 : 0))) {
      const doc = await this.readDocument(log.path)
      for (const entry of doc.entries) {
        // SOP lifecycle status is not the row lifecycle; keep SOPs out of this filter.
        if (entry.type === 'sop' || entryIsActive(entry)) found.push({ ...entry, path: log.path })
      }
    }

    const sops = await this.readSops()
    for (const sop of sops.sops) {
      found.push({ ...sop, path: `${MEMORY_SOP_DIR}/${sop.slug}.md` })
    }

    const seen = new Set<string>()
    const unique = found.filter(entry => {
      if (seen.has(entry.id)) return false
      seen.add(entry.id)
      return true
    })
    return unique.sort(compareListedEntries)
  }

  /** Read one entry (with its document path) by exact id. */
  async getEntry(id: string): Promise<ListedMemoryEntry | undefined> {
    if (typeof id !== 'string' || id.trim() === '') return undefined
    return (await this.listEntries()).find(entry => entry.id === id)
  }

  /**
   * Correct one existing entry in place.
   *
   * The id, type and createdAt are preserved; the document path, SOP slug and
   * version, and SOP lifecycle status are not patchable. Merge-key fields may
   * change, but a new key must not collide with another current entry. Privacy
   * changes go through the same validation as writes, so `secret` still needs a
   * `credentialRef`.
   *
   * @returns the corrected entry plus its document path.
   */
  async updateEntry(id: string, patch: MemoryEntryPatch): Promise<ListedMemoryEntry> {
    if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
      throw new MemoryStoreError('invalid-patch', 'patch must be an object')
    }
    const located = await this.findEntry(id)
    if (located === undefined) {
      throw new MemoryStoreError('not-found', `memory entry ${id} does not exist`)
    }
    this.assertWritable(located.doc, located.path)

    const allowed = PATCH_FIELDS[located.entry.type]
    const unknown = Object.keys(patch).filter(key => !allowed.has(key))
    if (unknown.length > 0) {
      throw new MemoryStoreError(
        'invalid-patch',
        `fields ${unknown.join(', ')} cannot be changed on a ${located.entry.type} entry`,
      )
    }
    const defined = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined),
    ) as MemoryEntryPatch
    if (Object.keys(defined).length === 0) return { ...located.entry, path: located.path }

    const merged = {
      ...located.entry,
      ...defined,
      id: located.entry.id,
      type: located.entry.type,
      createdAt: located.entry.createdAt,
      updatedAt: this.now(),
    } as AnyMemoryEntry
    assertValidMemoryEntry(merged)

    // 三类去重记忆：只写 per-entry 文件；merge-key 唯一性对全类型当前集校验。
    if (merged.type === 'preference' || merged.type === 'lesson' || merged.type === 'fact') {
      const { entries: current, issues } = await this.readTypeEntries(merged.type)
      this.assertTypeWritable(merged.type, issues)
      this.assertMergeKeyUnique(merged, current)
      const path = await this.writePerEntryFile(merged.type, merged)
      // 修正写入落规范路径；迁移前的旧 pitfall/ 副本随即移除，不留双份。
      if (located.path !== path) await rm(this.absolute(located.path), { force: true })
      await this.applyExplicitSupersedes(merged)
      return { ...merged, path }
    }

    const entries = located.doc.entries.map(entry => (entry.id === id ? merged : entry))
    this.assertMergeKeyUnique(merged, entries)
    await this.writeLocatedDocument(located, entries)
    return { ...merged, path: located.path }
  }

  /**
   * Forget one entry: append a tombstone/audit record, then remove it from its
   * document (or delete the SOP file). The guardian's next dream treats the
   * tombstone as a durable user deletion and must not re-extract it.
   *
   * A missing id is a no-op result, not an error.
   */
  async forgetEntry(id: string): Promise<ForgetEntryResult> {
    const located = await this.findEntry(id)
    if (located === undefined) return { id, removed: false, tombstoned: false }
    this.assertWritable(located.doc, located.path)

    await this.appendTombstone(located.entry, located.path)
    if (located.kind === 'sop') {
      await rm(this.absolute(located.path), { force: true })
    } else if (located.entry.type === 'preference' || located.entry.type === 'lesson' || located.entry.type === 'fact') {
      // per-entry：删文件即可（同步删 SQLite 权威行）；不再有任何聚合副本。
      await this.removePerEntryFile(located.entry.type, id)
    } else {
      const remaining = located.doc.entries.filter(entry => entry.id !== id)
      await this.writeLocatedDocument(located, remaining)
    }
    return { id, removed: true, tombstoned: true }
  }

  /**
   * 一次性迁移：把旧聚合/per-entry 统一成纯 per-entry 布局。
   *
   * - 旧聚合文件（偏好.md/踩坑.md/事实.md）已不是读取面：这里最后一次读取它们，
   *   把尚未进入 per-entry 的 entry 拆成 per-entry 文件，然后**先备份再删除**三汇总。
   * - pitfall→lesson 改名：旧 `pitfall/<id>.md` 先备份再搬成 `lesson/<id>.md`，
   *   entry.type 重写为 lesson（SQLite 权威行同 entry_id 升级 path，不丢行）。
   *   superseded/archived 行一并搬运（includeInactive），替代链保持可审计。
   * - 无 seam（兼容模式）：per-entry 保留 frontmatter 作权威兜底。
   * - 有 seam（生产模式）：重写 per-entry 为零 frontmatter 干净 md + populate SQLite
   *   元信息权威。
   * - 已迁移文件的 ## Sources 段随迁移刷新为当前格式（locale/证据可读化/短 supersedes）：
   *   只重渲染 Sources，正文保持原字节；渲染结果与磁盘一致时不重写、不计数（幂等）。
   * - 干净孤儿恢复：零 frontmatter 且 SQLite 权威缺失的 per-entry 存量（写入非原子或
   *   索引库丢行的历史产物），从 body+Sources 证据（可选 git/快照 hints）推导 entry 并
   *   populate 权威行；只写 SQLite，不动文件字节；tombstone 跳过，替代链解析后
   *   superseded 不复活。不可恢复字段用保守默认并记入 recoveryNotes 审计。
   * - 幂等：汇总已删、per-entry 干净且格式一致时返回 migrated 0、不产生备份。
   *   可回滚：{@link rollbackMigration} 按备份清单精确还原（含被删除的汇总文件）。
   */
  async migrateToPerEntry(options: { recoveryHints?: ReadonlyMap<string, MemoryEntryRecoveryHints> } = {}): Promise<{
    migrated: number
    perType: Record<PerEntryMemoryType, number>
    recovered: number
    recoveredPerType: Record<PerEntryMemoryType, number>
    recoveryNotes: string[]
    backupDir?: string
  }> {
    const perType: Record<PerEntryMemoryType, number> = { preference: 0, lesson: 0, fact: 0 }
    const stamp = this.now().replace(/[:.]/gu, '-')
    const backupRel = migrateBackupRel(stamp)
    const backupDir = this.absolute(backupRel)
    const created: string[] = []
    const overwritten: string[] = []
    let touched = false
    const backup = async (relPath: string): Promise<void> => {
      if (!(await this.pathExists(relPath))) return
      const target = join(backupDir, ...relPath.split('/'))
      await mkdir(join(target, '..'), { recursive: true })
      await copyFile(this.absolute(relPath), target)
      overwritten.push(relPath)
      touched = true
    }

    for (const type of ['preference', 'lesson', 'fact'] as const) {
      const { entries, issues } = await this.readTypeEntries(type, true)
      this.assertTypeWritable(type, issues)
      const aggFile = type === 'preference' ? MEMORY_PREFERENCE_FILE : type === 'lesson' ? MEMORY_PITFALL_FILE : MEMORY_FACT_FILE
      // 遗留聚合不再是读取面：这里最后一次读取，把尚未进入 per-entry 的 entry
      // 按 id 合并（per-entry 优先），随后删除汇总文件。
      const legacy = await this.readDocument(aggFile)
      this.assertTypeWritable(type, legacy.issues)
      const byId = new Map<string, ListedMemoryEntry>(entries.map(entry => [entry.id, entry]))
      for (const entry of legacy.entries) {
        if (entry.type === type && !byId.has(entry.id)) byId.set(entry.id, { ...entry, path: aggFile })
      }
      for (const located of byId.values()) {
        const { path: currentPath, ...entry } = located
        const relPath = memoryEntryRelPath(type, entry.id)
        // 旧目录（pitfall/）或聚合里的 entry：搬到当前规范路径。先备份旧文件，
        // 写新文件，再删旧文件；回滚按清单还原。聚合文件本身在循环后统一备份删除。
        if (currentPath !== relPath) {
          if (currentPath !== aggFile) {
            await backup(currentPath)
            created.push(relPath)
          } else {
            created.push(relPath)
            touched = true
          }
          await this.writePerEntryFile(type, entry)
          if (currentPath !== aggFile) await rm(this.absolute(currentPath), { force: true })
          perType[type] += 1
          continue
        }
        const exists = await this.pathExists(relPath)
        const text = exists ? await readFile(this.absolute(relPath), 'utf8') : undefined
        const clean = text !== undefined && isCleanMemoryFile(text)
        if (this.meta === undefined) {
          // 兼容模式：frontmatter per-entry 是权威兜底；缺失才新建，已有只刷新 Sources。
          if (!exists) {
            created.push(relPath)
            touched = true
            await this.writePerEntryFile(type, entry)
            perType[type] += 1
          } else {
            const refreshed = await this.refreshSourcesSection(text as string, entry)
            if (refreshed !== text) {
              await backup(relPath)
              await writeFileAtomic(this.absolute(relPath), refreshed)
              perType[type] += 1
            }
          }
        } else if (!clean) {
          if (exists) await backup(relPath)
          else { created.push(relPath); touched = true }
          await this.writePerEntryFile(type, entry)
          perType[type] += 1
        } else {
          // 已干净：仍确保 SQLite 权威 populated（幂等）。
          await this.meta.putEntry(entry, relPath)
          // Sources 随迁移刷新为新格式（locale/证据可读化/短 supersedes）；正文不动。
          const refreshed = await this.refreshSourcesSection(text as string, entry)
          if (refreshed !== text) {
            await backup(relPath)
            await writeFileAtomic(this.absolute(relPath), refreshed)
            perType[type] += 1
          }
        }
      }
      // 删除三汇总文件（先备份）；回滚按清单还原。
      if (await this.pathExists(aggFile)) {
        await backup(aggFile)
        await rm(this.absolute(aggFile), { force: true })
      }
    }

    // 干净孤儿恢复（仅 seam 模式；兼容模式 frontmatter 仍是权威，无 SQLite 可 populate）。
    const recovery = this.meta === undefined
      ? { recovered: 0, recoveredPerType: { preference: 0, lesson: 0, fact: 0 } as Record<PerEntryMemoryType, number>, recoveryNotes: [] as string[] }
      : await this.recoverOrphanEntries(options.recoveryHints)

    // 旧类型目录搬空后移除（非空/缺失则保留，下次迁移继续）。
    try {
      await rmdir(this.absolute('pitfall'))
    } catch {
      // ENOTEMPTY/ENOENT: keep whatever is still there.
    }

    if (!touched) return { migrated: 0, perType, ...recovery }
    await mkdir(backupDir, { recursive: true })
    await writeFileAtomic(join(backupDir, 'manifest.json'), `${JSON.stringify({ createdAt: this.now(), created, overwritten }, null, 2)}\n`)
    return { migrated: perType.preference + perType.lesson + perType.fact, perType, ...recovery, backupDir: backupRel }
  }

  /**
   * 恢复干净孤儿：per-entry 目录里零 frontmatter 且 SQLite 权威缺失的文件。
   * 只写权威行，不动文件字节；tombstone 跳过；替代链解析后 superseded 不复活。
   */
  private async recoverOrphanEntries(hints?: ReadonlyMap<string, MemoryEntryRecoveryHints>): Promise<{
    recovered: number
    recoveredPerType: Record<PerEntryMemoryType, number>
    recoveryNotes: string[]
  }> {
    const meta = this.meta!
    const recoveredPerType: Record<PerEntryMemoryType, number> = { preference: 0, lesson: 0, fact: 0 }
    const recoveryNotes: string[] = []
    const metaById = await meta.listEntries()
    const tombstoned = await this.readTombstonedIds()
    const universe = new Map<string, AnyMemoryEntry>(metaById)
    type RecoverableEntry = Extract<AnyMemoryEntry, { type: PerEntryMemoryType }>
    interface Candidate { relPath: string; type: PerEntryMemoryType; entry: RecoverableEntry; supersedesDisplay?: string; notes: string[] }
    const candidates: Candidate[] = []
    // 感知维度子目录（递归一层）：目录不承载类型，恢复时按可恢复类型依次推断。
    let perceptionDirs: string[] = []
    try {
      perceptionDirs = (await readdir(this.absolute(MEMORY_PERCEPTION_DIR), { withFileTypes: true }))
        .filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
    } catch (error) {
      if (!isErrnoCode(error, 'ENOENT') && !isErrnoCode(error, 'ENOTDIR')) throw error
    }
    const scanDirs: Array<{ dir: string; type?: PerEntryMemoryType }> = [
      { dir: 'preference', type: 'preference' },
      { dir: 'lesson', type: 'lesson' },
      { dir: 'fact', type: 'fact' },
      { dir: 'pitfall', type: 'lesson' },
      ...perceptionDirs.map(dimDir => ({ dir: `${MEMORY_PERCEPTION_DIR}/${dimDir}` })),
    ]
    for (const { dir, type } of scanDirs) {
      let names: string[] = []
      try {
        names = (await readdir(this.absolute(dir), { withFileTypes: true }))
          .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
          .map(entry => entry.name).sort()
      } catch (error) {
        if (!isErrnoCode(error, 'ENOENT') && !isErrnoCode(error, 'ENOTDIR')) throw error
      }
      for (const name of names) {
        const id = name.slice(0, -3)
        const relPath = `${dir}/${name}`
        const metaEntry = metaById.get(id)
        if (metaEntry !== undefined) {
          if (type !== undefined && normalizeMemoryType(metaEntry.type) !== type) recoveryNotes.push(`${relPath}: skipped (meta type mismatch)`)
          continue
        }
        if (tombstoned.has(id)) {
          recoveryNotes.push(`${relPath}: skipped (tombstoned)`)
          continue
        }
        const absolute = this.absolute(relPath)
        const text = await readFile(absolute, 'utf8')
        // frontmatter 文件由主迁移循环处理；这里只接管干净布局的孤儿。
        if (!isCleanMemoryFile(text)) continue
        const info = await stat(absolute)
        const hint = hints?.get(relPath)
        const recoveryOptions = {
          ...(hint === undefined ? {} : { hints: hint }),
          fallbackCreatedAt: info.mtime.toISOString(),
          locale: this.locale,
        }
        let recovered: ReturnType<typeof recoverMemoryEntryFromCleanFile>
        let resolvedType: PerEntryMemoryType
        if (type !== undefined) {
          recovered = recoverMemoryEntryFromCleanFile(type, id, text, recoveryOptions)
          resolvedType = type
        } else {
          // 感知目录不承载类型：按可恢复类型依次尝试，必需字段齐全者胜出（确定性顺序）。
          const attempts = (['fact', 'lesson', 'preference'] as const)
            .map(candidateType => ({ candidateType, result: recoverMemoryEntryFromCleanFile(candidateType, id, text, recoveryOptions) }))
          const hit = attempts.find(attempt => attempt.result.entry !== undefined)
          if (hit === undefined) {
            recoveryNotes.push(`${relPath}: unrecoverable (perception type unknown)`)
            continue
          }
          recovered = hit.result
          resolvedType = hit.candidateType
          recovered.notes.push(`type=${resolvedType}(inferred)`)
        }
        if (recovered.entry === undefined) {
          recoveryNotes.push(`${relPath}: unrecoverable (${recovered.notes.join('; ')})`)
          continue
        }
        candidates.push({
          relPath,
          type: resolvedType,
          entry: recovered.entry as RecoverableEntry,
          ...(recovered.supersedesDisplay === undefined ? {} : { supersedesDisplay: recovered.supersedesDisplay }),
          notes: recovered.notes,
        })
        universe.set(id, recovered.entry)
      }
    }
    // 替代指针：权威行 supersedes + 孤儿 Sources 替代（短 id/标题解析成完整 id）。
    const pointers: Array<{ from: string; to: string; createdAt: string }> = []
    for (const [id, entry] of metaById) {
      if (entry.supersedes !== undefined && entry.supersedes !== '') pointers.push({ from: id, to: entry.supersedes, createdAt: entry.createdAt })
    }
    for (const candidate of candidates) {
      if (candidate.supersedesDisplay !== undefined) {
        const resolved = resolveSupersedesDisplay(candidate.supersedesDisplay, universe)
        if (resolved === undefined) {
          candidate.notes.push(`supersedes=unresolved(${candidate.supersedesDisplay})`)
        } else {
          candidate.entry = { ...candidate.entry, supersedes: resolved }
        }
      }
      if (candidate.entry.supersedes !== undefined && candidate.entry.supersedes !== '') {
        pointers.push({ from: candidate.entry.id, to: candidate.entry.supersedes, createdAt: candidate.entry.createdAt })
      }
    }
    // 入向替代链：同一目标多个指针时取 createdAt 最新者（真实后继）。
    const supersededBy = new Map<string, { id: string; createdAt: string }>()
    for (const pointer of pointers) {
      const current = supersededBy.get(pointer.to)
      if (current === undefined || pointer.createdAt > current.createdAt) supersededBy.set(pointer.to, { id: pointer.from, createdAt: pointer.createdAt })
    }
    let recovered = 0
    for (const candidate of candidates) {
      const incoming = supersededBy.get(candidate.entry.id)
      if (incoming !== undefined && incoming.id !== candidate.entry.id) {
        candidate.entry = { ...candidate.entry, status: 'superseded', supersededBy: incoming.id }
        candidate.notes.push(`status=superseded(chain from ${incoming.id})`)
      }
      try {
        assertValidMemoryEntry(candidate.entry)
        await meta.putEntry(candidate.entry, candidate.relPath)
      } catch (error) {
        recoveryNotes.push(`${candidate.relPath}: failed (${error instanceof Error ? error.message : String(error)})`)
        continue
      }
      recoveredPerType[candidate.type] += 1
      recovered += 1
      recoveryNotes.push(`${candidate.relPath}: ${candidate.notes.join('; ')}`)
    }
    return { recovered, recoveredPerType, recoveryNotes }
  }

  /** 遗忘记录里的 tombstone id 集合；用户主动忘记的条目不得被恢复复活。 */
  private async readTombstonedIds(): Promise<Set<string>> {
    const ids = new Set<string>()
    const doc = await this.readDocument(MEMORY_FORGET_FILE)
    if (!doc.exists) return ids
    for (const block of doc.text.split(MEMORY_FORGET_MARKER).slice(1)) {
      const lines = block.replace(/^\s+/u, '').split(/\r?\n/u)
      if (lines[0]?.trim() !== '---') continue
      const closing = lines.findIndex((line, index) => index > 0 && line.trim() === '---')
      if (closing < 0) continue
      const record = parseSimpleYaml(lines.slice(1, closing).join('\n'))
      const id = record.id
      if (typeof id === 'string' && id.trim() !== '') ids.add(id)
    }
    return ids
  }

  /**
   * 按迁移备份清单精确回滚：删除迁移新建的 per-entry 文件，还原被改写的旧文件。
   * 被删除的三汇总文件也在还原之列（备份先于删除）。备份目录是迁移时返回的
   * `backupDir`（相对记忆根）。回滚还原的是迁移前的文件字节，供旧版本代码读取；
   * 当前版本的读取面仍是纯 per-entry，SQLite 权威行由下一次 syncIndex/写入重建。
   */
  async rollbackMigration(backupRel: string): Promise<{ restored: number; removed: number }> {
    const backupDir = this.absolute(backupRel)
    const manifest = JSON.parse(await readFile(join(backupDir, 'manifest.json'), 'utf8')) as { created?: string[]; overwritten?: string[] }
    let removed = 0
    for (const relPath of manifest.created ?? []) {
      await rm(this.absolute(relPath), { force: true })
      removed += 1
    }
    let restored = 0
    for (const relPath of manifest.overwritten ?? []) {
      const source = join(backupDir, ...relPath.split('/'))
      const target = this.absolute(relPath)
      await mkdir(join(target, '..'), { recursive: true })
      await copyFile(source, target)
      restored += 1
    }
    return { restored, removed }
  }

  /** Locate one entry and the document that holds it. */
  private async findEntry(id: string): Promise<LocatedEntry | undefined> {
    if (typeof id !== 'string' || id.trim() === '') return undefined
    // per-entry 文件优先（文件名即 id）；lesson 兼容迁移前的 pitfall/ 路径。
    for (const type of ['preference', 'lesson', 'fact'] as const) {
      const candidates = [memoryEntryRelPath(type, id), ...(type === 'lesson' ? [`pitfall/${id}.md`] : [])]
      for (const relPath of candidates) {
        if (!(await this.pathExists(relPath))) continue
        // 元信息权威优先：SQLite entry_json 命中即返回，干净 md 无需解析 frontmatter。
        if (this.meta !== undefined) {
          const metaEntry = await this.meta.getEntry(id)
          if (metaEntry !== undefined && normalizeMemoryType(metaEntry.type) === type) {
            const normalized = { ...metaEntry, type } as AnyMemoryEntry
            return { entry: normalized, path: relPath, kind: type, doc: { exists: true, text: '', entries: [normalized], issues: [] } }
          }
        }
        const text = stripSourcesSection(await readFile(this.absolute(relPath), 'utf8'))
        const parsed = parseMemoryEntries(text)
        const entry = parsed.entries.find(candidate => candidate.id === id)
        if (entry !== undefined) {
          return { entry, path: relPath, kind: type, doc: { exists: true, text, entries: parsed.entries, issues: parsed.issues } }
        }
      }
    }

    const logs = await this.listLogs()
    for (const log of [...logs].sort((left, right) => (left.date < right.date ? 1 : left.date > right.date ? -1 : 0))) {
      const doc = await this.readDocument(log.path)
      const entry = doc.entries.find(candidate => candidate.id === id)
      if (entry !== undefined) return { entry, path: log.path, kind: 'log', doc }
    }

    const directory = this.absolute(MEMORY_SOP_DIR)
    let names: string[]
    try {
      names = (await readdir(directory, { withFileTypes: true }))
        .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
        .map(entry => entry.name)
        .sort()
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) return undefined
      throw error
    }
    for (const name of names) {
      const slug = name.slice(0, -3)
      if (!isSafeMemorySlug(slug)) continue
      const path = `${MEMORY_SOP_DIR}/${name}`
      const doc = await this.readDocument(path)
      const entry = doc.entries.find(candidate => candidate.id === id)
      if (entry !== undefined) return { entry, path, kind: 'sop', doc }
    }
    return undefined
  }

  /** Reject a correction that would create two current entries with one merge key. */
  private assertMergeKeyUnique(candidate: AnyMemoryEntry, entries: readonly AnyMemoryEntry[]): void {
    const key = mergeKeyOf(candidate)
    if (key === undefined) return
    const duplicate = entries.find(entry => entry.id !== candidate.id && mergeKeyOf(entry) === key)
    if (duplicate !== undefined) {
      throw new MemoryStoreError(
        'duplicate-key',
        `changing this entry would collide with ${duplicate.id} on the same merge key`,
      )
    }
  }

  /** Re-render the exact document shape a located entry came from. */
  private async writeLocatedDocument(located: LocatedEntry, entries: readonly AnyMemoryEntry[]): Promise<void> {
    if (located.kind === 'sop') {
      const sop = entries.find(entry => entry.type === 'sop') as Sop | undefined
      if (sop === undefined) throw new MemoryStoreError('invalid-memory-file', `${located.path} no longer contains a SOP`)
      await writeFileAtomic(this.absolute(located.path), `# ${sop.title}\n\n${serializeMemoryEntry(sop)}`)
      return
    }

    const header = located.doc.text.split(MEMORY_ENTRY_MARKER)[0].replace(/\n+$/u, '')
    // Daily log: keep the original order and header; removal leaves the rest intact.
    // (The three deduplicating types never reach here: they are per-entry files,
    // written/removed directly, and the legacy aggregates are no longer read.)
    const fallback = `# 记忆日志\n\n> 原始抽取与审计；按时间追加，不在此处编辑。`
    await writeFileAtomic(this.absolute(located.path), renderDocument(header || fallback, entries))
  }

  /** Append one human-auditable tombstone; never includes body or credential values. */
  private async appendTombstone(entry: AnyMemoryEntry, path: string): Promise<void> {
    const doc = await this.readDocument(MEMORY_FORGET_FILE)
    const header = '# 遗忘记录\n\n> 用户主动忘记的记忆；守护会话在 dream 时尊重删除，不重新抽回。'
    const record = stringifySimpleYaml({
      id: entry.id,
      type: entry.type,
      path,
      forgottenAt: this.now(),
      ...(entry.sourceLabel === undefined ? {} : { sourceLabel: entry.sourceLabel }),
      summary: summarizeEntry(entry),
    }).trimEnd()
    const block = `${MEMORY_FORGET_MARKER}\n---\n${record}\n---\n`
    const content = doc.exists
      ? `${doc.text.replace(/\n+$/u, '')}\n\n${block}`
      : `${header}\n\n${block}`
    await writeFileAtomic(this.absolute(MEMORY_FORGET_FILE), content)
  }

  private async readSops(): Promise<{ sops: Sop[]; issues: MemoryValidationIssue[] }> {
    const directory = this.absolute(MEMORY_SOP_DIR)
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) return { sops: [], issues: [] }
      throw error
    }
    const sops: Sop[] = []
    const issues: MemoryValidationIssue[] = []
    const names = entries
      .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.md') && isSafeMemorySlug(entry.name.slice(0, -3)))
      .map(entry => entry.name)
      .sort()
    for (const name of names) {
      const relPath = `${MEMORY_SOP_DIR}/${name}`
      const doc = await this.readDocument(relPath)
      issues.push(...doc.issues)
      const sop = this.entriesOfType(doc, 'sop')[0]
      if (sop !== undefined) sops.push(sop)
      else issues.push({ code: 'invalid-entry', message: `${relPath} does not contain a SOP entry` })
    }
    return { sops: sops.sort((left, right) => (left.slug < right.slug ? -1 : left.slug > right.slug ? 1 : 0)), issues }
  }

  private async listLogs(): Promise<MemoryLogSummary[]> {
    const directory = this.absolute(MEMORY_LOG_DIR)
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) return []
      throw error
    }
    const logs: MemoryLogSummary[] = []
    for (const entry of entries) {
      if (!entry.isFile()) continue
      const match = /^(\d{4}-\d{2}-\d{2})\.md$/u.exec(entry.name)
      if (match === null || !isValidLogDate(match[1] as string)) continue
      const relPath = `${MEMORY_LOG_DIR}/${entry.name}`
      const text = await readFile(this.absolute(relPath), 'utf8')
      logs.push({ date: match[1] as string, path: relPath, entries: text.split('<!-- memory:entry -->').length - 1 })
    }
    logs.sort((left, right) => (left.date < right.date ? -1 : left.date > right.date ? 1 : 0))
    return logs
  }

  private async pathExists(relPath: string): Promise<boolean> {
    try {
      await stat(this.absolute(relPath))
      return true
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) return false
      throw error
    }
  }
}
