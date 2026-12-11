/**
 * Scene clustering for dream internalization (derived view, no new engine).
 *
 * Storage stays per-type drawers; the graph organizes memory BY SCENE. A scene
 * names one SEMANTIC topic (a project, domain or task event), never a memory-type
 * group: type words (踩坑记录/事实记录/偏好/教训/SOP/记忆日志…) are filter facets —
 * they neither link entries into a cluster nor name a scene. Entries are clustered
 * by `sourceSession` (one session ≈ one task) plus shared semantic `entities` /
 * `tags`, gated by a time window so a long-lived session (the guardian itself)
 * does not bridge weeks of unrelated work into one cluster. Oversized clusters
 * are split by sub-topic, then time
 * bucket, then session, then balanced chunks, bounded by {@link SCENE_MAX_MEMBERS}.
 * Entries left unassigned by the strict pass get one relaxed residual pass
 * (≥1 shared tag/entity within the window) so coherent leftovers still form
 * draft scenes instead of silently accumulating.
 *
 * MEMBERSHIP IS CONTENT-SEMANTIC. `sourceSession` / shared tags / entities are
 * CANDIDATE RECALL only: when both entries carry content `text`, a lexical
 * content-similarity floor ({@link SCENE_CONTENT_LINK_MIN}) must also pass, so a
 * shared session or generic tags never bridge unrelated topics (measured on the
 * real library: cross-topic weak links sit at Dice 0.00–0.07, coherent topic
 * cores at ≥ 0.08). The floor is a cheap deterministic guard, NOT the semantic
 * authority — lexical similarity cannot separate near-topic confusions (e.g. two
 * UI-layout entries of different projects score like same-topic pairs), and
 * same-topic pairs below the floor are left to curation rather than bridged.
 * The guardian LLM owns final membership:
 * it audits every member against the scene topic and curates via
 * `memory_scenes(update, memberPaths)` / `create`; curated membership is
 * authoritative and `syncScenes` never overwrites it (derived clusters that
 * overlap a curated scene are deferred to the guardian as candidates).
 * Textless inputs keep the legacy structural rule (compat fallback).
 *
 * Clusters are materialized as kg topic nodes (`scenes/<id>.md`, body = scene
 * cues) with `has_member` edges to the member document nodes. The clustering
 * here is a pure deterministic function; the guardian LLM refines titles/cues
 * afterwards (bilingual alias trigger words are required by the write template),
 * may hand-edit a scene, and may create curated scenes through
 * `memory_scenes(create)` — a refined scene survives re-sync and adopts a
 * successor cluster when membership drifts (see MemoryGraphWriter.syncScenes).
 * Cross-scene relations ride the overview graph links (`kg_add` kind=edge
 * graph=总图), not this module.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-scenes
 */
import { createHash } from 'node:crypto'
import type { MemorySceneSpec } from './memoryGraphWriter.ts'

/** One entry as the clustering needs to see it (structural, store-agnostic). */
export interface SceneMemberInput {
  id: string
  type: string
  /** Document path relative to the memory root; members dedupe by this. */
  path: string
  title: string
  /** Content digest (title + body excerpt, clipped to {@link SCENE_CONTENT_CLIP}); the membership signal. */
  text?: string
  sourceSession?: string
  entities?: string[]
  tags?: string[]
  /** When the entry was written (ISO); fallback time source. */
  createdAt?: string
  /** When the remembered thing happened (ISO); preferred over createdAt. */
  sourceTime?: string
}

/** One derived cluster before it becomes a scene spec. */
export interface SceneCluster {
  id: string
  /** Distinct member documents, sorted by path. */
  members: SceneMemberInput[]
  entities: string[]
  tags: string[]
  sourceSessions: string[]
  /** ISO date span of the members' known times, when any are known. */
  timeRange?: { from: string; to: string }
}

