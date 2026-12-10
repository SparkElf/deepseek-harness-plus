/**
 * Normalize a tool answer into lossless JSON before it leaves the plugin.
 *
 * The Host snapshots every tool return value with `snapshotJsonValue` and rejects anything a
 * JSON round trip cannot carry faithfully: an `undefined` object value, a sparse or holey array,
 * `NaN`, an infinity, `-0`, a `Date`, or a class instance all fail with `ToolOutputError`
 * ("value is not lossless JSON"). A thin tool shell that copies fields straight off an upstream
 * response can hit this whenever the backend omits a field the shell assumed was present, leaving
 * an `undefined` value in the answer. Normalizing here keeps the answer writable to the model
 * regardless of which fields the upstream actually returned.
 *
 * @module lossless-json
 */

/**
 * Rewrite a value into the plain-JSON subset the Host tool-output snapshot accepts.
 *
 * Object keys whose value normalizes to `undefined` are omitted, array entries that normalize to
 * `undefined` are dropped so the result stays dense, `NaN` and infinities become `null`, `-0`
 * becomes `0`, and a `Date` becomes its ISO string. Plain objects and arrays are rebuilt so the
 * result carries plain prototypes. Values that already survive a JSON round trip are returned
 * with their meaning intact.
 *
 * @param value - Candidate answer value, possibly carrying non-JSON data from an upstream response.
 * @returns The lossless-JSON equivalent, or `undefined` for a value JSON cannot represent at all.
 */
export function losslessJson(value: unknown): unknown {
  if (value === null) return null
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    return Object.is(value, -0) ? 0 : value
  }
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) {
    const entries: unknown[] = []
    for (const entry of value) {
      const normalized = losslessJson(entry)
      if (normalized !== undefined) entries.push(normalized)
    }
    return entries
  }
  if (typeof value === 'object') {
    const record: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      const normalized = losslessJson(entry)
      if (normalized !== undefined) record[key] = normalized
    }
    return record
  }
  // undefined, functions, symbols, and bigints have no JSON representation; the caller omits them.
  return undefined
}