/**
 * View-relative knowledge-path semantics shared by the host enforcement and the
 * browser scope selector: one prefix vocabulary, so a path checked in the tree
 * is the same path the tool guard compares.
 *
 * @module @sparkelf/dsh-bot-agent/paths
 */

/** Normalize one view-relative path for prefix comparison: trim, drop `./` and trailing slashes. */
export function normalizePath(path: string): string {
  return path.trim().replace(/^\.\//u, '').replace(/\/+$/u, '')
}

/** Whether a view-relative path is the prefix itself or sits beneath it. */
export function underPrefix(path: string, prefix: string): boolean {
  const target = normalizePath(path)
  const base = normalizePath(prefix)
  if (base === '') return true
  return target === base || target.startsWith(`${base}/`)
}

/** Whether a selected prefix other than the path itself already covers the path. */
export function coveredBy(path: string, selected: readonly string[]): boolean {
  return selected.some(prefix => prefix !== path && underPrefix(path, prefix))
}

/**
 * Select one path, dropping selections it makes redundant.
 * @param selected - the current prefix list.
 * @param path - the path to select.
 * @returns the list without entries at or beneath `path`, then `path` appended.
 */
export function addSelection(selected: readonly string[], path: string): string[] {
  return [...selected.filter(entry => !underPrefix(entry, path)), path]
}

/** Remove one exact path from the selection; covered paths stay covered by their prefix. */
export function removeSelection(selected: readonly string[], path: string): string[] {
  return selected.filter(entry => entry !== path)
}
