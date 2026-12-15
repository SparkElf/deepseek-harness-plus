/** Manifest discovery for the npm baseline's vendor, harness, and application packages. */

import { globSync } from 'node:fs'
import { PRIVATE_EXPERIMENTAL_PACKAGE_DIRECTORIES } from './experimental-package-policy.ts'

const PACKAGE_PATTERNS = [
  'vendor/*/package.json',
  'vendor/im/*/package.json',
  'packages/*/*/package.json',
  'apps/*/package.json',
] as const

/** Manifests owned by the separate @sparkelf Plus publish line, excluded from this baseline. */
const PLUS_PATTERNS = [
  'packages/plus/*/package.json',
  'packages/bundle/plus/package.json',
  'patches/npm/*/package.json',
] as const

/**
 * Discover baseline manifests while excluding the configured private experimental directories
 * and the Plus family's own publish set, which publishes on the independent plus version line.
 * @param root - repository root to scan.
 * @param privateDirectories - repository-relative experimental directories excluded from publication.
 * @returns Sorted repository-relative manifest paths with forward slashes.
 */
export function discoverNpmBaselineManifests(
  root: string,
  privateDirectories: readonly string[] = PRIVATE_EXPERIMENTAL_PACKAGE_DIRECTORIES,
): string[] {
  return globSync(PACKAGE_PATTERNS, {
    cwd: root,
    exclude: [
      ...privateDirectories.map(directory => `${directory}/package.json`),
      ...PLUS_PATTERNS,
    ],
  }).map(path => path.replaceAll('\\', '/')).sort()
}
