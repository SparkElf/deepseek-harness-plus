/**
 * The Relate-backed graph-store seam.
 *
 * `.graphs/<id>/graph.rl` is the authoritative manifest store: graph metadata,
 * node references and edge topology live in one embedded Relate database (Rust,
 * Cypher 25, WAL + Parquet checkpoints in a single file). Node bodies and
 * relation documents stay ordinary Markdown files; the store never duplicates
 * them. `graph.json` survives only as the pre-migration read fallback and as the
 * export format ({@link exportGraphJson}).
 *
 * Engine constraints measured against @relate/relate 1.5.0 shape this module:
 *
 * - The single-writer lease is exclusive across processes in BOTH directions:
 *   while any handle is open, no other process can open the store, even
 *   read-only. One host process therefore owns a store; the registry below keeps
 *   exactly one handle per absolute path and every read/write goes through it.
 * - The public API has no `close()`: a handle (and its lease) lives until the
 *   process exits. Handles are cached forever; {@link deleteGraphStore} drops the
 *   registry entry and unlinks the file, which is only safe on a rare failure
 *   path because the native handle cannot be released.
 * - A writable open of an existing store succeeds even on a read-only filesystem;
 *   writes and checkpoints fail loudly at write time, which is the contract the
 *   best-effort bootstrap callers already expect.
 *
 * Concurrency contract: the engine allows one call at a time per connection and
 * explicit transactions must not interleave. Real concurrent entries exist (the
 * `kg_*` tools, the graph-tab route and the memory writer can overlap on one
 * graph), so each handle owns one operation queue ({@link enqueue}) and every
 * write runs inside one explicit transaction ({@link transact}) that is
 * committed only after the caller's validation passed.
 *
 * @module @sparkelf/dsh-knowledge-base/graph-store
 */

import { copyFile, mkdir, readdir, readFile, rename, stat, unlink } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { Database } from '@relate/relate'
import type { Connection, NodeValue } from '@relate/relate'
import { parseGraphManifestRecord, type GraphManifest } from './graphModel.ts'

/** The authoritative single-file Relate store inside `.graphs/<id>/`. */
export const GRAPH_STORE_FILE = 'graph.rl'

/** The retired manifest file: pre-migration fallback read and export format only. */
export const GRAPH_JSON_FILE = 'graph.json'

/** Suffix of the backup {@link migrateGraphJson} renames `graph.json` to. */
export const GRAPH_JSON_BACKUP_SUFFIX = '.pre-relate.bak'

/** The singleton metadata node's lookup key. */
const META_KEY = 'meta'

/** Manifest fields persisted as typed properties; everything else round-trips via `extraJson`. */
const MANIFEST_KEYS = new Set([
  'schemaVersion', 'id', 'name', 'description', 'scope', 'version', 'status',
  'owner', 'createdAt', 'updatedAt', 'publishedAt', 'tags', 'visibility',
  'defaultView', 'topics', 'nodes', 'edges',
])

/** One manifest as the store holds it: the typed model plus the full record. */
export interface GraphManifestRecord {
  manifest: GraphManifest
  /**
   * The complete manifest record, including fields the typed model does not
   * know (for example `commit`/`sourceCommit`). Writers that read-modify-write
   * pass this back so unknown fields survive exactly as they did in JSON.
   */
  raw: Record<string, unknown>
}

/** The read/write surface one {@link transact} callback works on. */
export interface GraphStoreSession {
  /** The stored record, or undefined when the store holds no metadata node. */
  readManifest(): Promise<GraphManifestRecord | undefined>
  /** Replace metadata, nodes and edges inside the open transaction. */
  writeManifest(record: GraphManifestRecord): Promise<void>
}

export type GraphStoreErrorCode = 'exists' | 'open-failed' | 'round-trip' | 'invalid-source'

/** A store-level failure; engine errors keep their own class and ride as `cause`. */
export class GraphStoreError extends Error {
  readonly code: GraphStoreErrorCode
  readonly graphDir: string

  constructor(code: GraphStoreErrorCode, graphDir: string, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'GraphStoreError'
    this.code = code
    this.graphDir = graphDir
  }
}

interface GraphStoreHandle {
  db: Database
  conn: Connection
  queue: Promise<unknown>
}

/** Process-wide registry: one handle per absolute store path (the lease allows no second). */
const handles = new Map<string, GraphStoreHandle>()

const isErrnoCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null
  && 'code' in error
  && (error as { code?: unknown }).code === code

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** A backup timestamp safe as one path segment. */
function stamp(): string {
  return new Date().toISOString().replace(/[:.]/gu, '-')
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
  } catch (error) {
    if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) return false
    throw error
  }
}

