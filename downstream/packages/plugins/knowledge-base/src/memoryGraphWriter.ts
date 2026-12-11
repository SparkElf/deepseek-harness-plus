/**
 * Keeps the personal-memory graph in sync with the memory files.
 *
 * The memory store owns the documents; this writer owns only
 * `<scopeRoot>/.graphs/personal-memory/graph.rl` (the Relate store). It never
 * rewrites a memory document and never duplicates a node:
 *
 * ```text
 * 个人记忆图谱/记忆日志/2026-11-12.md  ->  node memory-个人记忆图谱-记忆日志-2026-11-12
 * 个人记忆图谱/偏好.md               ->  node memory-个人记忆图谱-偏好
 * 个人记忆图谱/SOP/指标口径排查.md    ->  node memory-个人记忆图谱-SOP-指标口径排查
 * ```
 *
 * Node ids are derived from the scope-relative path and kept stable across
 * writes, so edges added later (daily document -> derived aggregate / SOP) do not
 * dangle. Every write runs in one store transaction: the topology is replaced,
 * read back and validated with `resolveLoadedGraph` + `validateGraph` before the
 * commit; a validation error rolls the whole transaction back, so the previous
 * state is restored by the engine rather than by a compensating file write.
 *
 * Each reconcile also refreshes the node DISPLAY CACHE (`title`/`summary` on the
 * manifest node): the injected `displayMeta` seam (SQLite `kb_memory_meta`) wins,
 * then the document's front-matter title and a body-derived one-line summary,
 * then a readable derived title. A `mem-<uuid>` file stem never becomes a title.
 * The cache is derived presentation for the graph canvas; the memory documents
 * and the meta authority are never rewritten from here.
 *
 * The graph is lazy: the first access creates an empty, valid
 * `personal-memory/graph.rl` so "no memories yet" still has a graph home. A
 * pre-migration `graph.json` is migrated (idempotently, with a backup) before
 * the first write.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-graph-writer
 */

import { createHash } from 'node:crypto'
import { readFile, readdir, rm, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  GraphLoadError,
  loadGraph,
  resolveLoadedGraph,
  validateGraph,
  type GraphManifest,
  type GraphManifestEdge,
  type GraphManifestNode,
} from './graphModel.ts'
import {
  GRAPH_STORE_FILE,
  createManifest,
  graphStoreExists,
  migrateGraphJson,
  transact,
} from './graphStore.ts'
import {
  MEMORY_FACT_FILE,
  MEMORY_LOG_DIR,
  MEMORY_PITFALL_FILE,
  MEMORY_PREFERENCE_FILE,
  MEMORY_PERCEPTION_DIR,
  MEMORY_SOP_DIR,
  MEMORY_ENTRY_DIRS,
  PERSONAL_MEMORY_FOLDER,
} from './memoryStore.ts'
import { parseSimpleYaml, stringifySimpleYaml, writeFileAtomic, type YamlRecord } from './memoryBindings.ts'
import { isSafeMemorySlug } from './memoryTypes.ts'
import { clipMemoryLine, firstMemorySentence, looksTechnicalMemoryValue } from './memoryDisplay.ts'
import { isTypeOnlySceneTitle } from './memoryScenes.ts'
import { SCENE_SUBSCENE_EDGE_TYPE, containmentTree } from './graphContainment.ts'

/** Default graph id, matching the design's `personal-memory/graph.rl`. */
export const PERSONAL_MEMORY_GRAPH_ID = 'personal-memory'
/** Derived scene views live under the memory root; they are graph documents, not memory entries. */
export const MEMORY_SCENES_DIR = 'scenes'
/** Edge type from a scene topic node to each member document node. */
export const SCENE_MEMBER_EDGE_TYPE = 'has_member'
/**
 * Reserved containment edge type: scene → sub-scene (from=parent, to=child).
 * Curated overlay only — derived sync never creates or removes these edges;
 * write-time tree invariants live in graphContainment.ts (kg_add / kg_set).
 */
export { SCENE_SUBSCENE_EDGE_TYPE } from './graphContainment.ts'

/** One derived scene: a kg topic node whose body is the scene cues. */
export interface MemorySceneSpec {
  /** Stable scene id (derived from the sorted member paths). */
  id: string
  title: string
  /** Scene cues; the write template requires bilingual zh+en alias trigger words. */
  cues: string
  /** Member document paths relative to the memory root. */
  memberPaths: string[]
}

/**
 * 主线/承诺节点 frontmatter 扩字段（设计 §5.2）：type 取 long_term_thread|commitment
 * （图节点类型枚举随之扩展），其余字段承载阶段/截止/主动权限/提及会话/开放问题/活跃时间。
 * 承诺=type=commitment 的节点文档 + due_at，不另建表；主线/承诺节点豁免空场景自动归档。
 */
export interface SceneThreadFields {
  type?: 'long_term_thread' | 'commitment'
  stage?: 'exploring' | 'designing' | 'implementing' | 'blocked' | 'done' | 'archived'
  /** ISO 截止时间；null/缺省=无截止（长期主线）。序列化时 null 落为缺省（YAML 无 null 标量）。 */
  due_at?: string | null
  allow_proactive_work?: boolean
  mention_sessions?: string[]
  open_questions?: string[]
  last_active_at?: string
}

const THREAD_TYPES: readonly NonNullable<SceneThreadFields['type']>[] = ['long_term_thread', 'commitment']
const THREAD_STAGES: readonly NonNullable<SceneThreadFields['stage']>[] = ['exploring', 'designing', 'implementing', 'blocked', 'done', 'archived']

/** 线程扩字段 → frontmatter 记录；枚举/时间合法性单点校验（工具入参真实边界）。 */
function threadFrontFields(fields: SceneThreadFields): YamlRecord {
  const out: YamlRecord = {}
  if (fields.type !== undefined) {
    if (!THREAD_TYPES.includes(fields.type)) {
      throw new MemoryGraphWriterError('invalid-option', `thread type must be long_term_thread or commitment, got ${JSON.stringify(fields.type)}`)
    }
    out.type = fields.type
  }
  if (fields.stage !== undefined) {
    if (!THREAD_STAGES.includes(fields.stage)) {
      throw new MemoryGraphWriterError('invalid-option', `thread stage must be one of ${THREAD_STAGES.join(', ')}, got ${JSON.stringify(fields.stage)}`)
    }
    out.stage = fields.stage
  }
  if (fields.due_at !== undefined && fields.due_at !== null) {
    if (!Number.isFinite(Date.parse(fields.due_at))) {
      throw new MemoryGraphWriterError('invalid-option', `due_at must be an ISO timestamp or null, got ${JSON.stringify(fields.due_at)}`)
    }
    out.due_at = fields.due_at
  }
  if (fields.allow_proactive_work !== undefined) out.allow_proactive_work = fields.allow_proactive_work
  if (fields.mention_sessions !== undefined) out.mention_sessions = fields.mention_sessions
  if (fields.open_questions !== undefined) out.open_questions = fields.open_questions
  if (fields.last_active_at !== undefined) {
    if (!Number.isFinite(Date.parse(fields.last_active_at))) {
      throw new MemoryGraphWriterError('invalid-option', `last_active_at must be an ISO timestamp, got ${JSON.stringify(fields.last_active_at)}`)
    }
    out.last_active_at = fields.last_active_at
  }
  return out
}

