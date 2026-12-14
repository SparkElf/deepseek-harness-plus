#!/usr/bin/env node
/**
 * Deterministic table-exclusion filter for the dataops-query skill.
 *
 * Pure functions, no dependencies: the skill runs this before presenting the candidate
 * table list and before writing SQL, so both surfaces share one kept/excluded split.
 * Pattern set, dialects and the admin reminder flow: references/table-exclusion.md.
 *
 * Usage: echo '["dwd_order","dwd_order_old"]' | node table-exclusion.mjs
 *        node table-exclusion.mjs candidates.json
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** System schemas and platform-internal databases never enter business selection. */
export const SYSTEM_SCHEMAS = new Set([
  'information_schema',
  'pg_catalog',
  'mysql',
  '__internal_schema',
  'performance_schema',
  'sys',
  'dataops_agent_staging',
  'dataops_audit',
])

const TEMP_SCHEMA = /^pg_(temp|toast)/u
const SUFFIX_TOKEN = /_(old|tmp|bak|temp)(_\d+)?$/u
const BARE_TOKEN = /^(old|tmp|bak|temp)$/u
const PREFIX_TOKENS = ['__dataops_bak_', '_bak_', 'old_', 'tmp_', 'temp_', 'bak_']
const MSSQL_TEMP = /^#{1,2}/u
const PLATFORM_RESULT = /^mcp_result_\d{8}_[0-9a-f]+$/u

/**
 * Classify one table name (optionally schema-qualified) as kept or excluded.
 * @param name - bare table name, or `schema.table` when no schema argument is given.
 * @param schema - optional schema/database the table lives in.
 * @returns the verdict with a machine-readable reason, or null reason for a kept table.
 */
export function classifyTable(name, schema) {
  if (typeof name !== 'string' || name.trim() === '') return { excluded: true, reason: 'invalid-name' }
  let table = name.trim()
  let scope = typeof schema === 'string' ? schema.trim() : ''
  const dot = table.indexOf('.')
  if (scope === '' && dot > 0) {
    scope = table.slice(0, dot)
    table = table.slice(dot + 1)
  }
  const lowerScope = scope.toLowerCase()
  const lower = table.toLowerCase()
  if (lowerScope !== '' && SYSTEM_SCHEMAS.has(lowerScope)) return { excluded: true, reason: `system-schema:${lowerScope}` }
  if (lowerScope !== '' && TEMP_SCHEMA.test(lowerScope)) return { excluded: true, reason: `temp-schema:${lowerScope}` }
  if (MSSQL_TEMP.test(table)) return { excluded: true, reason: 'mssql-temp-prefix' }
  if (PREFIX_TOKENS.some(prefix => lower.startsWith(prefix))) return { excluded: true, reason: 'backup-or-tmp-prefix' }
  if (SUFFIX_TOKEN.test(lower) || BARE_TOKEN.test(lower)) return { excluded: true, reason: 'backup-or-tmp-suffix' }
  if (PLATFORM_RESULT.test(lower)) return { excluded: true, reason: 'platform-intermediate-result' }
  return { excluded: false, reason: null }
}

/**
 * Split candidates into kept / excluded with reasons and the disclosed count.
 * @param candidates - table names or `{name, schema?}` rows.
 * @returns the shared kept/excluded split for the selection list and the SQL.
 */
export function excludeTables(candidates) {
  const kept = []
  const excluded = []
  for (const entry of candidates) {
    const candidate = typeof entry === 'string' ? { name: entry } : entry
    const verdict = classifyTable(candidate?.name, candidate?.schema)
    const row = { name: candidate?.name, ...(candidate?.schema ? { schema: candidate.schema } : {}) }
    if (verdict.excluded) excluded.push({ ...row, reason: verdict.reason })
    else kept.push(row)
  }
  return { kept, excluded, excludedCount: excluded.length }
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  const raw = process.argv[2] !== undefined ? readFileSync(process.argv[2], 'utf8') : readFileSync(0, 'utf8')
  const parsed = JSON.parse(raw)
  const candidates = Array.isArray(parsed) ? parsed : parsed?.candidates
  if (!Array.isArray(candidates)) {
    console.error('input must be a JSON array of table names or {name, schema} objects')
    process.exit(2)
  }
  console.log(JSON.stringify(excludeTables(candidates), null, 2))
}
