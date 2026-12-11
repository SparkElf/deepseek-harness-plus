/**
 * The grant table read as rows: by principal, by resource, by account, by role.
 *
 * A grant says "this principal may do this to this path". That is the right shape
 * to STORE and the wrong shape to AUDIT: an administrator asked "what does 张三
 * have" and "who can see 制度.md" is asking questions one row-per-grant layout
 * cannot answer without being read line by line. Every reading here is derived
 * from the same payload, so the tabs cannot disagree with the table they summarize.
 *
 * The action vocabulary is the one DataOps STORES (`read`/`write`/`manage`), not
 * the create/edit form's (`create`/`update`/`delete`): a summarizer that filtered
 * on the form words dropped every `write` and `manage` grant and displayed an
 * administrator holding all three as "read only". An unreadable action word is
 * reported (`known: false`), never silently dropped -- under-reporting access is
 * the dangerous direction.
 *
 * Nothing here reads the filesystem or the network; it is a pure projection over
 * the grant table the page already loaded.
 *
 * @module @sparkelf/dsh-knowledge-base/client/permissionRows
 */

import type { GrantView, KnowledgeGrantSubjectType } from '../api.ts'

/** The stored action words, in the order the product shows them. */
const ACTION_ORDER = ['read', 'write', 'manage'] as const

/** What a set of grant action words amounts to, and whether every word was readable. */
export interface ResolvedActions {
  /** The concrete held words in display order; `all` expands to the full house. */
  actions: string[]
  /** False when at least one action word is not in the stored vocabulary. */
  known: boolean
  /** Names the unreadable word(s); present only when `known` is false. */
  reason?: string
}

/**
 * Union raw action words into the stored vocabulary.
 *
 * Case and duplicates do not change the answer; `all` expands to the three
 * concrete words. An unknown word is named in `reason` rather than dropped, so a
 * reader is never told access is lower than it is.
 */
export function resolveActions(actions: readonly string[]): ResolvedActions {
  const held = new Set<string>()
  const unknown: string[] = []
  for (const raw of actions) {
    const action = raw.trim().toLowerCase()
    if (action === '') continue
    if (action === 'all') {
      for (const word of ACTION_ORDER) held.add(word)
      continue
    }
    if ((ACTION_ORDER as readonly string[]).includes(action)) held.add(action)
    else unknown.push(raw)
  }
  const resolved = ACTION_ORDER.filter(word => held.has(word))
  if (unknown.length > 0) {
    return { actions: resolved, known: false, reason: `unknown action word(s): ${unknown.join(', ')}` }
  }
  return { actions: resolved, known: true }
}

/**
 * Summarize a set of action words in the vocabulary DataOps actually stores.
 *
 * A full house reads `read / write / manage` -- the same words the row-level
 * revoke and the role badges use, so the page never disagrees with itself.
 */
export function summarizeActions(actions: readonly string[]): string[] {
  return resolveActions(actions).actions
}

/** The newest instant across a set of grants, as the raw ISO string ('' when none). */
function latestInstant(grants: readonly GrantView[]): string {
  let latest = ''
  let latestTime = Number.NEGATIVE_INFINITY
  for (const grant of grants) {
    const time = Date.parse(grant.grantedAt)
    if (Number.isFinite(time) && time > latestTime) {
      latestTime = time
      latest = grant.grantedAt
    }
  }
  return latest
}

/** Format one grant instant for a row; a missing/unparseable value reads as a dash. */
export function formatGrantInstant(value: string): string {
  if (value.trim() === '') return '-'
  const at = new Date(value)
  return Number.isNaN(at.getTime()) ? '-' : at.toLocaleString()
}

/** One principal's holdings, as the by-principal reading renders them. */
export interface PersonHoldings {
  principalId: string
  principalType: KnowledgeGrantSubjectType
  /** Display name when a label resolved one, else the id. */
  label: string
  /** Distinct paths this principal may touch, sorted. */
  paths: string[]
  /** The exact grants behind this row: a revoke must name all of them. */
  grants: GrantView[]
  /** Newest grantedAt across the row's grants (raw ISO string). */
  latestAt: string
  resolved: ResolvedActions
  /** Roles this principal reaches through a `role` grant naming it. */
  roles: string[]
}

