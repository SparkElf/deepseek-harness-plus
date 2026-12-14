import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** Read the kit's own package name dynamically from package.json to keep core templates brand-neutral. */
export function readKitPackageName(): string {
  const manifestPath = resolve(import.meta.dirname, '..', 'package.json')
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
