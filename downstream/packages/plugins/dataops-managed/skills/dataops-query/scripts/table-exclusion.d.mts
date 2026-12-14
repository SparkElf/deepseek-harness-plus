/**
 * Types for the deterministic table-exclusion filter shipped with the dataops-query
 * skill. The script is plain ESM so the skill stays dependency-free; this declaration
 * is what TypeScript consumers (tests) import it through.
 *
 * @module dataops-query/scripts/table-exclusion
 */

/** One candidate table: a bare name, or a name with its schema/database. */
export interface TableCandidate {
  name: string
  schema?: string
}

/** The verdict for one candidate; reason is null for a kept table. */
export interface ExclusionVerdict {
  excluded: boolean
  reason: string | null
}

/** One excluded row carrying its reason for the user-facing disclosure. */
export interface ExcludedTable extends TableCandidate {
  reason: string
}

/** The kept/excluded split both the selection list and the SQL must share. */
export interface ExclusionResult {
  kept: TableCandidate[]
  excluded: ExcludedTable[]
  excludedCount: number
}

export const SYSTEM_SCHEMAS: ReadonlySet<string>
export function classifyTable(name: string, schema?: string): ExclusionVerdict
export function excludeTables(candidates: ReadonlyArray<string | TableCandidate>): ExclusionResult