/** frontmatter 是否标记为主线/承诺节点（空场景归档豁免判据）。 */
const isThreadFront = (front: YamlRecord): boolean => front.type === 'long_term_thread' || front.type === 'commitment'

/** One scene document as the sync reads it (front matter + body). */
interface SceneDocument {
  /** File stem, e.g. `scene-abc123`. */
  id: string
  /** Memory-root-relative document path, `scenes/<id>.md`. */
  rel: string
  origin: string
  archived: boolean
  /** Member paths relative to the memory root, from `sourceRefs`. */
  memberPaths: string[]
  front: YamlRecord
  body: string
}

/** Split a scene document into its front matter and trimmed body. */
function splitSceneFrontMatter(text: string): { front: YamlRecord; body: string } {
  const lines = text.split('\n')
  if ((lines[0] ?? '').trim() === '---') {
    const closing = lines.findIndex((line, index) => index > 0 && line.trim() === '---')
    if (closing > 0) {
      return {
        front: parseSimpleYaml(lines.slice(1, closing).join('\n')) as YamlRecord,
        body: lines.slice(closing + 1).join('\n').trim(),
      }
    }
  }
  return { front: {}, body: text.trim() }
}

/** Writer construction options. */
export interface MemoryGraphWriterOptions {
  /** Personal scope root that owns `.graphs/`. */
  scopeRoot: string
  /** Memory tree relative to `scopeRoot`; defaults to `个人记忆图谱`. */
  memoryRoot?: string
  /** Graph directory id under `.graphs/`; defaults to `personal-memory`. */
  graphId?: string
  /** Manifest `scope` string; defaults to `personal`. */
  scope?: string
  /**
   * Display authority seam: memory-root-relative path → title/summary from
   * `kb_memory_meta` (display_title + entry_json). Injected by the Host so the
   * manifest display cache shows the same title/one-line summary as the memory
   * page. Absent (tests, offline CLI) the writer derives display from the
   * document front matter and body instead.
   */
  displayMeta?: () => Promise<Map<string, { title?: string; summary?: string }>>
  now?: () => Date
}

/** Result of one manifest reconciliation. */
export interface PersonalMemoryGraphResult {
  /** Absolute path of the `graph.rl` store. */
  graphPath: string
  /** Node count after the operation. */
  nodeCount: number
  /** True when the manifest was rewritten. */
  changed: boolean
}

export type MemoryGraphWriterErrorCode = 'invalid-option' | 'unsafe-path' | 'missing-memory-document' | 'invalid-graph'

export class MemoryGraphWriterError extends Error {
  readonly code: MemoryGraphWriterErrorCode

  constructor(code: MemoryGraphWriterErrorCode, message: string) {
    super(message)
    this.name = 'MemoryGraphWriterError'
    this.code = code
  }
}

const isErrnoCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null
  && 'code' in error
  && (error as { code?: unknown }).code === code

