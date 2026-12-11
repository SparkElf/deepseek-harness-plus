/**
 * Pure path, listing and ancestor helpers shared by the plugin Host and the
 * external read-only entry (`./read-index`).
 *
 * These functions answer filesystem and path-shape questions only; they hold no
 * Host context and make no permission decision. A team deployment's permission
 * answer stays with DataOps' resource-permission service, asked through the
 * caller's own seam (`canReadPath` in the Host, the native service in DataOps).
 * Keeping them here lets the read-index entry bundle them without pulling the
 * cordis plugin entry and its browser dependencies into a backend consumer.
 *
 * @module @sparkelf/dsh-knowledge-base/readChain
 */

import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { KB_RESOURCE_TYPE } from './protocol.ts'
import { resolveScopeAlias } from './scopeAliases.ts'
import { isContainedRelPath } from './views.ts'

/**
 * Why a path was refused in a personal deployment.
 *
 * Named rather than silently refused: the reader asked for a file and the answer must say
 * whether the path left the knowledge root or was simply not there.
 */
export interface LocalPathRefusal {
  /** Machine-readable reason. */
  readonly code: 'escapes-knowledge-root' | 'absolute-path' | 'empty-path' | 'nul-byte'
  /** One sentence naming what was wrong with the path. */
  readonly reason: string
}

/**
 * Whether a personal deployment may read or write one path.
 *
 * A personal deployment has no OTHER users to protect a path from, so there is no grant to
 * consult -- but that is not the same as having no boundary. The boundary is the knowledge
 * root itself: a relative path that stays inside `actualRoot` is allowed, and anything that
 * climbs out is refused with a reason.
 *
 * The check is spelled out instead of relying on `join(root, relPath)` to clamp, because a
 * silent clamp would let `../../etc/passwd` resolve to something inside the tree and report
 * success for a request that should have been refused.
 *
 * @param relPath - the path as the caller sent it, relative to the knowledge root.
 * @returns undefined when the path is allowed, else why it is not.
 */
export function checkLocalPath(relPath: string): LocalPathRefusal | undefined {
  if (relPath.trim() === '') {
    return { code: 'empty-path', reason: 'the path is empty' }
  }
  if (relPath.includes('\0')) {
    return { code: 'nul-byte', reason: 'the path contains a NUL byte' }
  }
  if (relPath.startsWith('/') || /^[A-Za-z]:[\\/]/u.test(relPath)) {
    return { code: 'absolute-path', reason: 'the path must be relative to the knowledge root' }
  }
  // `isContainedRelPath` is the same predicate the team path uses before it asks DataOps, so
  // a personal deployment refuses exactly the shapes a team deployment would never send.
  if (!isContainedRelPath(relPath)) {
    return {
      code: 'escapes-knowledge-root',
      reason: 'the path leaves the knowledge root; "..", "." and empty segments are not allowed',
    }
  }
  return undefined
}

/**
 * Normalize a PERSONAL write path to the caller's own subtree.
 *
 * The page's upload destination is the virtual bucket `personal`, so a file dropped
 * there arrives as `personal/<file>`. That spelling has no owner segment; writing it
 * literally would put the document beside the owners and force the permission layer
 * to grant the whole `personal` bucket, which resolves as shared across users.
 * Rewriting it to `personal/<callerId>/<file>` keeps the owner in the path, makes the
 * existing `personal/<userId>` grants sufficient, and keeps every user's personal
 * bucket disjoint. An explicit `personal/<uuid>/…` is left untouched so a cross-user
 * write still reaches the permission layer and is refused rather than silently
 * redirected.
 *
 * @param relPath - the path as the caller sent it.
 * @param callerId - the authenticated caller's user id.
 * @returns the caller-scoped personal path, or the input when it is not personal.
 */
export function normalizePersonalWritePath(relPath: string, callerId: string): string {
  const normalized = resolveScopeAlias(relPath)
  if (!normalized.startsWith('personal/')) return normalized
  if (normalized === `personal/${callerId}` || normalized.startsWith(`personal/${callerId}/`)) {
    return normalized
  }
  const rest = normalized.slice('personal/'.length)
  const head = rest.split('/')[0] ?? ''
  // A UUID-shaped first segment is an explicit owner; leave it for the permission
  // layer to allow (own) or refuse (someone else). Anything else is a file/folder
  // named directly under the virtual bucket and belongs to the caller.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(head)) {
    return normalized
  }
  return `personal/${callerId}/${rest}`
}

/**
 * The root resource id one knowledge-base-wide grant is stored under.
 *
 * A grant needs a non-empty `resourceId` (DataOps rejects an empty one with
 * "资源ID不能为空"), so "the whole knowledge base" is named explicitly rather than by an
 * empty string. A document can never have this id, because document ids come from titles
 * and never start with `@`.
 */