/** Two entries may only link when their times are at most this far apart. */
export const SCENE_LINK_WINDOW_MS = 7 * 24 * 60 * 60 * 1000
/** Hard cap on distinct member documents per derived scene; oversized clusters split. */
export const SCENE_MAX_MEMBERS = 12
/** A single document needs no scene view; clusters below this are dropped. */
export const SCENE_MIN_MEMBERS = 2
/** Content digest clip length callers feed into {@link SceneMemberInput.text}. */
export const SCENE_CONTENT_CLIP = 1600
/**
 * Minimum Dice similarity of content tokens for two entries to link. Tuned on
 * the real library: cross-topic pairs sharing a session or generic tags measure
 * Dice 0.00–0.07 and are blocked; coherent topic cores measure ≥ 0.08 and link.
 * Weaker same-topic pairs stay unassigned for the guardian's semantic curation
 * instead of being bridged into a mixed draft. Near-topic confusions above the
 * floor are the guardian LLM's semantic audit, not this gate.
 */
export const SCENE_CONTENT_LINK_MIN = 0.08

const normalizeToken = (value: string): string => value.trim().toLowerCase()

/**
 * Memory-type words are filter facets, never scene topics. Covers the five type
 * names (zh+en, legacy pitfall), the type-drawer labels, the neutral display
 * fallbacks (踩坑记录/事实记录/…/空闲触发) and the routine trigger kinds.
 */
const TYPE_FACET_TOKENS = new Set([
  'preference', 'lesson', 'pitfall', 'episodic', 'fact', 'sop',
  '偏好', '偏好记录', '教训', '踩坑', '踩坑记录', '情景', '情景记录', '事实', '事实记录',
  '记忆日志', '记忆片段', '记忆整理', '方法评估', '方法晋升', '空闲触发', '压缩触发',
  'idle', 'compaction', 'dream',
])

/** True when the token is a memory-type facet rather than a topic word. */
export const isTypeFacetToken = (value: string): boolean => TYPE_FACET_TOKENS.has(normalizeToken(value))

/** Normalized non-empty topic tokens; type facets are dropped. */
const semanticTokensOf = (list: readonly string[] | undefined): string[] =>
  (list ?? []).map(normalizeToken).filter(token => token !== '' && !TYPE_FACET_TOKENS.has(token))

/**
 * True when a scene title is only a memory-type label, optionally wrapped in the
 * derived `场景：… 等 N 片段` form. Such titles are refused on create/update:
 * a scene names one semantic topic; a type is a filter facet, not a container.
 */
export function isTypeOnlySceneTitle(title: string): boolean {
  const core = title.trim()
    .replace(/^场景[:：]\s*/u, '')
    .replace(/\s*等\s*\d+\s*片段$/u, '')
    .replace(/\s*[（(]\s*\d+\s*片段\s*[)）]$/u, '')
    .trim()
  return core === '' || TYPE_FACET_TOKENS.has(normalizeToken(core))
}

const sharedCount = (left: readonly string[] | undefined, right: readonly string[] | undefined): number => {
  if (left === undefined || right === undefined) return 0
  const set = new Set(semanticTokensOf(left))
  let count = 0
  for (const token of new Set(semanticTokensOf(right))) {
    if (set.has(token)) count += 1
  }
  return count
}

