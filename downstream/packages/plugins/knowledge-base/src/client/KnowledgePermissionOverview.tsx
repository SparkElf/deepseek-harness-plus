/**
 * Two ways to read the same grant table: by person, and by resource.
 *
 * A grant says "this principal may do this to this path". That is the right shape
 * to STORE and the wrong shape to AUDIT: an administrator asked "what does 张三
 * have" and "who can see 制度.md" is asking two questions that one row-per-grant
 * layout cannot answer without being read line by line.
 *
 * Both views are derived on the client from the same payload. No second endpoint
 * exists because there is no second truth: deriving them here means the overview
 * cannot disagree with the table it summarizes.
 *
 * @module @sparkelf/dsh-knowledge-base/client/KnowledgePermissionOverview
 */

import { useMemo } from 'react'
import type { GrantView } from '../api.ts'
import { buildRoleSummaries, type RoleSummary } from './roleSummary.ts'
import {
  groupHoldingsByPrincipal,
  groupHoldingsByResource,
} from './permissionRows.ts'

// The grouping rules live in permissionRows.ts, the same module the account and
// role readings use: one vocabulary, one union rule, no second copy that can
// drift. Re-exported so existing imports of this module keep working.
export { groupHoldingsByPrincipal, groupHoldingsByResource, summarizeActions } from './permissionRows.ts'
export type { PersonHoldings, ResourceHoldings } from './permissionRows.ts'

/** Copy for the overview, supplied by the caller's locale record. */
export interface OverviewCopy {
  tabByPerson: string
  tabByResource: string
  empty: string
  pathsHeld: (count: number) => string
  rolesHeld: string
  actionsHeld: string
  builtInRoles: string
  noActions: string
}

/** Props the parent panel supplies. */
export interface KnowledgePermissionOverviewProps {
  /** The grant table already loaded by the permissions page. */
  grants: readonly GrantView[]
  /** Display names by `principalType:principalId`. */
  labels?: Readonly<Record<string, string>>
  /** Built-in role summaries, so the person view can explain what a role means. */
  roles?: readonly RoleSummary[]
  /** Locale copy. */
  copy: OverviewCopy
}

/**
 * Render both readings of the grant table under one tab strip.
 *
 * The two tabs share the loaded grants rather than fetching twice: they are two
 * renderings of one answer, and a refresh between them would let the screen show
 * a person and a resource that disagree.
 *
 * @param props - grants, labels, role summaries and copy.
 */
export function KnowledgePermissionOverview(props: KnowledgePermissionOverviewProps) {
  const { grants, labels = {}, copy } = props
  const people = useMemo(() => groupHoldingsByPrincipal(grants, labels), [grants, labels])
  const resources = useMemo(() => groupHoldingsByResource(grants, labels), [grants, labels])
  const roles = useMemo(
    () => props.roles ?? buildRoleSummaries(grants),
    [grants, props.roles],
  )

  if (grants.length === 0) {
    return (
      <div className="dsh-kb-overview-empty" data-kb-overview="empty">
        {copy.empty}
      </div>
    )
  }

  return (
    <div className="dsh-kb-overview" data-kb-overview="ready">
      {roles.length > 0 && (
        <section className="dsh-kb-overview-roles" data-kb-overview="roles">
          <h4 className="dsh-kb-overview-heading">{copy.builtInRoles}</h4>
          <ul className="dsh-kb-overview-role-list">
            {roles.map(role => (
              <li key={role.id} className="dsh-kb-overview-role" data-kb-role={role.id}>
                <span className="dsh-kb-overview-role-name">{role.label}</span>
                <span className="dsh-kb-overview-role-actions">
                  {role.actions.length === 0 ? copy.noActions : role.actions.join(' / ')}
                </span>
                {role.paths.length > 0 && (
                  <span className="dsh-kb-overview-role-paths">
                    {copy.pathsHeld(role.paths.length)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="dsh-kb-overview-people" data-kb-overview="people">
        <h4 className="dsh-kb-overview-heading">{copy.tabByPerson}</h4>
        <ul className="dsh-kb-overview-list">
          {people.map(person => (
            <li key={person.principalId} className="dsh-kb-overview-item" data-kb-person={person.principalId}>
              <div className="dsh-kb-overview-row">
                <span className="dsh-kb-overview-name">{person.label}</span>
                <span className="dsh-kb-overview-actions" title={copy.actionsHeld}>
                  {person.resolved.actions.length === 0 ? copy.noActions : person.resolved.actions.join(' / ')}
                </span>
                <span className="dsh-kb-overview-count">{copy.pathsHeld(person.paths.length)}</span>
              </div>
              {person.roles.length > 0 && (
                <div className="dsh-kb-overview-roles-inline" title={copy.rolesHeld}>
                  {person.roles.join(' · ')}
                </div>
              )}
              {person.paths.length > 0 && (
                <details className="dsh-kb-overview-paths">
                  <summary>{copy.pathsHeld(person.paths.length)}</summary>
                  <ul>
                    {person.paths.map(path => <li key={path}>{path}</li>)}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="dsh-kb-overview-resources" data-kb-overview="resources">
        <h4 className="dsh-kb-overview-heading">{copy.tabByResource}</h4>
        <ul className="dsh-kb-overview-list">
          {resources.map(resource => (
            <li key={resource.relPath} className="dsh-kb-overview-item" data-kb-resource={resource.relPath}>
              <div className="dsh-kb-overview-row">
                <span className="dsh-kb-overview-name">{resource.relPath}</span>
                <span className="dsh-kb-overview-kind">{resource.kind}</span>
                <span className="dsh-kb-overview-count">{copy.pathsHeld(resource.principals.length)}</span>
              </div>
              <ul className="dsh-kb-overview-holders">
                {resource.principals.map(holder => (
                  <li key={holder.principalType + ':' + holder.principalId}>
                    <span className="dsh-kb-overview-holder-name">{holder.label}</span>
                    <span className="dsh-kb-overview-holder-actions">
                      {holder.resolved.actions.length === 0 ? copy.noActions : holder.resolved.actions.join(' / ')}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
