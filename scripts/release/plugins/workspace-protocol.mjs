/**
 * Resolve the monorepo-only `workspace:` protocol before a tarball reaches npm.
 *
 * Measured 2026-12-07: `@sparkelf/dsh-api-client@0.5.4` shipped
 * `"@sparkelf/dsh-workbench-vault": "workspace:*"` in its published dependencies.
 * Publishing used to be `pnpm publish`, which rewrites workspace specs to the linked
 * package's version; the tarball gate replaced it with `npm pack`, which copies the
 * manifest verbatim. Consumers then failed with ERR_PNPM_WORKSPACE_PKG_NOT_FOUND:
 * `workspace:` only resolves inside this monorepo.
 *
 * This module owns the protocol: find workspace specs in a manifest, resolve them
 * against the monorepo's package versions with pnpm's semantics, and refuse any
 * manifest that still carries the protocol after resolution.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** Every manifest field whose specs npm ships to consumers or resolves at install time. */
export const DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies']

/**
 * One `workspace:` spec a manifest declares.
 *
 * @typedef {{ field: string, name: string, spec: string }} WorkspaceSpec
 */

/**
 * Every `workspace:` spec in a manifest, across all dependency fields.
 *
 * @param manifest - parsed package.json contents.
 * @returns labelled specs in declaration order.
 */
export function workspaceSpecs(manifest) {
  const found = []
  for (const field of DEPENDENCY_FIELDS) {
    const deps = manifest?.[field]
    if (deps === null || typeof deps !== 'object' || Array.isArray(deps)) continue
    for (const [name, spec] of Object.entries(deps)) {
      if (typeof spec === 'string' && spec.startsWith('workspace:')) found.push({ field, name, spec })
    }
  }
  return found
}

/**
 * Refuse a manifest that still declares the monorepo-only protocol.
 *
 * @param manifest - parsed package.json contents.
 * @param label - artifact the manifest came from, named in the error.
 * @throws when any dependency field carries a `workspace:` spec.
 */
export function assertNoWorkspaceProtocol(manifest, label) {
  const offenders = workspaceSpecs(manifest)
  if (offenders.length === 0) return
  const detail = offenders.map(entry => '  ' + entry.field + ' ' + entry.name + ' -> ' + entry.spec).join('\n')
  throw new Error(label + ' declares the monorepo-only workspace: protocol; consumers cannot resolve it:\n' + detail)
}

/**
 * The version of every package in the monorepo, read from its source package.json.
 *
 * @param repoRoot - directory holding pnpm-workspace.yaml and packages/.
 * @returns package name to version.
 */
export function workspaceVersions(repoRoot) {
  // The monorepo nests packages by group (packages/<group>/<pkg>) and keeps the
  // SparkElf plugins/forks under downstream/packages/*/*, plus vendor/apps/patches
  // and the mobile/bridge-contract shell package.
  // Scan every workspace glob pnpm-workspace.yaml declares so a workspace: spec
  // resolves to the linked package's source version wherever it lives.
  const globs = [
    'packages/*/*/package.json',
    'downstream/packages/*/*/package.json',
    'vendor/*/package.json',
    'vendor/im/*/package.json',
    'apps/*/package.json',
    'mobile/bridge-contract/package.json',
    'patches/npm/*/package.json',
    'native/system/package.json',
    'native/system/packages/*/package.json',
  ]
  const versions = new Map()
  for (const pattern of globs) {
    for (const rel of globSync(pattern, { cwd: repoRoot })) {
      const manifestPath = resolve(repoRoot, rel)
      if (!existsSync(manifestPath)) continue
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      if (typeof manifest.name === 'string' && typeof manifest.version === 'string') {
        versions.set(manifest.name, manifest.version)
      }
    }
  }
  return versions
}

/**
 * Resolve one workspace spec the way `pnpm publish` does.
 *
 * `workspace:*` becomes the linked package's exact version, `workspace:^` and
 * `workspace:~` become the matching range, and an explicit range keeps itself
 * without the protocol prefix.
 *
 * @param spec - the declared `workspace:` spec.
 * @param version - the linked package's version.
 * @returns the concrete version or range consumers can resolve.
 */
export function resolveWorkspaceSpec(spec, version) {
  const range = spec.slice('workspace:'.length)
  if (range === '') throw new Error('publish-package: empty workspace: spec')
  if (range === '*') return version
  if (range === '^' || range === '~') return range + version
  return range
}

/**
 * Rewrite every workspace spec in a manifest to a concrete version or range.
 *
 * @param manifest - parsed package.json contents; not mutated.
 * @param versions - monorepo package versions from workspaceVersions.
 * @returns the rewritten manifest and the list of replacements.
 * @throws when a spec names no package in the monorepo: publishing it would ship a
 *   dependency no consumer can fetch.
 */
export function resolveWorkspaceManifest(manifest, versions) {
  const resolved = []
  const next = structuredClone(manifest)
  for (const { field, name, spec } of workspaceSpecs(manifest)) {
    const version = versions.get(name)
    if (version === undefined) {
      throw new Error('publish-package: workspace dependency ' + name + ' (' + spec + ') matches no package in this monorepo; refusing to publish')
    }
    const concrete = resolveWorkspaceSpec(spec, version)
    next[field][name] = concrete
    resolved.push({ field, name, from: spec, to: concrete })
  }
  return { manifest: next, resolved }
}

/** Run tar and return its stdout. */
function tar(args) {
  return execFileSync('tar', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

/**
 * Read the root manifest out of a packed tarball.
 *
 * @param tarballPath - packed `.tgz` whose entries live under `package/`.
 * @returns parsed `package/package.json`.
 */
export function readTarballManifest(tarballPath) {
  return JSON.parse(tar(['-xOzf', resolve(tarballPath), 'package/package.json']))
}

/**
 * Every package.json a tarball carries: the root manifest and any nested one.
 *
 * @param tarballPath - packed `.tgz`.
 * @returns entry path and parsed contents for each manifest in the artifact.
 */
export function tarballManifests(tarballPath) {
  const absolute = resolve(tarballPath)
  const entries = tar(['-tzf', absolute]).split('\n').filter(entry => entry !== '' && !entry.endsWith('/'))
  const manifests = []
  for (const entry of entries) {
    if (entry !== 'package/package.json' && !entry.endsWith('/package.json')) continue
    manifests.push({ path: entry, manifest: JSON.parse(tar(['-xOzf', absolute, entry])) })
  }
  return manifests
}

/**
 * Refuse a tarball if any manifest inside it still carries the workspace protocol.
 *
 * @param tarballPath - packed `.tgz` about to be published.
 * @throws naming the artifact, the manifest entry, and every offending spec.
 */
export function assertTarballNoWorkspace(tarballPath) {
  for (const { path, manifest } of tarballManifests(tarballPath)) {
    assertNoWorkspaceProtocol(manifest, resolve(tarballPath) + ' (' + path + ')')
  }
}