/**
 * 打开（或复用）一个图谱目录的进程内唯一句柄。
 * 前置：目录已存在（写路径先 mkdir）；租约被其他进程持有时抛 open-failed，
 * 调用方不得重试绕过——单宿主部署里一个 store 只有一个 owner。
 */
function handleFor(graphDir: string): GraphStoreHandle {
  const key = resolve(graphDir)
  const existing = handles.get(key)
  if (existing !== undefined) return existing
  let db: Database
  try {
    db = Database.open(join(key, GRAPH_STORE_FILE))
  } catch (error) {
    throw new GraphStoreError(
      'open-failed',
      key,
      `cannot open the Relate store for graph "${basename(key)}": ${messageOf(error)}`,
      { cause: error },
    )
  }
  const handle: GraphStoreHandle = { db, conn: db.connect(), queue: Promise.resolve() }
  handles.set(key, handle)
  return handle
}

/**
 * 每句柄一条操作队列：引擎的单连接合同与显式事务隔离要求同一图谱的操作串行。
 * 失败不会卡住后续操作（与 memoryPromotion.serialize 同一模式）。
 */
function enqueue<T>(handle: GraphStoreHandle, operation: () => Promise<T>): Promise<T> {
  const next = handle.queue.then(operation, operation)
  handle.queue = next.then(() => undefined, () => undefined)
  return next
}

/** Reconstruct the typed manifest and the full raw record from the stored properties. */
async function readRecord(conn: Connection): Promise<GraphManifestRecord | undefined> {
  const metaResult = await conn.queryAsync('MATCH (m:GraphMeta {key: $key}) RETURN m', { key: META_KEY })
  const metaNode = metaResult.rows[0]?.m as NodeValue | undefined
  if (metaNode === undefined) return undefined
  const p = metaNode.properties
  const optionalText = (value: unknown): string | undefined =>
    value === null || value === undefined ? undefined : String(value)
  const description = optionalText(p.description)
  const owner = optionalText(p.owner)
  const publishedAt = optionalText(p.publishedAt)
  const viewLayout = optionalText(p.viewLayout)
  const viewDirection = optionalText(p.viewDirection)
  const topicsJson = optionalText(p.topicsJson)
  const extraJson = optionalText(p.extraJson)
  const manifest: GraphManifest = {
    schemaVersion: 1,
    id: String(p.id),
    name: String(p.name),
    ...(description === undefined ? {} : { description }),
    scope: String(p.scope),
    version: Number(p.version),
    status: String(p.status) as GraphManifest['status'],
    ...(owner === undefined ? {} : { owner }),
    createdAt: String(p.createdAt),
    updatedAt: String(p.updatedAt),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    tags: Array.isArray(p.tags) ? (p.tags as string[]) : [],
    visibility: String(p.visibility) as GraphManifest['visibility'],
    ...(viewLayout === undefined && viewDirection === undefined
      ? {}
      : { defaultView: { layout: viewLayout, direction: viewDirection } }),
    ...(topicsJson === undefined ? {} : { topics: JSON.parse(topicsJson) as GraphManifest['topics'] }),
    nodes: [],
    edges: [],
  }
  // title/summary are the optional display cache (memory meta authority); rows
  // written before the cache existed return null and stay absent, so an old
  // store round-trips byte-identically through the migration comparison.
  const nodeRows = await conn.queryAsync(
    'MATCH (n:GraphNode) RETURN n.id AS id, n.path AS path, n.title AS title, n.summary AS summary ORDER BY n.ord',
  )
  manifest.nodes = nodeRows.rows.map(row => ({
    id: String(row.id),
    path: String(row.path),
    ...(row.title === null || row.title === undefined ? {} : { title: String(row.title) }),
    ...(row.summary === null || row.summary === undefined ? {} : { summary: String(row.summary) }),
  }))
  const edgeRows = await conn.queryAsync(
    'MATCH (a:GraphNode)-[r:GRAPH_EDGE]->(b:GraphNode) '
    + 'RETURN r.id AS id, a.id AS from, b.id AS to, r.type AS type, r.doc AS doc ORDER BY r.ord',
  )
  manifest.edges = edgeRows.rows.map(row => ({
    id: String(row.id),
    from: String(row.from),
    to: String(row.to),
    type: String(row.type),
    ...(row.doc === null || row.doc === undefined ? {} : { doc: String(row.doc) }),
  }))
  const extra: Record<string, unknown> = extraJson === undefined ? {} : JSON.parse(extraJson) as Record<string, unknown>
  return { manifest, raw: { ...extra, ...manifest } }
}