export const KB_ROOT_RESOURCE_ID = '@kb-root'

/**
 * The ancestor chain for one knowledge path, nearest parent first.
 *
 * DataOps resolves a permission by matching the resource's own id OR any ancestor named
 * here, so passing this chain is what turns "grant the knowledge base once" into "every
 * document inside it inherits that grant". Without it each file needs its own row, which
 * is why a freshly created document used to look unreadable to an administrator.
 *
 * The chain walks the path's parents (`a/b/c.md` → `a/b` → `a`) and ends at the root id,
 * so a grant on any level applies to everything beneath it and the most specific level
 * still wins for a deny.
 * @param relPath - the path being authorised; empty or the root id stands for the root.
 * @returns Ancestor references, nearest first, root last.
 */
export function knowledgeAncestorsFor(relPath: string): Array<{ resourceType: string; resourceId: string }> {
  const ancestors: Array<{ resourceType: string; resourceId: string }> = []
  const trimmed = relPath.trim()
  const normalized = trimmed === '' ? KB_ROOT_RESOURCE_ID : trimmed
  // Walk up the directories this path lives in, without including the path itself: the
  // path is already the resource being resolved.
  const segments = normalized.split('/').filter((segment) => segment !== '')
  for (let depth = segments.length - 1; depth >= 1; depth -= 1) {
    ancestors.push({ resourceType: KB_RESOURCE_TYPE, resourceId: segments.slice(0, depth).join('/') })
  }
  ancestors.push({ resourceType: KB_RESOURCE_TYPE, resourceId: KB_ROOT_RESOURCE_ID })
  return ancestors
}

/** One directory entry, as the page's own listing renders it. */
export interface KnowledgeEntry {
  /** Path relative to the mount point. */
  relPath: string
  /** Name alone. */
  name: string
  /** Whether this entry is a directory. */
  isDir: boolean
  /** Last-modified instant in Unix ms, when it could be read. */
  mtimeMs?: number
  /** Size in bytes for files. */
  size?: number
  /**
   * Whether the calling user may read this path; `true` on every row a permission
   * check produced.
   *
   * A row carries the file's name, size and modification time, so a denied path
   * cannot be published with a "not yours" marker on it: the marker is not what
   * discloses the file. Denied and undecided paths are removed from the result
   * instead (see {@link listDirectoryWithPermissions}), which is also why the flag
   * is redundant here and only kept for a row that was explicitly resolved.
   */
  readable?: boolean
  /** Number of direct children, for a directory row. */
  childCount?: number
  /**
   * Whether a reader exists for this file's format.
   *
   * Set on file rows only. The page uses it to decide whether "extract markdown" is a
   * meaningful action for this row, so the menu does not have to know the extractor's
   * extension list.
   */
  canExtract?: boolean
  /**
   * Whether this file's `.md` sibling already exists.
   *
   * Set on file rows only, and only for formats that have an extractor. Lets the page
   * say "already extracted" rather than offering a retry that would be refused.
   */
  hasMarkdown?: boolean
}

/**
 * Read a file's modification instant.
 *
 * The tree's own entry shape carries no timestamp, so a row cannot show one; the
 * search rows and the preview header are where a time can be shown honestly,
 * because each of those already touches the file.
 * @param full - absolute path to stat.
 * @returns The instant, or an empty object when it cannot be read.
 */
export async function modifiedAt(full: string): Promise<{ mtimeMs?: number }> {
  try {
    return { mtimeMs: (await stat(full)).mtimeMs }
  } catch {
    return {}
  }
}

/**
 * List one directory level with each child's modification time.
 * @param root - the mount point, used to make paths relative.
 * @param dir - absolute directory to read.
 * @returns The entries, directories first then files, each in name order.
 */
export async function listDirectory(root: string, dir: string): Promise<KnowledgeEntry[]> {
  dir = resolveScopeAlias(dir)
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const rows: KnowledgeEntry[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = join(dir, entry.name)
    const rel = full.slice(root.length + 1)
    if (entry.isDirectory()) {
      rows.push({ relPath: rel, name: entry.name, isDir: true, ...await modifiedAt(full) })
      continue
    }
    if (!entry.isFile()) continue
    const when = await modifiedAt(full)
    let size: number | undefined
    try {
      size = (await stat(full)).size
    } catch { size = undefined }
    rows.push({ relPath: rel, name: entry.name, isDir: false, ...when, size })
  }
  // Directories lead, then files, each alphabetically: a listing is scanned for the
  // folder a reader wants before the document inside it.
  rows.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : (a.isDir ? -1 : 1)))
  return rows
}
