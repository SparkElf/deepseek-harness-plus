/**
 * Scene-first grouping for the graph tab's rail tree.
 *
 * The personal-memory graph records scene membership as `has_member` edges from
 * a scene topic node to each member fragment. Rendering every node as a flat row
 * hides that structure, so the rail nests members under their scene and groups
 * the remaining fragments by their type directory (fact/lesson/preference/SOP/
 * 记忆日志). The canvas page owns the same grouping for its container blocks;
 * this module is the rail's platform-free copy of the rule.
 *
 * @module @sparkelf/dsh-knowledge-base/client/graph/graphGrouping
 */

import type { KnowledgeGraphLink, KnowledgeGraphNode, KnowledgeGraphTopic } from '../../graphTypes.ts'

/** The relation label that expresses scene membership (nesting, not a line). */
export const SCENE_MEMBER_LINK = 'has_member'

/** One rendered group: a scene container or a type-directory container. */
export interface TopicGroup {
  /** Stable expansion key: `scene:<id>` or `type:<folder>`. */
  key: string
  kind: 'scene' | 'type'
  /** The scene topic itself, when this group is a scene. */
  scene?: KnowledgeGraphTopic
  /** Row label: the scene title or the type directory's display name. */
  label: string
  /** Member fragments, in payload order. */
  members: KnowledgeGraphTopic[]
}

/** Type-directory display names; an unknown folder keeps its own name. */
const TYPE_LABELS: Record<string, string> = {
  preference: '偏好',
  lesson: '教训',
  pitfall: '教训',
  fact: '事实',
  SOP: 'SOP',
  记忆日志: '记忆日志',
}

/** Type-directory order: the reader's most deliberate memory first. */
const TYPE_ORDER = ['preference', 'lesson', 'pitfall', 'fact', 'SOP', '记忆日志']

/** A scene topic: a `scenes/` document or a node tagged `scene`. */
export function isSceneTopic(topic: KnowledgeGraphTopic): boolean {
  return topic.path.split('/').includes('scenes') || topic.tags.includes('scene')
}

/**
 * An archived scene: the guardian retired it (zero resolvable members), so it
 * is no longer a live container. The graph UI has no "include archived" toggle;
 * archived scenes are hidden from the rail tree and the canvas alike.
 */
export function isArchivedScene(topic: KnowledgeGraphTopic): boolean {
  return isSceneTopic(topic) && topic.status === 'archived'
}

/**
 * Drop archived scene topics (and any link touching them) from one graph's
 * payload before the tree groups it or the canvas receives it.
 *
 * Members an archived scene still claims fall back to their type directory:
 * they are live fragments and must not disappear with the retired container.
 * Counts follow the surviving rows so the rail's trailing metrics stay honest.
 * A graph without archived scenes is returned unchanged.
 */
export function withoutArchivedScenes(graph: KnowledgeGraphNode): KnowledgeGraphNode {
  const archived = new Set(graph.topics.filter(isArchivedScene).map(topic => topic.id))
  if (archived.size === 0) return graph
  const topics = graph.topics.filter(topic => !archived.has(topic.id))
  const links = graph.links.filter(link => !archived.has(link.a) && !archived.has(link.b))
  const droppedDocuments = graph.topics
    .filter(topic => archived.has(topic.id))
    .reduce((total, topic) => total + topic.documents.length, 0)
  return {
    ...graph,
    topics,
    links,
    counts: {
      ...graph.counts,
      topics: topics.length,
      links: links.length,
      documents: graph.counts.documents - droppedDocuments,
    },
  }
}

/** The folder a fragment groups by when no scene claims it. */
function typeFolderOf(topic: KnowledgeGraphTopic): string {
  // `pitfall` is the legacy name of `lesson`; they are one type group.
  if (topic.folder === '' ) return '其他'
  return topic.folder === 'pitfall' ? 'lesson' : topic.folder
}

/**
 * Group one graph's topics scene-first: scenes (largest first) with their
 * `has_member` members nested, then the unclaimed fragments by type directory.
 * A fragment claimed by two scenes belongs to the first (largest) scene only,
 * so it never renders twice. Every unclaimed fragment lands in a type group
 * (an unknown folder keeps its own name), so no node is dropped.
 */
export function groupGraphTopics(
  topics: ReadonlyArray<KnowledgeGraphTopic>,
  links: ReadonlyArray<KnowledgeGraphLink>,
): TopicGroup[] {
  const byId = new Map(topics.map(topic => [topic.id, topic] as const))
  const scenes = topics.filter(isSceneTopic)
  const memberOf = new Map<string, string>()
  for (const link of links) {
    if (link.label !== SCENE_MEMBER_LINK) continue
    const a = byId.get(link.a)
    const b = byId.get(link.b)
    if (a === undefined || b === undefined) continue
    const scene = isSceneTopic(a) ? a : isSceneTopic(b) ? b : undefined
    const member = scene === a ? b : a
    if (scene === undefined || isSceneTopic(member) || memberOf.has(member.id)) continue
    memberOf.set(member.id, scene.id)
  }
  const membersOf = (sceneId: string): KnowledgeGraphTopic[] =>
    topics.filter(topic => memberOf.get(topic.id) === sceneId)
  const orderedScenes = [...scenes].sort((left, right) => {
    const diff = membersOf(right.id).length - membersOf(left.id).length
    return diff !== 0 ? diff : left.title < right.title ? -1 : left.title > right.title ? 1 : 0
  })
  const groups: TopicGroup[] = orderedScenes.map(scene => ({
    key: 'scene:' + scene.id,
    kind: 'scene',
    scene,
    label: scene.title,
    members: membersOf(scene.id),
  }))
  const claimed = new Set<string>([...scenes.map(scene => scene.id), ...memberOf.keys()])
  const rest = topics.filter(topic => !claimed.has(topic.id))
  const folders = [...new Set(rest.map(typeFolderOf))]
  folders.sort((left, right) => {
    const li = TYPE_ORDER.indexOf(left)
    const ri = TYPE_ORDER.indexOf(right)
    if (li !== ri) return (li < 0 ? TYPE_ORDER.length : li) - (ri < 0 ? TYPE_ORDER.length : ri)
    return left < right ? -1 : left > right ? 1 : 0
  })
  for (const folder of folders) {
    const members = rest.filter(topic => typeFolderOf(topic) === folder)
    groups.push({
      key: 'type:' + folder,
      kind: 'type',
      label: TYPE_LABELS[folder] ?? folder,
      members,
    })
  }
  return groups
}

/** Whether a graph carries scene membership at all (the grouping trigger). */
export function hasSceneStructure(links: ReadonlyArray<KnowledgeGraphLink>): boolean {
  return links.some(link => link.label === SCENE_MEMBER_LINK)
}