/** Ubiquitous library vocabulary that carries no topic signal (zh bigrams + en words). */
const CONTENT_GENERIC_TOKENS = new Set([
  '用户', '助手', '会话', '记忆', '工具', '任务', '问题', '修复', '方案', '代码',
  '文件', '目录', '路径', '内容', '结果', '证据', '来源', '时间', '时候', '情况',
  '方式', '方法', '步骤', '流程', '规则', '影响', '背景', '结论', '原话', '逐字',
  '拍板', '纠正', '审计', '守护', '子代', '代理', '主代',
  'lead', 'agent', 'session', 'memory', 'kb', 'dsh', 'plus', 'dataops', 'wanxiang',
])
/** Function characters: a CJK bigram of two function characters is noise. */
const CONTENT_STOP_CHARS = new Set('的了是在和与及或等中为以对由被把不也都就还又再很更最只才却并且而但之其此该各每某有些么什谁怎哪那这你我他她它们于到向从往给让使令要能会可将想需'.split(''))
const CONTENT_LATIN_STOP = new Set([
  'the', 'and', 'for', 'with', 'is', 'are', 'was', 'were', 'be', 'been', 'it', 'this', 'that',
  'as', 'at', 'by', 'on', 'from', 'not', 'no', 'so', 'if', 'then', 'than', 'when', 'while',
  'into', 'out', 'up', 'down', 'over', 'under', 'again', 'once', 'here', 'there', 'all', 'any',
  'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'only', 'own', 'same', 'too',
  'very', 'can', 'will', 'just', 'should', 'now', 'also', 'may', 'might', 'must', 'shall',
  'could', 'would', 'do', 'does', 'did', 'done', 'have', 'has', 'had', 'having', 'you', 'your',
  'we', 'our', 'they', 'their', 'he', 'she', 'his', 'her', 'its', 'me', 'my', 'mine', 'us', 'them',
])

/**
 * Content tokens of a digest: lowercase Latin words (≥2 chars) plus CJK character
 * bigrams (single-char runs kept), minus type facets, function noise and the
 * ubiquitous library vocabulary. Deterministic and store-agnostic.
 */
export function contentTokensOf(text: string): Set<string> {
  const lower = text.toLowerCase()
  const tokens = new Set<string>()
  for (const match of lower.matchAll(/[a-z][a-z0-9._-]+/gu)) {
    const word = match[0]
    if (word.length >= 2 && !CONTENT_LATIN_STOP.has(word) && !TYPE_FACET_TOKENS.has(word) && !CONTENT_GENERIC_TOKENS.has(word)) tokens.add(word)
  }
  for (const match of lower.matchAll(/[\u4e00-\u9fff]+/gu)) {
    const run = match[0]
    if (run.length === 1) {
      if (!CONTENT_STOP_CHARS.has(run)) tokens.add(run)
      continue
    }
    for (let i = 0; i < run.length - 1; i += 1) {
      const bigram = run.slice(i, i + 2)
      if (TYPE_FACET_TOKENS.has(bigram) || CONTENT_GENERIC_TOKENS.has(bigram)) continue
      if (CONTENT_STOP_CHARS.has(bigram[0]!) && CONTENT_STOP_CHARS.has(bigram[1]!)) continue
      tokens.add(bigram)
    }
  }
  return tokens
}

/** Dice coefficient of two content token sets; 0 when either side is empty. */
export function contentSimilarity(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  if (left.size === 0 || right.size === 0) return 0
  let shared = 0
  for (const token of left) if (right.has(token)) shared += 1
  return (2 * shared) / (left.size + right.size)
}

/** The entry's event time: sourceTime wins, createdAt is the fallback. */
const timeOf = (entry: SceneMemberInput): number | undefined => {
  const raw = entry.sourceTime ?? entry.createdAt
  if (raw === undefined || raw.trim() === '') return undefined
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : undefined
}

const tokensOf = (entry: SceneMemberInput): Set<string> =>
  new Set([...semanticTokensOf(entry.tags), ...semanticTokensOf(entry.entities)])

/** Cross-session link thresholds: the strict pass needs stronger evidence than the residual pass. */
interface LinkRule {
  minSharedEntities: number
  minSharedTags: number
}

const STRICT_LINK: LinkRule = { minSharedEntities: 1, minSharedTags: 2 }
const RESIDUAL_LINK: LinkRule = { minSharedEntities: 1, minSharedTags: 1 }

/**
 * Deterministic link predicate. Same-session entries link within the time
 * window (a long-lived session spans many tasks); cross-session entries need
 * shared entities/tags AND the window. When either time is unknown the window
 * cannot be evaluated and the structural rule alone decides (legacy behavior
 * for undated inputs).
 */