/**
 * 在开放事务内全量替换元数据、节点与边。
 * 后置：突变计数器与目标数量一致，否则抛 round-trip（端点缺失的边不允许静默丢失）；
 * 节点/边的 ord 属性保留 manifest 数组顺序，读回按 ord 排序，往返保真。
 */
async function writeRecord(conn: Connection, record: GraphManifestRecord, graphDir: string): Promise<void> {
  const { manifest } = record
  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record.raw)) {
    if (!MANIFEST_KEYS.has(key)) extra[key] = value
  }
  await conn.queryAsync('MATCH (n:GraphNode) DETACH DELETE n')
  await conn.queryAsync('MATCH (m:GraphMeta) DELETE m')
  const meta = await conn.queryAsync(
    'CREATE (:GraphMeta {'
    + 'key: $key, schemaVersion: $schemaVersion, id: $id, name: $name, description: $description,'
    + ' scope: $scope, version: $version, status: $status, owner: $owner,'
    + ' createdAt: $createdAt, updatedAt: $updatedAt, publishedAt: $publishedAt,'
    + ' tags: $tags, visibility: $visibility, viewLayout: $viewLayout, viewDirection: $viewDirection,'
    + ' topicsJson: $topicsJson, extraJson: $extraJson})',
    {
      key: META_KEY,
      schemaVersion: 1,
      id: manifest.id,
      name: manifest.name,
      description: manifest.description ?? null,
      scope: manifest.scope,
      version: manifest.version,
      status: manifest.status,
      owner: manifest.owner ?? null,
      createdAt: manifest.createdAt,
      updatedAt: manifest.updatedAt,
      publishedAt: manifest.publishedAt ?? null,
      tags: manifest.tags,
      visibility: manifest.visibility,
      viewLayout: manifest.defaultView?.layout ?? null,
      viewDirection: manifest.defaultView?.direction ?? null,
      topicsJson: manifest.topics === undefined ? null : JSON.stringify(manifest.topics),
      extraJson: Object.keys(extra).length === 0 ? null : JSON.stringify(extra),
    },
  )
  if (meta.stats.nodes_created !== 1) {
    throw new GraphStoreError('round-trip', graphDir, 'the metadata node was not created')
  }
  if (manifest.nodes.length > 0) {
    const rows = manifest.nodes.map((node, ord) => ({
      id: node.id, path: node.path, ord, title: node.title ?? null, summary: node.summary ?? null,
    }))
    const created = await conn.queryAsync(
      'UNWIND $rows AS row CREATE (:GraphNode {id: row.id, path: row.path, ord: row.ord, title: row.title, summary: row.summary})',
      { rows },
    )
    if (created.stats.nodes_created !== rows.length) {
      throw new GraphStoreError('round-trip', graphDir, `expected ${String(rows.length)} nodes, created ${String(created.stats.nodes_created)}`)
    }
  }
  if (manifest.edges.length > 0) {
    const rows = manifest.edges.map((edge, ord) => ({
      id: edge.id, from: edge.from, to: edge.to, type: edge.type, doc: edge.doc ?? null, ord,
    }))
    const created = await conn.queryAsync(
      'UNWIND $rows AS row '
      + 'MATCH (a:GraphNode {id: row.from}), (b:GraphNode {id: row.to}) '
      + 'CREATE (a)-[:GRAPH_EDGE {id: row.id, type: row.type, doc: row.doc, ord: row.ord}]->(b)',
      { rows },
    )
    if (created.stats.relationships_created !== rows.length) {
      throw new GraphStoreError(
        'round-trip',
        graphDir,
        `expected ${String(rows.length)} edges, created ${String(created.stats.relationships_created)}; an endpoint node is missing`,
      )
    }
  }
}

/** Whether the authoritative store file exists (never creates anything). */
export async function graphStoreExists(graphDir: string): Promise<boolean> {
  return isFile(join(resolve(graphDir), GRAPH_STORE_FILE))
}

/**
 * 读取一个图谱的 manifest 记录；store 文件不存在时返回 undefined（不创建文件）。
 * 这是读面唯一入口：graphModel.loadGraph 与 kg_* 工具都经它取拓扑。
 */
export async function readManifest(graphDir: string): Promise<GraphManifestRecord | undefined> {
  const key = resolve(graphDir)
  if (!await graphStoreExists(key)) return undefined
  const handle = handleFor(key)
  return enqueue(handle, () => readRecord(handle.conn))
}

/**
 * 在一个显式事务里执行图谱读写：fn 抛错即整体回滚，提交成功后 checkpoint 落盘。
 * 校验必须放在 fn 内（session 读 + 文档读），这样非法状态永远不会提交；
 * 队列保证同一图谱的操作串行，fn 内不得再调用会重新排队的独立读（会死锁）。
 */