/** A `/`-separated relative path with no empty, `.` or `..` segment. */
function isSafeRelativePath(value: string): boolean {
  if (value === '' || value.includes('\0') || value.includes('\\')) return false
  if (value.startsWith('/') || /^[A-Za-z]:\//u.test(value)) return false
  return value.split('/').every(segment => segment !== '' && segment !== '.' && segment !== '..')
}

/** Deterministic id from a scope-relative document path. */
function nodeIdFor(scopePath: string): string {
  const stem = scopePath.replace(/\.md$/iu, '')
  const cleaned = stem.replace(/[^A-Za-z0-9\u4e00-\u9fff_-]+/gu, '-').replace(/^-+|-+$/gu, '')
  return `memory-${cleaned === '' ? 'document' : cleaned}`
}

const isEmptyDocument = (name: string): boolean =>
  name.startsWith('.') || !name.toLowerCase().endsWith('.md')

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** A trimmed non-empty string, or undefined. */
const cleanDisplay = (value: string | undefined): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined

/**
 * Split one memory document into its front-matter title/summary and clean body.
 * The legacy layout prefixes the front matter with an H1 title and a
 * `<!-- memory:entry -->` marker; skip those to find the block. The trigger /
 * content field doubles as a one-line summary when the meta authority is absent.
 */
function splitMemoryDoc(text: string | undefined): { frontTitle?: string; frontSummary?: string; body: string } {
  if (text === undefined) return { body: '' }
  const lines = text.split('\n')
  let start = 0
  while (start < lines.length) {
    const trimmed = (lines[start] ?? '').trim()
    if (trimmed === '' || /^#{1,6}\s/u.test(trimmed) || /^<!--.*-->$/u.test(trimmed)) { start += 1; continue }
    break
  }
  if ((lines[start] ?? '').trim() === '---') {
    const closing = lines.findIndex((line, index) => index > start && line.trim() === '---')
    if (closing > start) {
      const front = parseSimpleYaml(lines.slice(start + 1, closing).join('\n'))
      const str = (value: unknown): string | undefined =>
        typeof value === 'string' && value.trim() !== '' ? value : undefined
      return {
        frontTitle: str(front.title) ?? str(front.displayTitle),
        frontSummary: str(front.trigger) ?? str(front.statement) ?? str(front.solution) ?? str(front.value) ?? str(front.summary),
        body: lines.slice(closing + 1).join('\n').trim(),
      }
    }
  }
  return { body: text.trim() }
}

/**
 * A short readable title when neither meta nor front matter carries one.
 * A `mem-<uuid>` file stem is an internal id, never a title: fall back to the
 * body's first heading, then to the type directory's neutral label.
 */
function deriveDisplayTitle(body: string, rootRelPath: string): string {
  const segments = rootRelPath.split('/')
  const folder = segments[0] ?? ''
  const stem = (segments[segments.length - 1] ?? '').replace(/\.md$/iu, '')
  // `mem-`/`scene-` stems are internal ids at any length, never titles.
  const internalStem = /^(?:mem|scene)-/iu.test(stem)
  if (stem !== '' && !internalStem && !looksTechnicalMemoryValue(stem)) return clipMemoryLine(stem, 24)
  const heading = /^#{1,6}\s+(.+)$/mu.exec(body)
  if (heading !== null) return clipMemoryLine(heading[1] as string, 24)
  const neutral: Record<string, string> = {
    preference: '偏好记录',
    lesson: '踩坑记录',
    pitfall: '踩坑记录',
    fact: '事实记录',
  }
  return neutral[folder] ?? '记忆片段'
}

/**
 * The first content line of a body as a summary candidate: headings and the
 * Sources section are skipped, a structured `field: value` projection line
 * contributes its value, and a bullet contributes its text.
 */
function bodyPreviewLine(body: string): string {
  const lines = body.split('\n')
    .map(line => line.trim())
    .filter(line => line !== '' && !line.startsWith('## Sources')
      && !line.startsWith('<!--') && line !== '---')
  // The structured projection leads with label/key lines; the content field
  // (statement/solution/value/summary) is the sentence a reader wants.
  for (const line of lines) {
    const preferred = /^(?:statement|solution|value|summary):\s*(.+)$/u.exec(line)
    if (preferred !== null) return preferred[1] as string
  }
  for (const line of lines) {
    if (/^#{1,6}\s/u.test(line)) continue
    if (/^[-*]\s/u.test(line)) return line.replace(/^[-*]\s+/u, '')
    const field = /^[A-Za-z][A-Za-z ]*:\s*(.+)$/u.exec(line)
    if (field !== null) return field[1] as string
    return line
  }
  return ''
}

/** Keep only manifest nodes under one memory root. */
const isUnder = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`)

/**
 * Owns one personal-memory Relate store.
 *
 * A single writer is assumed (the guardian session); `registerPath` is the
 * incremental hook after a store write, `removePath` after a SOP delete, and
 * `syncAll` is the reconciliation pass that can be run at any time.
 */
export class MemoryGraphWriter {
  private readonly scopeRoot: string
  private readonly memoryRoot: string
  private readonly graphId: string
  private readonly scope: string
  private readonly clock: () => Date
  private readonly displayMeta: (() => Promise<Map<string, { title?: string; summary?: string }>>) | undefined

  constructor(options: MemoryGraphWriterOptions) {
    if (typeof options.scopeRoot !== 'string' || options.scopeRoot.trim() === '') {
      throw new MemoryGraphWriterError('invalid-option', 'scopeRoot must be a non-empty path')
    }
    const memoryRoot = options.memoryRoot ?? PERSONAL_MEMORY_FOLDER
    if (!isSafeRelativePath(memoryRoot)) {
      throw new MemoryGraphWriterError('invalid-option', `memoryRoot must be a safe relative path, got ${JSON.stringify(memoryRoot)}`)
    }
    const graphId = options.graphId ?? PERSONAL_MEMORY_GRAPH_ID
    if (!isSafeMemorySlug(graphId)) {
      throw new MemoryGraphWriterError('invalid-option', `graphId must be one safe path segment, got ${JSON.stringify(graphId)}`)
    }
    const scope = options.scope ?? 'personal'
    if (typeof scope !== 'string' || scope.trim() === '') {
      throw new MemoryGraphWriterError('invalid-option', 'scope must be a non-empty string')
    }
    this.scopeRoot = resolve(options.scopeRoot)
    this.memoryRoot = memoryRoot
    this.graphId = graphId
    this.scope = scope
    this.clock = options.now ?? ((): Date => new Date())
    this.displayMeta = options.displayMeta
  }

  /** Absolute `.graphs/<graphId>` directory owned by this writer. */
  private get graphDir(): string {
    return join(this.scopeRoot, '.graphs', this.graphId)
  }

  /** Absolute store path owned by this writer. */
  get graphPath(): string {
    return join(this.graphDir, GRAPH_STORE_FILE)
  }

  /** Absolute root of the memory documents. */
  get memoryPath(): string {
    return join(this.scopeRoot, ...this.memoryRoot.split('/'))
  }

  /** Create an empty, valid graph on first access; idempotent afterwards. */
  async ensureGraph(): Promise<PersonalMemoryGraphResult> {
    const existing = await this.tryLoadManifest()
    if (existing !== undefined) {
      // A JSON-only graph is unmigrated: bootstrap is a write surface, so the
      // migration happens here once (idempotent, keeps a backup).
      if (!await graphStoreExists(this.graphDir)) await migrateGraphJson(this.graphDir)
      return { graphPath: this.graphPath, nodeCount: existing.nodes.length, changed: false }
    }
    const manifest = this.emptyManifest()
    await createManifest(this.graphDir, { manifest, raw: manifest as unknown as Record<string, unknown> })
    return { graphPath: this.graphPath, nodeCount: 0, changed: true }
  }

  /**
   * Register one document that the store just wrote.
   *
   * `memoryRelativePath` is relative to the memory root (for example
   * `记忆日志/2026-11-12.md` or `SOP/指标口径排查.md`). The file must exist: a
   * manifest node pointing at nothing is a validator error.
   */
  async registerPath(memoryRelativePath: string): Promise<PersonalMemoryGraphResult> {
    if (typeof memoryRelativePath !== 'string' || !isSafeRelativePath(memoryRelativePath) || isEmptyDocument(memoryRelativePath)) {
      throw new MemoryGraphWriterError(
        'unsafe-path',
        `memory path must be a safe .md path relative to the memory root, got ${JSON.stringify(memoryRelativePath)}`,
      )
    }
    const absolute = join(this.memoryPath, ...memoryRelativePath.split('/'))
    if (!(await this.isFile(absolute))) {
      throw new MemoryGraphWriterError('missing-memory-document', `memory document ${memoryRelativePath} does not exist`)
    }
    const scopePath = `${this.memoryRoot}/${memoryRelativePath}`
    const manifest = (await this.tryLoadManifest()) ?? this.emptyManifest()
    const desired = new Set(this.memoryPathsOf(manifest))
    desired.add(scopePath)
    return this.reconcile(manifest, desired)
  }

  /** Drop one document node and any edge that referenced it. */
  async removePath(memoryRelativePath: string): Promise<PersonalMemoryGraphResult> {
    if (typeof memoryRelativePath !== 'string' || !isSafeRelativePath(memoryRelativePath)) {
      throw new MemoryGraphWriterError('unsafe-path', `memory path is not safe: ${JSON.stringify(memoryRelativePath)}`)
    }
    const scopePath = `${this.memoryRoot}/${memoryRelativePath}`
    const manifest = (await this.tryLoadManifest()) ?? this.emptyManifest()
    const desired = new Set(this.memoryPathsOf(manifest))
    desired.delete(scopePath)
    return this.reconcile(manifest, desired)
  }

  /**
   * Reconcile the manifest with the memory files that exist on disk.
   *
   * Adds nodes for new files, removes nodes whose memory document disappeared,
   * and drops edges that would no longer resolve. Nodes outside the memory root
   * are left alone; the manifest stays `validateGraph`-clean.
   */
  async syncAll(): Promise<PersonalMemoryGraphResult> {
    const existing = await this.tryLoadManifest()
    const manifest = existing ?? this.emptyManifest()
    return this.reconcile(manifest, new Set(await this.scanMemoryPaths()), existing === undefined)
  }

  /**
   * Rebuild the derived scene layer: scene topic documents under `scenes/` plus
   * `has_member` edges to the member document nodes.
   *
   * Scenes are a DERIVED view, not a second authority: an existing scene document
   * keeps its bytes (the guardian/user may have refined title/cues), a stale
   * AI-derived scene is removed, and a curated scene (`origin` other than `ai`)
   * survives even when clustering no longer produces it.
   *
   * CURATED MEMBERSHIP IS AUTHORITATIVE. Structural clustering is candidate
   * recall, not a membership decision: a derived spec that claims a curated
   * scene by id, or would adopt one by majority overlap (≥2 shared documents,
   * ≥half of each side), is DEFERRED — the curated document keeps its recorded
   * `sourceRefs` and the spec id is reported in `deferred` so the guardian can
   * audit the novel members and merge them semantically via
   * `updateScene(memberPaths)`. Only `origin: ai` drafts take derived membership:
   * - a wanted spec whose id already exists as an ai draft keeps the document's
   *   title/cues and refreshes `sourceRefs` to the spec membership;
   * - an archived curated scene claimed by a spec is revived with the spec
   *   membership (re-derivation);
   * - a surviving curated scene nobody claimed keeps the membership recorded in
   *   its `sourceRefs`, resolved against the files that still exist;
   * - a curated scene with zero resolvable members is archived (`status:
   *   archived` in front matter; recall skips it, `update` revives it).
   */
  async syncScenes(scenes: MemorySceneSpec[]): Promise<PersonalMemoryGraphResult & { archived: string[]; inherited: string[]; deferred: string[] }> {
    const existing = await this.readSceneDocuments()
    const archived: string[] = []
    const inherited: string[] = []
    const deferred: string[] = []
    const claimed = new Set<string>()
    const wanted = new Map<string, MemorySceneSpec>()
    for (const spec of [...scenes].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))) {
      const memberPaths = [...new Set(spec.memberPaths)].sort()
      let id = spec.id
      const existingDoc = existing.get(id)
      if (existingDoc !== undefined) {
        claimed.add(id)
        if (existingDoc.origin !== 'ai' && !existingDoc.archived) {
          // Curated membership is the guardian's semantic decision; the derived
          // spec is a candidate only. Its novel members surface as unassigned.
          deferred.push(spec.id)
          continue
        }
      } else {
        // Adopt a curated successor: majority overlap on both sides, deterministic pick.
        let best: { doc: SceneDocument; overlap: number } | undefined
        for (const doc of existing.values()) {
          if (doc.origin === 'ai' || doc.archived || claimed.has(doc.id)) continue
          const old = new Set(doc.memberPaths)
          const overlap = memberPaths.filter(path => old.has(path)).length
          if (overlap < 2 || overlap * 2 < memberPaths.length || overlap * 2 < old.size) continue
          if (best === undefined || overlap > best.overlap || (overlap === best.overlap && doc.id < best.doc.id)) {
            best = { doc, overlap }
          }
        }
        if (best !== undefined) {
          id = best.doc.id
          claimed.add(id)
          inherited.push(id)
          // The refined scene survives the drift, but keeps ITS membership; the
          // successor cluster's novel members are deferred to the guardian.
          deferred.push(spec.id)
          continue
        }
      }
      wanted.set(`${MEMORY_SCENES_DIR}/${id}.md`, { ...spec, id, memberPaths })
    }

    // Write new derived documents; refresh membership of claimed ones in place.
    for (const [rel, spec] of wanted) {
      const absolute = join(this.memoryPath, ...rel.split('/'))
      const doc = existing.get(spec.id)
      const scopeRefs = spec.memberPaths.map(member => `${this.memoryRoot}/${member}`)
      if (doc === undefined) {
        const fields = {
          id: nodeIdFor(`${this.memoryRoot}/${rel}`),
          type: 'topic',
          title: spec.title,
          authority: 'advisory',
          internalizable: true,
          origin: 'ai',
          reviewStatus: 'draft',
          tags: ['scene'],
          sourceRefs: scopeRefs,
        }
        await writeFileAtomic(absolute, `---\n${stringifySimpleYaml(fields)}---\n\n${spec.cues.trim()}\n`)
        continue
      }
      const sameMembers = JSON.stringify(doc.memberPaths) === JSON.stringify(spec.memberPaths)
      // An unrefined derived draft whose title is a pure type label is
      // regenerated even when membership is unchanged: a type name never names
      // a scene, and an `origin: ai` draft carries no curation to preserve.
      const staleTypeDraft = doc.origin === 'ai'
        && isTypeOnlySceneTitle(typeof doc.front.title === 'string' ? doc.front.title : '')
      if (sameMembers && !doc.archived && !staleTypeDraft) continue // keep the refined bytes untouched
      const front: YamlRecord = { ...doc.front, sourceRefs: scopeRefs, ...(staleTypeDraft ? { title: spec.title } : {}) }
      if (doc.archived) delete front.status // re-derived membership revives the scene
      await this.writeSceneDocument(rel, front, staleTypeDraft ? spec.cues : doc.body)
    }

    // Stale derived documents go; curated ones stay with their recorded membership.
    for (const doc of existing.values()) {
      if (wanted.has(doc.rel) || doc.origin !== 'ai') continue
      await rm(join(this.memoryPath, ...doc.rel.split('/')), { force: true })
    }

    const memoryPaths = new Set(await this.scanMemoryPaths())
    const edgeMembers = new Map<string, string[]>()
    for (const [rel, spec] of wanted) {
      edgeMembers.set(spec.id, spec.memberPaths.filter(member => memoryPaths.has(`${this.memoryRoot}/${member}`)))
    }
    // Container parents (curated scenes with live sub-scene children) are not
    // empty: their content is the subtree, so the empty-scene archive skips them.
    const existingManifest = await this.tryLoadManifest()
    const sceneNodes = existingManifest?.nodes ?? []
    const sceneNodeId = (sceneId: string): string | undefined =>
      sceneNodes.find(node => node.path === `${this.memoryRoot}/${MEMORY_SCENES_DIR}/${sceneId}.md`)?.id
    const subsceneTree = containmentTree((existingManifest?.edges ?? [])
      .filter(edge => edge.type === SCENE_SUBSCENE_EDGE_TYPE))
    // Empty-scene archiving is a fixed point, not a per-document pass: archiving
    // a child can make its container parent empty in the SAME sync, regardless
    // of document iteration order.
    const curatedDocs = [...existing.values()].filter(doc => !wanted.has(doc.rel) && doc.origin !== 'ai')
    const resolvableByDoc = new Map(curatedDocs.map(doc => [
      doc.id,
      doc.memberPaths.filter(member => memoryPaths.has(`${this.memoryRoot}/${member}`)),
    ] as const))
    const willArchive = new Set<string>()
    const childSceneIds = (docId: string): string[] => {
      const parentNodeId = sceneNodeId(docId)
      if (parentNodeId === undefined) return []
      const prefix = `${this.memoryRoot}/${MEMORY_SCENES_DIR}/`
      const ids: string[] = []
      for (const childId of subsceneTree.childrenOf.get(parentNodeId) ?? []) {
        const childNode = sceneNodes.find(node => node.id === childId)
        if (childNode === undefined || !childNode.path.startsWith(prefix)) continue
        ids.push(childNode.path.slice(prefix.length).replace(/\.md$/iu, ''))
      }
      return ids
    }
    let cascadeChanged = true
    while (cascadeChanged) {
      cascadeChanged = false
      for (const doc of curatedDocs) {
        // 主线/承诺节点是权威节点不是派生簇：无成员也存活（承诺核销前不归档）。
        if (doc.archived || willArchive.has(doc.id) || isThreadFront(doc.front)) continue
        if ((resolvableByDoc.get(doc.id) ?? []).length > 0) continue
        const hasLiveChild = childSceneIds(doc.id).some(childId => {
          const childDoc = existing.get(childId)
          return childDoc !== undefined && !childDoc.archived && !willArchive.has(childId)
        })
        if (!hasLiveChild) {
          willArchive.add(doc.id)
          cascadeChanged = true
        }
      }
    }
    for (const doc of curatedDocs) {
      if (willArchive.has(doc.id)) {
        await this.writeSceneDocument(doc.rel, { ...doc.front, status: 'archived' }, doc.body)
        archived.push(doc.id)
      }
      edgeMembers.set(doc.id, resolvableByDoc.get(doc.id) ?? [])
    }

    const manifest = existingManifest ?? this.emptyManifest()
    const result = await this.reconcile(manifest, memoryPaths, existingManifest === undefined, pathToId =>
      this.sceneEdgesFrom(edgeMembers, pathToId))
    return { ...result, archived, inherited, deferred }
  }

  /**
   * Create one curated scene (guardian `memory_scenes(create)`): a topic document
   * with `origin: mixed` that survives derived re-syncs, plus `has_member` edges.
   * Member paths must be existing memory documents; the id defaults to the
   * content hash of the sorted member paths.
   *
   * An EMPTY memberPaths array creates a container parent (a domain/project root
   * whose content is its sub-scenes, linked later via `kg_add type=has_subscene`);
   * its id then hashes title+cues instead of the empty member list. A container
   * with live sub-scene children is not "empty" and survives the sync's
   * empty-scene archiving.
   */
  async createScene(spec: { id?: string; title: string; cues: string; memberPaths: string[] } & SceneThreadFields): Promise<{ id: string; path: string; members: number }> {
    const title = spec.title.trim()
    const cues = spec.cues.trim()
    if (title === '' || cues === '') {
      throw new MemoryGraphWriterError('invalid-option', 'scene title and cues must be non-empty')
    }
    if (isTypeOnlySceneTitle(title)) {
      throw new MemoryGraphWriterError(
        'invalid-option',
        `scene title must name one semantic topic (project/domain/task event); a memory-type label is a filter facet, not a scene: ${JSON.stringify(spec.title)}`,
      )
    }
    if (!Array.isArray(spec.memberPaths)) {
      throw new MemoryGraphWriterError('invalid-option', 'scene memberPaths must be an array of memory document paths (empty = container parent for sub-scenes)')
    }
    const memberPaths = [...new Set(spec.memberPaths.map(path => path.trim()))].sort()
    for (const member of memberPaths) {
      if (!isSafeRelativePath(member) || !member.toLowerCase().endsWith('.md')) {
        throw new MemoryGraphWriterError('unsafe-path', `scene member path is not a safe .md path: ${JSON.stringify(member)}`)
      }
      if (!(await this.isFile(join(this.memoryPath, ...member.split('/'))))) {
        throw new MemoryGraphWriterError('missing-memory-document', `scene member document ${member} does not exist`)
      }
    }
    const requested = spec.id?.trim() ?? ''
    const id = requested === ''
      ? `scene-${createHash('sha1').update(memberPaths.length > 0 ? memberPaths.join('\u0000') : `${title}\u0000${cues}`).digest('hex').slice(0, 10)}`
      : requested
    if (!isSafeMemorySlug(id)) {
      throw new MemoryGraphWriterError('unsafe-path', `scene id is not a safe file name: ${JSON.stringify(id)}`)
    }
    const rel = `${MEMORY_SCENES_DIR}/${id}.md`
    if (await this.isFile(join(this.memoryPath, ...rel.split('/')))) {
      throw new MemoryGraphWriterError('invalid-option', `scene ${id} already exists; refine it with memory_scenes(update)`)
    }
    const fields = {
      id: nodeIdFor(`${this.memoryRoot}/${rel}`),
      type: 'topic',
      title,
      authority: 'advisory',
      internalizable: true,
      origin: 'mixed',
      reviewStatus: 'draft',
      tags: ['scene'],
      sourceRefs: memberPaths.map(member => `${this.memoryRoot}/${member}`),
      // 主线/承诺扩字段：type 覆盖默认 topic（图节点类型枚举已含这两个值）。
      ...threadFrontFields(spec),
    }
    await writeFileAtomic(join(this.memoryPath, ...rel.split('/')), `---\n${stringifySimpleYaml(fields)}---\n\n${cues}\n`)
    const documents = await this.readSceneDocuments()
    const memoryPaths = new Set(await this.scanMemoryPaths())
    const edgeMembers = new Map<string, string[]>()
    for (const doc of documents.values()) {
      edgeMembers.set(doc.id, doc.memberPaths.filter(member => memoryPaths.has(`${this.memoryRoot}/${member}`)))
    }
    const manifest = (await this.tryLoadManifest()) ?? this.emptyManifest()
    await this.reconcile(manifest, memoryPaths, false, pathToId => this.sceneEdgesFrom(edgeMembers, pathToId))
    return { id, path: rel, members: memberPaths.length }
  }

  /** has_member edges for every scene document, resolved against the manifest nodes. */
  private sceneEdgesFrom(edgeMembers: Map<string, string[]>, pathToId: Map<string, string>): GraphManifestEdge[] {
    const edges: GraphManifestEdge[] = []
    for (const sceneId of [...edgeMembers.keys()].sort()) {
      const from = pathToId.get(`${this.memoryRoot}/${MEMORY_SCENES_DIR}/${sceneId}.md`)
      if (from === undefined) continue
      for (const member of [...new Set(edgeMembers.get(sceneId)!)].sort()) {
        const to = pathToId.get(`${this.memoryRoot}/${member}`)
        if (to === undefined) continue
        edges.push({ id: `${sceneId}--${to}`, from, to, type: SCENE_MEMBER_EDGE_TYPE })
      }
    }
    return edges
  }

  /** Read every scene document's front matter and recorded membership. */
  private async readSceneDocuments(): Promise<Map<string, SceneDocument>> {
    const directory = join(this.memoryPath, MEMORY_SCENES_DIR)
    let names: string[] = []
    try {
      names = (await readdir(directory, { withFileTypes: true }))
        .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
        .map(entry => entry.name).sort()
    } catch (error) {
      if (!isErrnoCode(error, 'ENOENT') && !isErrnoCode(error, 'ENOTDIR')) throw error
    }
    const documents = new Map<string, SceneDocument>()
    const prefix = `${this.memoryRoot}/`
    for (const name of names) {
      const rel = `${MEMORY_SCENES_DIR}/${name}`
      const text = await readFileSafe(join(this.memoryPath, ...rel.split('/')))
      if (text === undefined) continue
      const { front, body } = splitSceneFrontMatter(text)
      const refs = Array.isArray(front.sourceRefs)
        ? (front.sourceRefs as unknown[]).filter((value): value is string => typeof value === 'string')
        : []
      const memberPaths = [...new Set(
        refs.filter(ref => ref.startsWith(prefix)).map(ref => ref.slice(prefix.length)).filter(isSafeRelativePath),
      )].sort()
      const id = name.slice(0, -3)
      documents.set(id, {
        id,
        rel,
        // A document without an explicit origin is hand-authored: keep it like
        // the pre-v2 sync did (only `origin: ai` marks derived output).
        origin: typeof front.origin === 'string' && front.origin.trim() !== '' ? front.origin : 'mixed',
        archived: front.status === 'archived',
        memberPaths,
        front,
        body,
      })
    }
    return documents
  }

  /** Rewrite one scene document, coercing internalizable back to a real boolean. */
  private async writeSceneDocument(rel: string, front: YamlRecord, body: string): Promise<void> {
    const fields = {
      ...front,
      internalizable: front.internalizable === true || front.internalizable === 'true',
    }
    await writeFileAtomic(join(this.memoryPath, ...rel.split('/')), `---\n${stringifySimpleYaml(fields)}---\n\n${body}\n`)
  }

  private memoryPathsOf(manifest: GraphManifest): string[] {
    return manifest.nodes
      .map(node => node.path)
      .filter(path => isUnder(path, this.memoryRoot))
  }

  /**
   * Refine one scene document (title/cues). A manual refinement marks the scene
   * `origin: mixed` so the next derived sync keeps it even when clustering
   * changes. `memberPaths` is the guardian's semantic membership decision: it
   * rewrites `sourceRefs` and rebuilds `has_member` edges, and survives every
   * later derived sync (curated membership is authoritative). An empty array
   * clears membership (the next sync archives the scene). Refining an archived
   * scene revives it (the archived mark is cleared).
   */
  async updateScene(sceneId: string, patch: { title?: string; cues?: string; memberPaths?: string[] } & SceneThreadFields): Promise<{ path: string; updated: boolean; members?: number }> {
    if (!isSafeMemorySlug(sceneId)) {
      throw new MemoryGraphWriterError('unsafe-path', `scene id is not a safe file name: ${JSON.stringify(sceneId)}`)
    }
    const rel = `${MEMORY_SCENES_DIR}/${sceneId}.md`
    const absolute = join(this.memoryPath, ...rel.split('/'))
    const text = await readFileSafe(absolute)
    if (text === undefined) {
      throw new MemoryGraphWriterError('missing-memory-document', `scene ${sceneId} does not exist`)
    }
    const { front, body } = splitSceneFrontMatter(text)
    const title = patch.title?.trim() ?? (typeof front.title === 'string' ? front.title : sceneId)
    if (patch.title !== undefined && isTypeOnlySceneTitle(title)) {
      throw new MemoryGraphWriterError(
        'invalid-option',
        `scene title must name one semantic topic (project/domain/task event); a memory-type label is a filter facet, not a scene: ${JSON.stringify(patch.title)}`,
      )
    }
    const cues = patch.cues?.trim() ?? body
    let memberPaths: string[] | undefined
    if (patch.memberPaths !== undefined) {
      if (!Array.isArray(patch.memberPaths)) {
        throw new MemoryGraphWriterError('invalid-option', 'scene memberPaths must be an array of memory document paths')
      }
      memberPaths = [...new Set(patch.memberPaths.map(path => path.trim()))].sort()
      for (const member of memberPaths) {
        if (!isSafeRelativePath(member) || !member.toLowerCase().endsWith('.md')) {
          throw new MemoryGraphWriterError('unsafe-path', `scene member path is not a safe .md path: ${JSON.stringify(member)}`)
        }
        if (!(await this.isFile(join(this.memoryPath, ...member.split('/'))))) {
          throw new MemoryGraphWriterError('missing-memory-document', `scene member document ${member} does not exist`)
        }
      }
    }
    // parseSimpleYaml reads scalars as strings; the graph loader needs a real
    // boolean for internalizable, so coerce it back before re-serializing.
    const fields: YamlRecord = {
      ...front,
      title,
      origin: 'mixed',
      internalizable: front.internalizable === true || front.internalizable === 'true',
      ...threadFrontFields(patch),
      ...(memberPaths === undefined ? {} : { sourceRefs: memberPaths.map(member => `${this.memoryRoot}/${member}`) }),
    }
    if (fields.status === 'archived') delete fields.status
    await writeFileAtomic(absolute, `---\n${stringifySimpleYaml(fields)}---\n\n${cues}\n`)
    if (memberPaths !== undefined) {
      // Rebuild has_member edges from every scene document's recorded membership.
      const documents = await this.readSceneDocuments()
      const memoryPaths = new Set(await this.scanMemoryPaths())
      const edgeMembers = new Map<string, string[]>()
      for (const doc of documents.values()) {
        edgeMembers.set(doc.id, doc.memberPaths.filter(member => memoryPaths.has(`${this.memoryRoot}/${member}`)))
      }
      const manifest = (await this.tryLoadManifest()) ?? this.emptyManifest()
      await this.reconcile(manifest, memoryPaths, false, pathToId => this.sceneEdgesFrom(edgeMembers, pathToId))
    }
    return { path: rel, updated: true, ...(memberPaths === undefined ? {} : { members: memberPaths.length }) }
  }

  /** Current scene documents with their member edges (derived view listing). */
  async listScenes(): Promise<Array<{
    id: string; title: string; cues: string; origin: string; archived: boolean; members: string[]
    /** Manifest node id of the scene document (kg_add edge endpoint); absent without a manifest. */
    nodeId?: string
    /** Containment parent scene id (`has_subscene`), when the scene is a sub-scene. */
    parent?: string
    /** Direct sub-scene ids (`has_subscene` children), in manifest edge order. */
    subscenes: string[]
    /** 主线/承诺扩字段（设计 §5.2）：仅 frontmatter 携带时返回。 */
    type?: 'long_term_thread' | 'commitment'
    stage?: string
    due_at?: string
    allow_proactive_work?: boolean
    mention_sessions?: string[]
    open_questions?: string[]
    last_active_at?: string
  }>> {
    const manifest = await this.tryLoadManifest()
    const scenes: Array<{
      id: string; title: string; cues: string; origin: string; archived: boolean; members: string[]
      nodeId?: string; parent?: string; subscenes: string[]
      type?: 'long_term_thread' | 'commitment'; stage?: string; due_at?: string
      allow_proactive_work?: boolean; mention_sessions?: string[]; open_questions?: string[]; last_active_at?: string
    }> = []
    const directory = join(this.memoryPath, MEMORY_SCENES_DIR)
    let names: string[] = []
    try {
      names = (await readdir(directory, { withFileTypes: true }))
        .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
        .map(entry => entry.name).sort()
    } catch (error) {
      if (!isErrnoCode(error, 'ENOENT') && !isErrnoCode(error, 'ENOTDIR')) throw error
    }
    const nodeIdByPath = new Map((manifest?.nodes ?? []).map(node => [node.path, node.id] as const))
    const scenePrefix = `${this.memoryRoot}/${MEMORY_SCENES_DIR}/`
    const sceneIdByNodeId = new Map<string, string>()
    for (const node of manifest?.nodes ?? []) {
      if (node.path.startsWith(scenePrefix) && node.path.toLowerCase().endsWith('.md')) {
        sceneIdByNodeId.set(node.id, node.path.slice(scenePrefix.length).replace(/\.md$/iu, ''))
      }
    }
    const subsceneTree = containmentTree((manifest?.edges ?? []).filter(edge => edge.type === SCENE_SUBSCENE_EDGE_TYPE))
    for (const name of names) {
      const rel = `${MEMORY_SCENES_DIR}/${name}`
      const text = await readFileSafe(join(this.memoryPath, ...rel.split('/')))
      if (text === undefined) continue
      const { front, body } = splitSceneFrontMatter(text)
      const sceneNodeId = nodeIdByPath.get(`${this.memoryRoot}/${rel}`)
      const members = (manifest?.edges ?? [])
        .filter(edge => edge.type === SCENE_MEMBER_EDGE_TYPE && edge.from === sceneNodeId)
        .map(edge => {
          const node = manifest?.nodes.find(candidate => candidate.id === edge.to)
          return node === undefined ? edge.to : node.path.slice(this.memoryRoot.length + 1)
        })
        .sort()
      const parentNodeId = sceneNodeId === undefined ? undefined : subsceneTree.parentOf.get(sceneNodeId)
      const parentSceneId = parentNodeId === undefined ? undefined : sceneIdByNodeId.get(parentNodeId)
      const subsceneIds = sceneNodeId === undefined ? [] : (subsceneTree.childrenOf.get(sceneNodeId) ?? [])
        .map(childNodeId => sceneIdByNodeId.get(childNodeId))
        .filter((childId): childId is string => childId !== undefined)
      scenes.push({
        id: name.slice(0, -3),
        title: typeof front.title === 'string' ? front.title : name.slice(0, -3),
        cues: body,
        origin: typeof front.origin === 'string' ? front.origin : 'ai',
        archived: front.status === 'archived',
        members,
        ...(sceneNodeId === undefined ? {} : { nodeId: sceneNodeId }),
        ...(parentSceneId === undefined ? {} : { parent: parentSceneId }),
        subscenes: subsceneIds,
        // parseSimpleYaml 标量读回字符串：布尔/数组按现成方言 coercion 还原。
        ...(front.type === 'long_term_thread' || front.type === 'commitment' ? { type: front.type } : {}),
        ...(typeof front.stage === 'string' ? { stage: front.stage } : {}),
        ...(typeof front.due_at === 'string' ? { due_at: front.due_at } : {}),
        ...(front.allow_proactive_work === undefined ? {} : { allow_proactive_work: front.allow_proactive_work === true || front.allow_proactive_work === 'true' }),
        ...(Array.isArray(front.mention_sessions) ? { mention_sessions: front.mention_sessions as string[] } : {}),
        ...(Array.isArray(front.open_questions) ? { open_questions: front.open_questions as string[] } : {}),
        ...(typeof front.last_active_at === 'string' ? { last_active_at: front.last_active_at } : {}),
      })
    }
    return scenes
  }

  /**
   * Member paths of every live curated scene (origin other than `ai`, not
   * archived). These documents already have a semantic home decided by the
   * guardian: derived clustering takes them OUT of its input so drafts never
   * re-list curated members into mixed candidate scenes. New entries about a
   * curated topic surface as unassigned for the guardian's semantic merge.
   */
  async curatedMemberPaths(): Promise<Set<string>> {
    const documents = await this.readSceneDocuments()
    const paths = new Set<string>()
    for (const doc of documents.values()) {
      if (doc.origin === 'ai' || doc.archived) continue
      for (const member of doc.memberPaths) paths.add(member)
    }
    return paths
  }

  private async scanMemoryPaths(): Promise<string[]> {
    const paths: string[] = []
    // per-entry 文件是权威节点；某类型已有 per-entry 时，聚合视图不再重复入图。
    const perEntryTypes = new Set<string>()
    const dirs: Array<[string, string]> = Object.entries(MEMORY_ENTRY_DIRS)
    // 迁移前的旧 pitfall/ 目录同样入图（lesson 双读兼容）。
    dirs.push(['lesson', 'pitfall'])
    for (const [type, dir] of dirs) {
      const directory = join(this.memoryPath, dir)
      let entries
      try {
        entries = await readdir(directory, { withFileTypes: true })
      } catch (error) {
        if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) continue
        throw error
      }
      for (const entry of entries) {
        if (!entry.isFile() || isEmptyDocument(entry.name)) continue
        paths.push(`${this.memoryRoot}/${dir}/${entry.name}`)
        perEntryTypes.add(type)
      }
    }
    for (const [file, type] of [
      [MEMORY_PREFERENCE_FILE, 'preference'],
      [MEMORY_PITFALL_FILE, 'lesson'],
      [MEMORY_FACT_FILE, 'fact'],
    ] as const) {
      if (perEntryTypes.has(type)) continue
      if (await this.isFile(join(this.memoryPath, file))) paths.push(`${this.memoryRoot}/${file}`)
    }
    for (const folder of [MEMORY_LOG_DIR, MEMORY_SOP_DIR, MEMORY_SCENES_DIR]) {
      const directory = join(this.memoryPath, ...folder.split('/'))
      let entries
      try {
        entries = await readdir(directory, { withFileTypes: true })
      } catch (error) {
        if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) continue
        throw error
      }
      for (const entry of entries) {
        if (!entry.isFile() || isEmptyDocument(entry.name)) continue
        if (folder === MEMORY_SOP_DIR && !isSafeMemorySlug(entry.name.slice(0, -3))) continue
        paths.push(`${this.memoryRoot}/${folder}/${entry.name}`)
      }
    }
    // 主动感知观察目录（递归一层）与 per-entry 同样入图；不挂 scene（聚类侧排除）。
    let perceptionDirs: string[] = []
    try {
      perceptionDirs = (await readdir(join(this.memoryPath, MEMORY_PERCEPTION_DIR), { withFileTypes: true }))
        .filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
    } catch (error) {
      if (!isErrnoCode(error, 'ENOENT') && !isErrnoCode(error, 'ENOTDIR')) throw error
    }
    for (const dimDir of perceptionDirs) {
      const rel = `${MEMORY_PERCEPTION_DIR}/${dimDir}`
      let entries
      try {
        entries = await readdir(join(this.memoryPath, rel), { withFileTypes: true })
      } catch (error) {
        if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) continue
        throw error
      }
      for (const entry of entries) {
        if (!entry.isFile() || isEmptyDocument(entry.name)) continue
        paths.push(`${this.memoryRoot}/${rel}/${entry.name}`)
      }
    }
    return paths.sort()
  }

  private async reconcile(
    manifest: GraphManifest,
    desiredMemoryPaths: Set<string>,
    forceCreate = false,
    sceneEdges?: (pathToId: Map<string, string>) => GraphManifestEdge[],
  ): Promise<PersonalMemoryGraphResult> {
    const externalNodes = manifest.nodes.filter(node => !isUnder(node.path, this.memoryRoot))
    const existingMemoryNodes = new Map(
      manifest.nodes
        .filter(node => isUnder(node.path, this.memoryRoot))
        .map(node => [node.path, node] as const),
    )
    const usedIds = new Map<string, string>()
    for (const node of [...externalNodes, ...existingMemoryNodes.values()]) usedIds.set(node.id, node.path)

    // Display authority: one meta read per reconcile; a meta failure degrades to
    // file-derived display instead of blocking the topology sync.
    let displayMeta = new Map<string, { title?: string; summary?: string }>()
    if (this.displayMeta !== undefined) {
      try {
        displayMeta = await this.displayMeta()
      } catch {
        displayMeta = new Map()
      }
    }

    const memoryNodes: GraphManifestNode[] = []
    for (const path of [...desiredMemoryPaths].sort()) {
      const existing = existingMemoryNodes.get(path)
      let id = existing?.id
      if (id === undefined) {
        id = nodeIdFor(path)
        let suffix = 2
        while (usedIds.has(id) && usedIds.get(id) !== path) {
          id = `${nodeIdFor(path)}-${String(suffix)}`
          suffix += 1
        }
        usedIds.set(id, path)
      }
      const display = await this.nodeDisplay(path, displayMeta)
      memoryNodes.push({ id, path, ...display })
    }

    const nodes = [...externalNodes, ...memoryNodes].sort((left, right) => (
      left.path < right.path ? -1 : left.path > right.path ? 1 : 0
    ))
    const nodeIds = new Set(nodes.map(node => node.id))
    const resolvable = manifest.edges.filter(edge => nodeIds.has(edge.from) && nodeIds.has(edge.to))
    const edges = sceneEdges === undefined
      ? resolvable
      : [
          ...resolvable.filter(edge => edge.type !== SCENE_MEMBER_EDGE_TYPE),
          ...sceneEdges(new Map(nodes.map(node => [node.path, node.id] as const))),
        ]
    const changed = forceCreate
      || JSON.stringify(nodes) !== JSON.stringify(manifest.nodes)
      || JSON.stringify(edges) !== JSON.stringify(manifest.edges)
    if (!changed) {
      return { graphPath: this.graphPath, nodeCount: nodes.length, changed: false }
    }

    const next: GraphManifest = {
      ...manifest,
      version: manifest.version + 1,
      updatedAt: this.clock().toISOString(),
      nodes,
      edges,
    }
    await this.writeManifest(next)
    return { graphPath: this.graphPath, nodeCount: nodes.length, changed: true }
  }

  private emptyManifest(): GraphManifest {
    const now = this.clock().toISOString()
    return {
      schemaVersion: 1,
      id: this.graphId,
      name: '个人记忆图谱',
      description: '个人记忆：记忆日志、偏好、踩坑、事实与 SOP',
      scope: this.scope,
      version: 1,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      tags: [],
      visibility: 'private',
      defaultView: { layout: 'hierarchy', direction: 'TB' },
      topics: [
        { id: 'memory-log', title: '记忆日志' },
        { id: 'preferences', title: '偏好' },
        { id: 'lessons', title: '踩坑' },
        { id: 'facts', title: '事实' },
        { id: 'sops', title: 'SOP' },
      ],
      nodes: [],
      edges: [],
    }
  }

  private async tryLoadManifest(): Promise<GraphManifest | undefined> {
    try {
      const loaded = await loadGraph(this.scopeRoot, this.graphId)
      return loaded.manifest
    } catch (error) {
      if (error instanceof GraphLoadError && error.code === 'manifest-missing') return undefined
      throw error
    }
  }

  /**
   * One node's display cache: meta title/summary win; else the document's front
   * matter title and a body-derived one-line summary; else a readable derived
   * title. A `mem-<uuid>` stem never becomes the title.
   */
  private async nodeDisplay(
    path: string,
    meta: Map<string, { title?: string; summary?: string }>,
  ): Promise<{ title?: string; summary?: string }> {
    const rootRel = path.slice(this.memoryRoot.length + 1)
    const fromMeta = meta.get(rootRel)
    const metaTitle = cleanDisplay(fromMeta?.title)
    const metaSummary = cleanDisplay(fromMeta?.summary)
    if (metaTitle !== undefined && metaSummary !== undefined) {
      return { title: metaTitle, summary: metaSummary }
    }
    const text = await readFileSafe(join(this.scopeRoot, ...path.split('/')))
    const { frontTitle, frontSummary, body } = splitMemoryDoc(text)
    const title = metaTitle ?? cleanDisplay(frontTitle) ?? deriveDisplayTitle(body, rootRel)
    const summary = metaSummary ?? firstMemorySentence(cleanDisplay(frontSummary) ?? bodyPreviewLine(body))
    return {
      title,
      ...(summary === '' ? {} : { summary }),
    }
  }

  private async writeManifest(manifest: GraphManifest): Promise<void> {
    await this.ensureStore()
    try {
      // 事务内写入→读回→校验：校验失败即整体回滚，引擎恢复前态，
      // 绝不留一个产品其余部分拒绝加载的 manifest。
      await transact(this.graphDir, async session => {
        await session.writeManifest({ manifest, raw: manifest as unknown as Record<string, unknown> })
        const reread = await session.readManifest()
        if (reread === undefined) {
          throw new MemoryGraphWriterError('invalid-graph', 'the store did not read back the written manifest')
        }
        const loaded = await resolveLoadedGraph(this.scopeRoot, this.graphId, reread.manifest, [])
        const errors = validateGraph(loaded)
        if (errors.length > 0) {
          throw new MemoryGraphWriterError(
            'invalid-graph',
            `generated personal-memory manifest failed validation: ${errors[0]?.message ?? 'unknown'}`,
          )
        }
      })
    } catch (error) {
      if (error instanceof MemoryGraphWriterError) throw error
      throw new MemoryGraphWriterError(
        'invalid-graph',
        `generated personal-memory manifest could not be written: ${messageOf(error)}`,
      )
    }
  }

  /**
   * 写前置：JSON-only 的旧图先做幂等迁移（保留备份）；两者皆无时由 transact 创建新 store。
   * 迁移被阻塞（源 manifest 非法）时抛 invalid-graph，不写任何字节。
   */
  private async ensureStore(): Promise<void> {
    if (await graphStoreExists(this.graphDir)) return
    const result = await migrateGraphJson(this.graphDir)
    if (result.outcome === 'blocked') {
      throw new MemoryGraphWriterError('invalid-graph', `the pre-migration graph.json could not be migrated: ${result.issue ?? 'unknown'}`)
    }
  }

  private async isFile(path: string): Promise<boolean> {
    try {
      return (await stat(path)).isFile()
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) return false
      throw error
    }
  }
}

/** Read a file tolerating absence; used to inspect a scene document's origin. */
async function readFileSafe(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return undefined
  }
}

/** Convenience one-shot reconciliation for wiring. */
export async function syncPersonalMemoryGraph(options: MemoryGraphWriterOptions): Promise<PersonalMemoryGraphResult> {
  return new MemoryGraphWriter(options).syncAll()
}