const canLink = (
  left: SceneMemberInput,
  right: SceneMemberInput,
  rule: LinkRule,
  contentTokens: ReadonlyMap<SceneMemberInput, ReadonlySet<string>>,
): boolean => {
  const leftTime = timeOf(left)
  const rightTime = timeOf(right)
  const withinWindow = leftTime === undefined || rightTime === undefined
    || Math.abs(leftTime - rightTime) <= SCENE_LINK_WINDOW_MS
  const sameSession = left.sourceSession !== undefined && left.sourceSession.trim() !== ''
    && left.sourceSession === right.sourceSession
  const structural = sameSession
    ? withinWindow
    : withinWindow && (sharedCount(left.entities, right.entities) >= rule.minSharedEntities
      || sharedCount(left.tags, right.tags) >= rule.minSharedTags)
  if (!structural) return false
  // Content floor: metadata/session only recall candidates; unrelated content never links.
  const leftTokens = contentTokens.get(left)
  const rightTokens = contentTokens.get(right)
  if (leftTokens !== undefined && rightTokens !== undefined && leftTokens.size > 0 && rightTokens.size > 0) {
    return contentSimilarity(leftTokens, rightTokens) >= SCENE_CONTENT_LINK_MIN
  }
  return true // textless legacy inputs keep the structural rule
}

/** Distinct documents of a group, sorted by path (first entry per path represents it). */
const distinctDocs = (members: readonly SceneMemberInput[]): SceneMemberInput[] => {
  const byPath = new Map<string, SceneMemberInput>()
  for (const member of members) if (!byPath.has(member.path)) byPath.set(member.path, member)
  return [...byPath.values()].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
}

/**
 * Split an oversized group into ≤cap pieces, deterministically:
 * 1. sub-topic — the most frequent tag/entity token covering a strict subset
 *    (≥2 docs, not all) peels off as its own piece;
 * 2. time buckets — 7-day buckets anchored at the earliest member time;
 * 3. sourceSession groups;
 * 4. balanced chunks over path-sorted documents (last resort).
 * Every branch recurses on strictly smaller document sets, so this terminates.
 */