export async function transact<T>(graphDir: string, fn: (session: GraphStoreSession) => Promise<T>): Promise<T> {
  const key = resolve(graphDir)
  await mkdir(key, { recursive: true })
  const handle = handleFor(key)
  return enqueue(handle, async () => {
    const session: GraphStoreSession = {
      readManifest: () => readRecord(handle.conn),
      writeManifest: record => writeRecord(handle.conn, record, key),
    }
    handle.conn.begin()
    let result: T
    try {
      result = await fn(session)
    } catch (error) {
      handle.conn.rollback()
      throw error
    }
    handle.conn.commit()
    handle.db.checkpoint()
    return result
  })
}

/** Replace one graph's manifest in a committed transaction (no validation; the caller owns it). */
export async function writeManifest(graphDir: string, record: GraphManifestRecord): Promise<void> {
  await transact(graphDir, session => session.writeManifest(record))
}

/**
 * 创建新 store；已存在即抛 exists（幂等创建由调用方先查 graphStoreExists）。
 * 失败时删除半成品文件，保证目录不会留下一个读不出 metadata 的空 store。
 */
export async function createManifest(graphDir: string, record: GraphManifestRecord): Promise<void> {
  const key = resolve(graphDir)
  if (await graphStoreExists(key)) {
    throw new GraphStoreError('exists', key, `a Relate store already exists for graph "${basename(key)}"`)
  }
  try {
    await transact(key, session => session.writeManifest(record))
  } catch (error) {
    await deleteGraphStore(key).catch(() => undefined)
    throw error
  }
}

/**
 * 删除 store 文件并撤掉注册表条目。引擎没有 close()，原生句柄到进程退出才释放，
 * 因此本函数只用于创建失败清理与离线回滚这类不再使用该句柄的路径。
 */
export async function deleteGraphStore(graphDir: string): Promise<void> {
  const key = resolve(graphDir)
  handles.delete(key)
  try {
    await unlink(join(key, GRAPH_STORE_FILE))
  } catch (error) {
    if (!isErrnoCode(error, 'ENOENT')) throw error
  }
}

/** The `graph.json` export text of one stored graph, or undefined when no store exists. */
export async function exportGraphJson(graphDir: string): Promise<string | undefined> {
  const record = await readManifest(graphDir)
  return record === undefined ? undefined : `${JSON.stringify(record.raw, null, 2)}\n`
}

/**
 * 把一段 manifest JSON 导入 store（legacy 迁移 apply 与 CLI 使用）。
 * 已存在的 store 被整体替换；解析或校验失败抛 invalid-source，不落任何字节。
 */
export async function importManifestJson(graphDir: string, jsonText: string): Promise<void> {
  const key = resolve(graphDir)
  let raw: unknown
  try {
    raw = JSON.parse(jsonText)
  } catch (error) {
    throw new GraphStoreError('invalid-source', key, `manifest is not valid JSON: ${messageOf(error)}`, { cause: error })
  }
  const parsed = parseGraphManifestRecord(raw, basename(key), join(key, GRAPH_JSON_FILE))
  const fatal = parsed.issues.find(issue => issue.severity === 'error')
  if (fatal !== undefined) {
    throw new GraphStoreError('invalid-source', key, fatal.message)
  }
  const record: GraphManifestRecord = { manifest: parsed.manifest, raw: isRecord(raw) ? raw : {} }
  if (await graphStoreExists(key)) await writeManifest(key, record)
  else await createManifest(key, record)
}

export type GraphMigrationOutcome = 'migrated' | 'already' | 'no-source' | 'blocked'

export interface GraphMigrationResult {
  outcome: GraphMigrationOutcome
  graphDir: string
  /** The backup `graph.json` was renamed to, when one was written. */
  backupPath?: string
  /** Why a migration did not happen (blocked/already detail). */
  issue?: string
}

/** Rename `graph.json` aside; an existing backup is never overwritten. */
async function backupJson(jsonPath: string): Promise<string> {
  const base = jsonPath + GRAPH_JSON_BACKUP_SUFFIX
  const target = await isFile(base) ? `${jsonPath}.${stamp()}${GRAPH_JSON_BACKUP_SUFFIX}` : base
  await rename(jsonPath, target)
  return target
}

/**
 * graph.json → Relate 一次性迁移（幂等、可回滚、保留备份）。
 * 顺序：导入新 store → 读回比对拓扑 → 把 graph.json  rename 成备份；
 * 任一步失败都不动源文件。store 已存在即跳过；若备份未完成（中断恢复）则补做备份。
 * 必须在没有句柄打开该 store 时运行（bootstrap 首载或离线 CLI）。
 */
