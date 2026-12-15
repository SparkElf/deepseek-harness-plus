import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Locate the kit package root from either the source core directory or the built dist/core directory.
 * @returns absolute path of the directory containing the kit package.json.
 */
export function kitRoot(): string {
  let dir = import.meta.dirname
  for (let depth = 0; depth < 4; depth += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir
    const parent = resolve(dir, '..')
    if (parent === dir) break
    dir = parent
  }
  return resolve(import.meta.dirname, '..')
}

/** Read the kit's own package name dynamically from package.json to keep core templates brand-neutral. */
export function readKitPackageName(): string {
  const manifestPath = resolve(kitRoot(), 'package.json')
  if (!existsSync(manifestPath)) {
    return 'agent-test-kit'
  }
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: unknown }
    if (typeof parsed.name === 'string' && parsed.name.trim().length > 0) {
      return parsed.name.trim()
    }
  } catch {
    // Fall back to generic package name when manifest cannot be read.
  }
  return 'agent-test-kit'
}