function splitOversized(members: readonly SceneMemberInput[]): SceneMemberInput[][] {
  const docs = distinctDocs(members)
  if (docs.length <= SCENE_MAX_MEMBERS) return [[...members]]

  // 1) Dominant sub-topic token.
  const frequency = new Map<string, number>()
  for (const doc of docs) {
    for (const token of tokensOf(doc)) frequency.set(token, (frequency.get(token) ?? 0) + 1)
  }
  const ranked = [...frequency.entries()].sort((left, right) =>
    right[1] - left[1] || (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
  const pivot = ranked.find(([, count]) => count >= 2 && count < docs.length)?.[0]
  if (pivot !== undefined) {
    const withToken = members.filter(member => tokensOf(member).has(pivot))
    const withoutToken = members.filter(member => !tokensOf(member).has(pivot))
    if (withToken.length > 0 && withoutToken.length > 0) {
      return [...splitOversized(withToken), ...splitOversized(withoutToken)]
    }
  }

  // 2) Time buckets (only when every document is dated, so buckets are total).
  const docTimes = docs.map(timeOf)
  if (docTimes.every((time): time is number => time !== undefined)) {
    const times = docTimes as number[]
    const anchor = Math.min(...times)
    const buckets = new Map<number, SceneMemberInput[]>()
    for (const member of members) {
      const time = timeOf(member)
      const key = time === undefined ? 0 : Math.floor((time - anchor) / SCENE_LINK_WINDOW_MS)
      const bucket = buckets.get(key)
      if (bucket === undefined) buckets.set(key, [member])
      else bucket.push(member)
    }
    if (buckets.size >= 2) {
      return [...buckets.keys()].sort((left, right) => left - right)
        .flatMap(key => splitOversized(buckets.get(key)!))
    }
  }

  // 3) Source-session groups.
  const bySession = new Map<string, SceneMemberInput[]>()
  for (const member of members) {
    const key = member.sourceSession?.trim() ?? ''
    const bucket = bySession.get(key)
    if (bucket === undefined) bySession.set(key, [member])
    else bucket.push(member)
  }
  if (bySession.size >= 2) {
    return [...bySession.keys()].sort()
      .flatMap(key => splitOversized(bySession.get(key)!))
  }

  // 4) Balanced chunks over path-sorted documents.
  const chunkCount = Math.ceil(docs.length / SCENE_MAX_MEMBERS)
  const chunkSize = Math.ceil(docs.length / chunkCount)
  const chunkOfPath = new Map<string, number>()
  for (const [index, doc] of docs.entries()) chunkOfPath.set(doc.path, Math.floor(index / chunkSize))
  const chunks: SceneMemberInput[][] = Array.from({ length: chunkCount }, () => [])
  for (const member of members) chunks[chunkOfPath.get(member.path) ?? 0]!.push(member)
  return chunks.filter(chunk => chunk.length > 0)
}

/** One union-find clustering pass under a link rule, with cap enforcement. */
function clusterPass(entries: readonly SceneMemberInput[], rule: LinkRule): SceneCluster[] {
  const sorted = [...entries].sort((left, right) => (
    left.path < right.path ? -1 : left.path > right.path ? 1 : left.id < right.id ? -1 : left.id > right.id ? 1 : 0
  ))
  const contentTokens = new Map<SceneMemberInput, ReadonlySet<string>>(
    sorted.map(entry => [entry, contentTokensOf(entry.text ?? '')] as const),
  )
  const parent = sorted.map((_entry, index) => index)
  const find = (index: number): number => {
    let root = index
    while (parent[root] !== root) root = parent[root]!
    let current = index
    while (parent[current] !== current) {
      const next = parent[current]!
      parent[current] = root
      current = next
    }
    return root
  }
  const union = (left: number, right: number): void => {
    const a = find(left)
    const b = find(right)
    if (a === b) return
    // Smaller index wins so the representative is deterministic.
    if (a < b) parent[b] = a
    else parent[a] = b
  }
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      if (canLink(sorted[i]!, sorted[j]!, rule, contentTokens)) union(i, j)
    }
  }
  const groups = new Map<number, SceneMemberInput[]>()
  for (const [index, entry] of sorted.entries()) {
    const root = find(index)
    const bucket = groups.get(root)
    if (bucket === undefined) groups.set(root, [entry])
    else bucket.push(entry)
  }
  const clusters: SceneCluster[] = []
  for (const group of groups.values()) {
    for (const piece of splitOversized(group)) {
      const members = distinctDocs(piece)
      if (members.length < SCENE_MIN_MEMBERS) continue
      const entities = [...new Set(piece.flatMap(member => semanticTokensOf(member.entities)))].sort()
      const tags = [...new Set(piece.flatMap(member => semanticTokensOf(member.tags)))].sort()
      const sourceSessions = [...new Set(piece.map(member => member.sourceSession?.trim() ?? '').filter(value => value !== ''))].sort()
      const times = piece.map(timeOf).filter((time): time is number => time !== undefined)
      const hash = createHash('sha1').update(members.map(member => member.path).join('\u0000')).digest('hex').slice(0, 10)
      clusters.push({
        id: `scene-${hash}`,
        members,
        entities,
        tags,
        sourceSessions,
        ...(times.length === 0 ? {} : {
          timeRange: {
            from: new Date(Math.min(...times)).toISOString().slice(0, 10),
            to: new Date(Math.max(...times)).toISOString().slice(0, 10),
          },
        }),
      })
    }
  }
  return clusters
}