export async function migrateGraphJson(graphDir: string): Promise<GraphMigrationResult> {
  const key = resolve(graphDir)
  const jsonPath = join(key, GRAPH_JSON_FILE)
  if (await graphStoreExists(key)) {
    if (await isFile(jsonPath)) {
      const backupPath = await backupJson(jsonPath)
      return { outcome: 'already', graphDir: key, backupPath }
    }
    return { outcome: 'already', graphDir: key }
  }
  let source: string
  try {
    source = await readFile(jsonPath, 'utf8')
  } catch (error) {
    if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) {
      return { outcome: 'no-source', graphDir: key }
    }
    throw error
  }
  let raw: unknown
  try {
    raw = JSON.parse(source)
  } catch (error) {
    return { outcome: 'blocked', graphDir: key, issue: `graph.json is not valid JSON: ${messageOf(error)}` }
  }
  const parsed = parseGraphManifestRecord(raw, basename(key), jsonPath)
  const fatal = parsed.issues.find(issue => issue.severity === 'error')
  if (fatal !== undefined) {
    return { outcome: 'blocked', graphDir: key, issue: fatal.message }
  }
  await createManifest(key, { manifest: parsed.manifest, raw: isRecord(raw) ? raw : {} })
  const back = await readManifest(key)
  if (back === undefined || JSON.stringify(back.manifest) !== JSON.stringify(parsed.manifest)) {
    await deleteGraphStore(key)
    return { outcome: 'blocked', graphDir: key, issue: 'the Relate round-trip did not reproduce the manifest' }
  }
  const backupPath = await backupJson(jsonPath)
  return { outcome: 'migrated', graphDir: key, backupPath }
}

/** Migrate every `.graphs/<id>` under one scope root; missing `.graphs/` is an empty run. */
export async function migrateScopeGraphs(scopeRoot: string): Promise<GraphMigrationResult[]> {
  const graphsDir = join(resolve(scopeRoot), '.graphs')
  let entries
  try {
    entries = await readdir(graphsDir, { withFileTypes: true })
  } catch (error) {
    if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) return []
    throw error
  }
  const ids = entries
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort()
  const results: GraphMigrationResult[] = []
  for (const id of ids) {
    const graphDir = join(graphsDir, id)
    try {
      results.push(await migrateGraphJson(graphDir))
    } catch (error) {
      // One unreadable or lease-held store must not abort the whole scope run;
      // the failure is reported on that graph's own result.
      results.push({ outcome: 'blocked', graphDir, issue: messageOf(error) })
    }
  }
  return results
}

export interface GraphRollbackResult {
  rolledBack: boolean
  graphDir: string
  reason?: string
  restoredFrom?: string
}

/** The newest pre-relate backup in one graph directory, when there is one. */
async function findBackup(graphDir: string): Promise<string | undefined> {
  const base = join(graphDir, GRAPH_JSON_FILE + GRAPH_JSON_BACKUP_SUFFIX)
  if (await isFile(base)) return base
  let entries
  try {
    entries = await readdir(graphDir)
  } catch (error) {
    if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) return undefined
    throw error
  }
  const stamped = entries
    .filter(name => name.startsWith(`${GRAPH_JSON_FILE}.`) && name.endsWith(GRAPH_JSON_BACKUP_SUFFIX))
    .sort()
  const newest = stamped[stamped.length - 1]
  return newest === undefined ? undefined : join(graphDir, newest)
}

/**
 * 离线回滚：把迁移备份恢复为 graph.json 并删除 graph.rl（备份保留）。
 * 前置：本进程未持有句柄，且宿主进程已停止——否则旧句柄仍指向被删 inode。
 * 不满足前置时拒绝并说明原因，不做任何文件操作。
 */
export async function rollbackGraphMigration(graphDir: string): Promise<GraphRollbackResult> {
  const key = resolve(graphDir)
  if (handles.has(key)) {
    return { rolledBack: false, graphDir: key, reason: 'this process holds the store handle; stop the host before rollback' }
  }
  if (!await graphStoreExists(key)) {
    return { rolledBack: false, graphDir: key, reason: 'no graph.rl to roll back' }
  }
  const backup = await findBackup(key)
  if (backup === undefined) {
    return { rolledBack: false, graphDir: key, reason: 'no pre-relate backup found' }
  }
  await copyFile(backup, join(key, GRAPH_JSON_FILE))
  await unlink(join(key, GRAPH_STORE_FILE))
  return { rolledBack: true, graphDir: key, restoredFrom: backup }
}