/**
 * Group grants by the principal they name: one person, one row, even across
 * several grants. Splitting them per path would answer "what does 张三 have" wrong.
 */
export function groupHoldingsByPrincipal(
  grants: readonly GrantView[],
  labels: Readonly<Record<string, string>> = {},
): PersonHoldings[] {
  const byPrincipal = new Map<string, { type: KnowledgeGrantSubjectType; id: string; grants: GrantView[]; paths: Set<string>; roles: Set<string> }>()
  for (const grant of grants) {
    const key = grant.principalType + ':' + grant.principalId
    let entry = byPrincipal.get(key)
    if (entry === undefined) {
      entry = { type: grant.principalType, id: grant.principalId, grants: [], paths: new Set(), roles: new Set() }
      byPrincipal.set(key, entry)
    }
    entry.grants.push(grant)
    entry.paths.add(grant.relPath)
    if (grant.principalType === 'role') entry.roles.add(grant.principalId)
  }
  return [...byPrincipal.values()]
    .map(entry => ({
      principalId: entry.id,
      principalType: entry.type,
      label: labels[entry.type + ':' + entry.id] ?? entry.id,
      paths: [...entry.paths].sort(),
      grants: entry.grants,
      latestAt: latestInstant(entry.grants),
      resolved: resolveActions(entry.grants.map(grant => grant.action)),
      roles: [...entry.roles].sort(),
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

/** One holder of a resource, with the exact grants a row-level revoke must name. */
export interface ResourceHolder {
  principalType: KnowledgeGrantSubjectType
  principalId: string
  label: string
  grants: GrantView[]
  resolved: ResolvedActions
}

/** One resource and everyone who may reach it. */
export interface ResourceHoldings {
  relPath: string
  kind: 'file' | 'directory'
  principals: ResourceHolder[]
}

/**
 * Group grants by the resource they cover. Every grant appears exactly once
 * across the holders, so the resource reading agrees with the principal reading
 * about the same underlying set.
 */
export function groupHoldingsByResource(
  grants: readonly GrantView[],
  labels: Readonly<Record<string, string>> = {},
): ResourceHoldings[] {
  const byPath = new Map<string, { kind: 'file' | 'directory'; holders: Map<string, { type: KnowledgeGrantSubjectType; id: string; grants: GrantView[] }> }>()
  for (const grant of grants) {
    let entry = byPath.get(grant.relPath)
    if (entry === undefined) {
      entry = { kind: grant.kind, holders: new Map() }
      byPath.set(grant.relPath, entry)
    }
    const key = grant.principalType + ':' + grant.principalId
    let holder = entry.holders.get(key)
    if (holder === undefined) {
      holder = { type: grant.principalType, id: grant.principalId, grants: [] }
      entry.holders.set(key, holder)
    }
    holder.grants.push(grant)
  }
  return [...byPath.entries()]
    .map(([relPath, entry]) => ({
      relPath,
      kind: entry.kind,
      principals: [...entry.holders.values()]
        .map(holder => ({
          principalType: holder.type,
          principalId: holder.id,
          label: labels[holder.type + ':' + holder.id] ?? holder.id,
          grants: holder.grants,
          resolved: resolveActions(holder.grants.map(grant => grant.action)),
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    }))
    .sort((a, b) => a.relPath.localeCompare(b.relPath))
}

/** One account as `/api/system/users` reports it, reduced to what attribution needs. */
export interface AccountDirectoryEntry {
  userId: string
  username: string
  displayName: string
  roleCodes: readonly string[]
}

/** The account directory: available with members, or unavailable with a reason. */
export type AccountDirectory =
  | { kind: 'available'; users: readonly AccountDirectoryEntry[] }
  | { kind: 'unavailable'; reason: string }

/** One account's holdings: direct grants plus what its roles inherit. */
export interface AccountHoldings {
  userId: string
  label: string
  paths: string[]
  /** Grants naming this account directly (principalType `user`). */
  directGrants: GrantView[]
  /** Role codes through which this account inherits access. */
  viaRoles: string[]
  /** The UNION of direct and inherited actions -- never one row's, never the intersection. */
  resolved: ResolvedActions
  /** False when the directory could not be read, so role inheritance is unknown. */
  inheritanceKnown: boolean
  /** Why inheritance is unknown; present only when `inheritanceKnown` is false. */
  inheritanceReason?: string
}

/**
 * Attribute role grants to every member of the role, and union them with the
 * account's direct grants.
 *
 * The defect this prevents: a reader whose access is entirely role-derived
 * appeared on no row, so "by person" said nobody had access while they could
 * write. Without the directory a role grant cannot be attributed; the row then
 * says inheritance is UNKNOWN rather than pretending the account holds nothing.
 * An account with no grants at all is not a row.
 */
export function groupHoldingsByAccount(
  grants: readonly GrantView[],
  directory: AccountDirectory,
): AccountHoldings[] {
  const rows: AccountHoldings[] = []
  const inheritanceKnown = directory.kind === 'available'
  const inheritanceReason = directory.kind === 'unavailable' ? directory.reason : undefined
  const consider = (userId: string, label: string, roleCodes: readonly string[]): void => {
    const directGrants = grants.filter(grant => grant.principalType === 'user' && grant.principalId === userId)
    const inherited = inheritanceKnown
      ? grants.filter(grant => grant.principalType === 'role' && roleCodes.includes(grant.principalId))
      : []
    if (directGrants.length === 0 && inherited.length === 0) return
    const viaRoles = [...new Set(inherited.map(grant => grant.principalId))].sort()
    const all = [...directGrants, ...inherited]
    rows.push({
      userId,
      label,
      paths: [...new Set(all.map(grant => grant.relPath))].sort(),
      directGrants,
      viaRoles,
      resolved: resolveActions(all.map(grant => grant.action)),
      inheritanceKnown,
      ...(inheritanceReason === undefined ? {} : { inheritanceReason }),
    })
  }
  if (directory.kind === 'available') {
    for (const user of directory.users) consider(user.userId, user.displayName, user.roleCodes)
  } else {
    // Only direct grants can be attributed without the directory; each distinct
    // user principal becomes a row labelled by its id.
    const userIds = [...new Set(grants.filter(grant => grant.principalType === 'user').map(grant => grant.principalId))]
    for (const userId of userIds.sort()) consider(userId, userId, [])
  }
  return rows.sort((a, b) => a.label.localeCompare(b.label) || a.userId.localeCompare(b.userId))
}

/** One role's holdings, as the by-role reading renders them. */
export interface RoleHoldings {
  roleCode: string
  label: string
  paths: string[]
  grants: GrantView[]
  resolved: ResolvedActions
  /** Members the directory counts for this role; absent when the directory is unknown. */
  memberCount?: number
}

/**
 * Read the roles out of role grants only -- a user grant is not a role, and
 * inventing one per user would flood the list. The action union is the same
 * `resolveActions` the account rows and the badges use, so the readings agree.
 */
export function groupHoldingsByRole(
  grants: readonly GrantView[],
  labels: Readonly<Record<string, string>> = {},
  memberCounts?: Readonly<Record<string, number>>,
): RoleHoldings[] {
  const byRole = new Map<string, GrantView[]>()
  for (const grant of grants) {
    if (grant.principalType !== 'role') continue
    const bucket = byRole.get(grant.principalId)
    if (bucket === undefined) byRole.set(grant.principalId, [grant])
    else bucket.push(grant)
  }
  return [...byRole.entries()]
    .map(([roleCode, roleGrants]) => {
      const memberCount = memberCounts?.[roleCode]
      return {
        roleCode,
        label: labels['role:' + roleCode] ?? roleCode,
        paths: [...new Set(roleGrants.map(grant => grant.relPath))].sort(),
        grants: roleGrants,
        resolved: resolveActions(roleGrants.map(grant => grant.action)),
        ...(memberCount === undefined ? {} : { memberCount }),
      }
    })
    .sort((a, b) => a.label.localeCompare(b.label))
}

/**
 * Count the directory's members per role code. An unavailable directory answers
 * undefined -- omitting the count beats claiming zero members.
 */
export function roleMemberCounts(directory: AccountDirectory): Record<string, number> | undefined {
  if (directory.kind !== 'available') return undefined
  const counts: Record<string, number> = {}
  for (const user of directory.users) {
    for (const code of user.roleCodes) counts[code] = (counts[code] ?? 0) + 1
  }
  return counts
}