/**
 * Cluster entries into scenes.
 *
 * Strict pass: two entries join one cluster when they share a non-empty
 * `sourceSession`, at least one `entity`, or at least two `tags` — and their
 * times are within {@link SCENE_LINK_WINDOW_MS} (unknown times fall back to the
 * structural rule). Oversized clusters split by sub-topic/time/session/chunks
 * down to {@link SCENE_MAX_MEMBERS} documents. Only clusters spanning
 * ≥{@link SCENE_MIN_MEMBERS} distinct documents become scenes. A relaxed
 * residual pass (≥1 shared tag/entity, same window) then clusters the entries
 * the strict pass left unassigned, so coherent leftovers form draft scenes
 * instead of accumulating outside the scene layer.
 *
 * The scene id is a content hash of the sorted member paths, so an unchanged
 * membership keeps its id (and its hand-refined cues) across runs.
 */
export function clusterMemoryScenes(entries: readonly SceneMemberInput[]): SceneCluster[] {
  const primary = clusterPass(entries, STRICT_LINK)
  const assigned = new Set(primary.flatMap(cluster => cluster.members.map(member => member.path)))
  const residual = entries.filter(entry => !assigned.has(entry.path))
  const secondary = residual.length >= SCENE_MIN_MEMBERS ? clusterPass(residual, RESIDUAL_LINK) : []
  const byId = new Map<string, SceneCluster>()
  for (const cluster of [...primary, ...secondary]) if (!byId.has(cluster.id)) byId.set(cluster.id, cluster)
  return [...byId.values()].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))
}

/**
 * Default scene spec from one cluster. The title/cues are a derived DRAFT: the
 * guardian refines them through `memory_scenes(update)` into a semantic topic
 * title with bilingual alias trigger words (the write template requires zh+en
 * synonyms in cues). A type label never names the draft.
 */
export function sceneSpecFromCluster(cluster: SceneCluster): MemorySceneSpec {
  const title = `场景：${sceneTopicCore(cluster)} 等 ${String(cluster.members.length)} 片段`
  const cueParts: string[] = []
  if (cluster.timeRange !== undefined) cueParts.push(`时间跨度（time span）: ${cluster.timeRange.from} ~ ${cluster.timeRange.to}`)
  if (cluster.sourceSessions.length > 0) cueParts.push(`来源会话任务（source session）: ${cluster.sourceSessions.join(', ')}`)
  if (cluster.entities.length > 0) cueParts.push(`共享实体（entities）: ${cluster.entities.join(', ')}`)
  if (cluster.tags.length > 0) cueParts.push(`共享标签（tags）: ${cluster.tags.join(', ')}`)
  cueParts.push(`成员（members）: ${cluster.members.map(member => member.title).join('；')}`)
  cueParts.push('提示：本 cues 为派生草稿，守护须把标题精修为语义主题（项目/领域/任务事件，禁类型名）并补中英别名/同义触发词（aliases/synonyms）后更新。')
  return {
    id: cluster.id,
    title,
    cues: cueParts.join('\n'),
    memberPaths: cluster.members.map(member => member.path),
  }
}

/**
 * Draft topic core, best semantic signal first: the first member title that is
 * neither a type label nor an internal id; else the two most frequent semantic
 * tokens; else a neutral placeholder the guardian must rename.
 */
function sceneTopicCore(cluster: SceneCluster): string {
  const named = cluster.members
    .map(member => member.title.trim())
    .find(title => title !== '' && !isTypeOnlySceneTitle(title) && !/^(?:mem|scene)-/iu.test(title))
  if (named !== undefined) return named
  const frequency = new Map<string, number>()
  for (const member of cluster.members) {
    for (const token of new Set([...semanticTokensOf(member.entities), ...semanticTokensOf(member.tags)])) {
      frequency.set(token, (frequency.get(token) ?? 0) + 1)
    }
  }
  const ranked = [...frequency.entries()].sort((left, right) =>
    right[1] - left[1] || (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
  if (ranked.length > 0) return ranked.slice(0, 2).map(([token]) => token).join(' ')
  return '待命名主题'
}
