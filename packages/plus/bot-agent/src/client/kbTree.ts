/**
 * The knowledge-base reads the scope selector performs over the knowledge-base
 * plugin's own same-origin API (`/knowledge-base/api`): the edition flag, the
 * caller id, and one directory level per call. The wire types here are the
 * minimal fields this selector consumes; the knowledge-base package owns the
 * full contract.
 *
 * The display caliber follows the knowledge tree: a personal deployment shows
 * only the owner's children flush at the top, a team deployment keeps the
 * global/department/personal buckets. Paths stay view-relative — the same
 * spelling the bot's knowledge scope stores and the tool guard compares.
 *
 * @module @sparkelf/dsh-bot-agent/client/kbTree
 */

/** The knowledge-base API prefix this selector reads. */
const KB_API_PREFIX = '/knowledge-base/api'

/** One directory row as the knowledge-base list route answers it. */
export interface KbEntryWire {
  name: string
  relPath: string
  isDir: boolean
}

/** One loaded tree node; children are loaded for directories, empty for files. */
export interface KbTreeNode {
  path: string
  name: string
  isDir: boolean
  children: KbTreeNode[]
}

/** The loaded tree after the edition caliber. */
export interface KbTree {
  /** Top-level rows: the owner's children (personal) or the buckets (team). */
  roots: KbTreeNode[]
  /** Personal edition: the owner prefix (`personal/<callerId>`) display paths drop. */
  ownerRoot: string | undefined
}

/**
 * Internal names the knowledge tree hides at any depth. Dot-prefixed stores
 * (`.memory`, `.graphs`, `.kb-*`, …) never arrive: the knowledge-base host list
 * already hides dot entries. These are the remaining non-dot exclusions of the
 * knowledge tree's display caliber (the graph folder and the graph trash).
 */
const INTERNAL_NAMES: ReadonlySet<string> = new Set(['知识图谱', '_trash'])

/** Resolve one knowledge-base method against the document base. */
function kbUrl(method: string): string {
  const base = typeof document === 'undefined' ? 'http://localhost/' : document.baseURI
  const prefix = KB_API_PREFIX.slice(1)
  return new URL(`${prefix}/${method}`, base.endsWith('/') ? base : `${base}/`).href
}

/** Read-only client for the three knowledge-base routes the selector consumes. */
export class KbReadClient {
  /** Whether a DataOps backend is wired; false is the personal edition. */
  async config(): Promise<{ backendConfigured: boolean }> {
    return this.request('config', {})
  }

  /** The caller the knowledge-base host resolved, when it answered one. */
  async status(): Promise<{ caller?: { userId: string } }> {
    return this.request('status', {})
  }

  /**
   * One directory level, permission-filtered by the knowledge-base host.
   * @param path - view-relative directory path; '' is the mount root.
   * @returns the level's rows.
   */
  async list(path: string): Promise<KbEntryWire[]> {
    const reply = await this.request<{ entries: KbEntryWire[]; permissionsResolved: boolean }>('list', { path })
    if (!reply.permissionsResolved) throw new Error('knowledge permissions are unresolved')
    return reply.entries
  }

  private async request<T>(method: string, body: unknown): Promise<T> {
    const response = await fetch(kbUrl(method), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`knowledge-base ${method}: HTTP ${String(response.status)}`)
    return await response.json() as T
  }
}

/**
 * Load the whole visible tree once, so search covers every level.
 * @param client - the knowledge-base reads.
 * @returns the caliber-adjusted tree.
 */
export async function loadKbTree(client: KbReadClient): Promise<KbTree> {
  const config = await client.config()
  let root = ''
  let ownerRoot: string | undefined
  if (!config.backendConfigured) {
    const status = await client.status()
    const userId = status.caller?.userId
    if (userId === undefined) throw new Error('knowledge caller is unresolved')
    ownerRoot = `personal/${userId}`
    root = ownerRoot
  }
  return { roots: await loadLevel(client, root), ownerRoot }
}

/** Load one level and recurse into its directories, skipping internal names. */
async function loadLevel(client: KbReadClient, path: string): Promise<KbTreeNode[]> {
  const entries = await client.list(path)
  const nodes: KbTreeNode[] = []
  for (const entry of entries) {
    if (INTERNAL_NAMES.has(entry.name)) continue
    const children = entry.isDir ? await loadLevel(client, entry.relPath) : []
    nodes.push({ path: entry.relPath, name: entry.name, isDir: entry.isDir, children })
  }
  return nodes
}

/** Depth-first flatten of a loaded tree, parents before children. */
export function flattenTree(roots: readonly KbTreeNode[]): KbTreeNode[] {
  const flat: KbTreeNode[] = []
  const walk = (nodes: readonly KbTreeNode[]): void => {
    for (const node of nodes) {
      flat.push(node)
      walk(node.children)
    }
  }
  walk(roots)
  return flat
}

/**
 * The path a chip prints: the owner prefix dropped in the personal edition,
 * the stored view-relative path otherwise.
 * @param path - the stored selection path.
 * @param ownerRoot - the personal owner prefix, or undefined for team.
 * @returns the display spelling.
 */
export function displayPath(path: string, ownerRoot: string | undefined): string {
  if (ownerRoot !== undefined && path.startsWith(`${ownerRoot}/`)) return path.slice(ownerRoot.length + 1)
  return path
}
