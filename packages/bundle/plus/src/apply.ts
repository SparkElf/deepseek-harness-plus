/** Materialize the Plus distribution's independent patch packages without Desktop. */

import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { readPatchSet, type PatchSetEntry } from './patch-set.ts'
import { projectEdition, readDistributionFacts, writeProfileCompatibility, type ProfileEdition } from './manifest.ts'
import { baselineFromDistribution, writePlusBaseline } from './baseline.ts'
import { alignReplacedPackageNames, dropLegacySidebarAlias, repointCandidatesToPacks, seedEditionAuthenticationToken, staleDistributionDependencies } from './profile.ts'
import { writeProfilePnpmfile } from './profile-pnpmfile.ts'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { maxSatisfying, satisfies, valid, validRange } from 'semver'
import { parseDocument } from 'yaml'
import { publishedVersions } from './registry-versions.ts'

const FORMAT_VERSION = 1

/** Marker proving the source tree was built from the currently selected source patch set. */
const BUILD_MARKER = '.dataops-official-build.json'

/** Contract `scripts/apply-plus-preflight.sh` reads before it recommends a skip-build run. */
interface BuildMarker {
  sourceRevision: string
  patchsetDigest: string
  builtAt: string
}

interface InstalledPackage {
  name: string
  version: string
  directory: string
  manifest: Record<string, unknown>
}

/** One package name and the exact version the profile installs. */
export interface RuntimePackage {
  name: string
  version: string
}

/** One official workspace package available as a profile peer dependency. */
export interface OfficialWorkspacePackage {
  name: string
  directory: string
}

interface NpmTarget {
  kind: 'npm'
  name: string
  range: string
}

interface SourceTarget {
  kind: 'dsh-source'
  baseRevision: string
  packages: readonly string[]
}

interface ParsedVariant {
  id: string
  dsh: string
  file: string
  patchPackage: InstalledPackage
  target: NpmTarget | SourceTarget
}

/** One npm package patch selected for the installed graph. */
export interface SelectedNpmPatch {
  id: string
  patchPackage: { name: string; version: string }
  file: string
  absoluteFile: string
  target: { kind: 'npm'; name: string; version: string }
}

/** One official-source patch selected for the exact DSH checkout. */
export interface SelectedSourcePatch {
  id: string
  patchPackage: { name: string; version: string }
  file: string
  absoluteFile: string
  target: { kind: 'dsh-source'; baseRevision: string; packages: readonly string[] }
  alreadyApplied: boolean
}

/** A patch the installed distribution selects for this DSH version and package graph. */
export type SelectedPatch = SelectedNpmPatch | SelectedSourcePatch

function isSelectedNpmPatch(patch: SelectedPatch): patch is SelectedNpmPatch {
  return patch.target.kind === 'npm'
}

function isSelectedSourcePatch(patch: SelectedPatch): patch is SelectedSourcePatch {
  return patch.target.kind === 'dsh-source'
}

interface MaterializedPatches {
  patches: readonly SelectedPatch[]
  npmPatchFiles: ReadonlyMap<string, string>
}

function readJsonObject(path: string, label: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(label + ' must be a JSON object')
  }
  return parsed as Record<string, unknown>
}

function requireObject(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(label + ' must be an object')
  }
  return value as Record<string, unknown>
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value === '') throw new Error(label + ' must be a non-empty string')
  return value
}

function requireRange(value: unknown, label: string): string {
  const range = requireString(value, label)
  if (validRange(range) === null) throw new Error(label + ' is not a semantic-version range: ' + range)
  return range
}

function requireVersion(value: unknown, label: string): string {
  const version = requireString(value, label)
  if (valid(version) === null) throw new Error(label + ' is not a semantic version: ' + version)
  return version
}

function requireStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(label + ' must be a non-empty array')
  const strings = value.map((entry, index) => requireString(entry, label + '[' + String(index) + ']'))
  if (new Set(strings).size !== strings.length) throw new Error(label + ' must not contain duplicates')
  return strings
}

/**
 * Resolve one installed package's manifest directory.
 *
 * `require.resolve(name + '/package.json')` respects the package's `exports`
 * map, so a dependency that publishes only `"."` — `@sparkelf/dsh-quant`
 * 0.91.0-sparkelf.13 among the `personal` edition's packages — fails to
 * resolve even though the package is installed. Reading a manifest is not a
 * public-export lookup, so resolve the package entry and walk up to the
 * manifest that names it.
 * @param distributionDirectory - directory whose resolution anchors the lookup.
 * @param packageName - dependency name to locate.
 * @returns path of the `package.json` that declares `packageName`.
 */
function resolvePackageManifest(distributionDirectory: string, packageName: string): string {
  const requireFromDistribution = createRequire(resolve(distributionDirectory, 'package.json'))
  try {
    return requireFromDistribution.resolve(packageName + '/package.json')
  } catch {
    // Exports does not carry the subpath; fall through to the entry walk.
  }
  let directory = dirname(requireFromDistribution.resolve(packageName))
  for (;;) {
    const candidate = resolve(directory, 'package.json')
    if (existsSync(candidate)) {
      const names = JSON.parse(readFileSync(candidate, 'utf8')) as { name?: unknown }
      if (names.name === packageName) return candidate
    }
    const parent = dirname(directory)
    if (parent === directory) {
      throw new Error(packageName + ' is installed but no package.json naming it was found')
    }
    directory = parent
  }
}

function resolveInstalledPackage(distributionDirectory: string, packageName: string): InstalledPackage {
  const manifestPath = resolvePackageManifest(distributionDirectory, packageName)
  const manifest = readJsonObject(manifestPath, packageName + ' manifest')
  return {
    name: packageName,
    version: requireVersion(manifest.version, packageName + ' version'),
    directory: dirname(manifestPath),
    manifest,
  }
}

function resolvePatchFile(packageDirectory: string, declared: string): { relativeFile: string; absoluteFile: string } {
  const absoluteFile = resolve(packageDirectory, declared)
  const local = relative(packageDirectory, absoluteFile)
  if (isAbsolute(local) || local === '..' || local.startsWith('../')) {
    throw new Error('patch file must stay inside its patch package: ' + declared)
  }
  if (!existsSync(absoluteFile)) throw new Error('patch file does not exist: ' + absoluteFile)
  return { relativeFile: local.replaceAll('\\', '/'), absoluteFile }
}

function parseVariant(value: unknown, index: number, patchPackage: InstalledPackage): ParsedVariant {
  const label = patchPackage.name + ' dshPatch.variants[' + String(index) + ']'
  const variant = requireObject(value, label)
  const target = requireObject(variant.target, label + '.target')
  const kind = requireString(target.kind, label + '.target.kind')
  const common = {
    id: requireString(variant.id, label + '.id'),
    dsh: requireRange(variant.dsh, label + '.dsh'),
    file: requireString(variant.file, label + '.file'),
    patchPackage,
  }
  if (kind === 'npm') {
    return {
      ...common,
      target: {
        kind,
        name: requireString(target.name, label + '.target.name'),
        range: requireRange(target.range, label + '.target.range'),
      },
    }
  }
  if (kind === 'dsh-source') {
    return {
      ...common,
      target: {
        kind,
        baseRevision: requireString(target.baseRevision, label + '.target.baseRevision'),
        packages: target.packages === undefined
          ? []
          : (Array.isArray(target.packages) ? target.packages : []).map((entry, i) => requireString(entry, label + '.target.packages[' + String(i) + ']')),
      },
    }
  }
  throw new Error('unsupported patch target kind: ' + kind)
}

function git(root: string, args: readonly string[], acceptFailure = false): string | undefined {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  if (result.status === 0) return result.stdout.trim()
  if (acceptFailure) return undefined
  const detail = result.stderr.trim()
  throw new Error('git ' + args.join(' ') + ' failed' + (detail === '' ? '' : ': ' + detail))
}

function sourcePatchState(root: string, file: string): 'pending' | 'applied' {
  if (git(root, ['apply', '--check', file], true) !== undefined) return 'pending'
  if (git(root, ['apply', '--reverse', '--check', file], true) !== undefined) return 'applied'
  git(root, ['apply', '--check', file])
  throw new Error('unreachable')
}

/** 在隔离index中按真实顺序预演source patches，避免失败后污染official worktree。 */
function preflightSourcePatches(root: string, files: readonly string[]): void {
  if (files.length === 0) return
  const directory = mkdtempSync(resolve(tmpdir(), 'dsh-plus-source-patches-'))
  const index = resolve(directory, 'index')
  const env = { ...process.env, GIT_INDEX_FILE: index }
  const run = (args: readonly string[]): void => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', env })
    if (result.status === 0) return
    const detail = result.stderr.trim()
    throw new Error('git ' + args.join(' ') + ' failed' + (detail === '' ? '' : ': ' + detail))
  }
  try {
    run(['read-tree', 'HEAD'])
    for (const file of files) run(['apply', '--cached', '--3way', file])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

/**
 * Read the build marker a source phase left in the checkout.
 * @param root - Official checkout that may carry the marker.
 * @returns The validated marker, or `undefined` when the phase never wrote one.
 */
function readBuildMarker(root: string): BuildMarker | undefined {
  const markerPath = resolve(root, BUILD_MARKER)
  if (!existsSync(markerPath)) return undefined
  const parsed: unknown = JSON.parse(readFileSync(markerPath, 'utf8'))
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(markerPath + ' must be a JSON object')
  }
  const marker = parsed as Record<string, unknown>
  const sourceRevision = requireString(marker.sourceRevision, markerPath + ' sourceRevision')
  if (!/^[0-9a-f]{40}$/.test(sourceRevision)) {
    throw new Error(markerPath + ' sourceRevision must be a 40-hex commit id, found ' + sourceRevision)
  }
  return {
    sourceRevision,
    patchsetDigest: requireString(marker.patchsetDigest, markerPath + ' patchsetDigest'),
    builtAt: requireString(marker.builtAt, markerPath + ' builtAt'),
  }
}

/**
 * Resolve the checkout revision the current phase may operate on.
 *
 * A full apply needs `.git` because it applies patches and builds in that checkout. A
 * `--skip-build` phase may run after the source phase pruned `.git`; there the build marker is the
 * only remaining record of the built revision, so it must name the distribution's official base.
 *
 * @param root - Official checkout the profile links into.
 * @param baseRevision - Exact official base the installed distribution declares.
 * @param skipBuild - Whether the caller runs the profile half only.
 * @returns The checkout revision both halves agree on.
 */
function requireSourceBase(root: string, baseRevision: string, skipBuild: boolean): string {
  if (existsSync(resolve(root, '.git'))) {
    const checkoutRevision = requireString(git(root, ['rev-parse', 'HEAD']), 'DSH checkout revision')
    if (checkoutRevision !== baseRevision) {
      throw new Error('DSH checkout must be exact official base ' + baseRevision + ', found ' + checkoutRevision)
    }
    return checkoutRevision
  }
  if (!skipBuild) {
    throw new Error('DSH checkout at ' + root + ' has no .git; run --phase source before a full apply')
  }
  const marker = readBuildMarker(root)
  if (marker === undefined) {
    throw new Error('DSH checkout at ' + root + ' has no .git and no ' + BUILD_MARKER
      + '; run --phase source first')
  }
  if (marker.sourceRevision !== baseRevision) {
    throw new Error('DSH checkout marker revision ' + marker.sourceRevision
      + ' is not the official base ' + baseRevision)
  }
  console.log('[dsh-plus] checkout has no .git; the build marker authenticates ' + marker.sourceRevision)
  return marker.sourceRevision
}


/**
 * Names of distribution dependencies that carry `dshPatch` variants.
 *
 * `patchPackageVariants()` resolves these names from the Plus install tree, so they must be
 * packages this distribution actually depends on. The current manifest declares `dshPlus.patchSet`
 * instead of a flat list: only entries whose target is an npm package name a `dshPatch` carrier
 * (`dsh-source` entries name the source packages being patched, which are never Plus dependencies).
 * An older tarball may still carry the flat `dshPlus.patchPackages` list, which wins when present.
 *
 * @param plus - Parsed `dshPlus` block of the distribution manifest.
 * @returns Patch-carrier package names; empty when the distribution ships only source patches.
 */
export function resolvePatchPackageNames(plus: Record<string, unknown>): string[] {
  const declared = plus.patchPackages
  if (declared !== undefined) {
    const names = requireStringArray(declared, 'dshPlus.patchPackages')
    if (names.length > 0) return names
  }
  const patchSet = requireObject(plus.patchSet, 'dshPlus.patchSet')
  const entries = patchSet.entries
  if (!Array.isArray(entries)) throw new Error('dshPlus.patchSet.entries must be an array')
  const names = new Set<string>()
  for (const [index, value] of entries.entries()) {
    const entry = requireObject(value, 'dshPlus.patchSet.entries[' + String(index) + ']')
    const target = requireObject(entry.target, 'dshPlus.patchSet.entries[' + String(index) + '].target')
    if (target.kind !== 'npm') continue
    names.add(requireString(target.name, 'dshPlus.patchSet.entries[' + String(index) + '].target.name'))
  }
  return [...names].sort()
}

function patchPackageVariants(distributionDirectory: string, names: readonly string[]): ParsedVariant[] {
  const variants: ParsedVariant[] = []
  for (const name of names) {
    const patchPackage = resolveInstalledPackage(distributionDirectory, name)
    const declaration = requireObject(patchPackage.manifest.dshPatch, name + ' dshPatch')
    if (declaration.formatVersion !== FORMAT_VERSION) {
      throw new Error('unsupported dshPatch formatVersion in ' + name + ': ' + String(declaration.formatVersion))
    }
    if (!Array.isArray(declaration.variants) || declaration.variants.length === 0) {
      throw new Error(name + ' dshPatch.variants must be a non-empty array')
    }
    for (const [index, value] of declaration.variants.entries()) {
      variants.push(parseVariant(value, index, patchPackage))
    }
  }
  return variants
}

/**
 * Build patch variants from the distribution's `dshPlus.patchSet`.
 *
 * The patch files live inside the Plus package (`./patches/*.patch`), so every variant points at
 * the distribution itself as its patch package: `resolvePatchFile()` then resolves the declared
 * path inside the tarball, and `materializePatchFiles()` copies it into the profile's stable
 * patch directory. Unlike the retired `dshPatch` carrier packages, the source packages named in
 * `target.packages` are never resolved from the Plus tree -- they are the packages being patched.
 *
 * @param distribution - Installed Plus distribution package.
 */
function patchSetVariants(distribution: InstalledPackage): ParsedVariant[] {
  const patchSet = readPatchSet(distribution.directory, distribution.manifest)
  return [...patchSet.entries, ...patchSet.thirdPartyPatches].map((entry: PatchSetEntry): ParsedVariant => ({
    id: entry.id,
    dsh: entry.dsh,
    file: entry.file,
    patchPackage: distribution,
    target: entry.target.kind === 'npm'
      ? { kind: 'npm', name: entry.target.name, range: entry.target.range }
      : { kind: 'dsh-source', baseRevision: entry.target.baseRevision, packages: [...entry.target.packages] },
  }))
}

/** Exact semver pin carried directly, behind an `npm:` alias, or with pnpm's peer suffix. */
function pinnedVersionFromSpec(spec: string): string | undefined {
  const stripped = spec.replace(/\(.*$/u, '')
  const alias = /^(?:npm:)?(?:@[^/]+\/)?[^@]+@(.+)$/u.exec(stripped)
  const version = alias?.[1] ?? stripped
  return valid(version) === null ? undefined : version
}

/**
 * The registry package name and semver range a dependency specifier resolves.
 *
 * Unwraps an `npm:` alias and drops pnpm's peer suffix. Returns undefined for specifiers that
 * are not registry version ranges (such as `file:` or `workspace:`).
 *
 * @param name - dependency key when the specifier names no other package.
 * @param spec - profile dependency specifier.
 * @returns the package to query and the range it must satisfy.
 */
function registryRangeTarget(name: string, spec: string): { name: string; range: string } | undefined {
  const stripped = spec.replace(/\(.*$/u, '')
  const alias = /^(?:npm:)?((?:@[^/]+\/)?[^@]+)@(.+)$/u.exec(stripped)
  const range = alias?.[2] ?? stripped
  if (validRange(range) === null) return undefined
  return { name: alias?.[1] ?? name, range }
}

/**
 * Resolve a dependency range to the concrete registry version pnpm will install.
 *
 * Lockfile generation projects a profile and materializes its npm patches before pnpm resolves
 * the profile lockfile, so a range specifier has neither an installed manifest nor a lockfile
 * entry yet. Querying the same registry pnpm reads yields the concrete version that decides
 * whether a patch variant applies. Published versions are cached per package for one resolver.
 *
 * @param registry - npm registry URL to query.
 * @returns a resolver accepting a dependency key and specifier.
 */
function registryRangeResolver(registry: string): (name: string, spec: string) => string | undefined {
  const versions = new Map<string, readonly string[]>()
  return (name, spec) => {
    const target = registryRangeTarget(name, spec)
    if (target === undefined) return undefined
    let published = versions.get(target.name)
    if (published === undefined) {
      published = publishedVersions(target.name, registry).map(entry => entry.version)
      versions.set(target.name, published)
    }
    return maxSatisfying(published, target.range) ?? undefined
  }
}

/** Registry URL for lockfile-generation resolution: the one configured for pnpm/npm, else npmjs. */
function configuredRegistry(): string {
  const registry = process.env.npm_config_registry ?? process.env.PNPM_CONFIG_REGISTRY
  return registry !== undefined && registry !== '' ? registry : 'https://registry.npmjs.org'
}

/**
 * The exact version the shipped profile lockfile resolved for one importer dependency.
 *
 * The host-generated lockfile travels inside the distribution tarball and pins every range, so a
 * range dependency can be resolved exactly without an install pass. This is what lets the profile
 * compose its full manifest before a single frozen/offline install instead of pre-installing to
 * resolve ranges and then re-installing after composition.
 * @param profileDirectory - Profile root whose `pnpm-lock.yaml` carries the resolved importer.
 * @param name - Dependency name to resolve.
 * @returns The resolved exact version, or undefined when no lockfile or entry exists.
 */
function lockfileResolvedVersion(profileDirectory: string, name: string): string | undefined {
  const lockPath = resolve(profileDirectory, 'pnpm-lock.yaml')
  if (!existsSync(lockPath)) return undefined
  const document = parseDocument(readFileSync(lockPath, 'utf8'))
  const version = document.getIn(['importers', '.', 'dependencies', name, 'version'])
  if (typeof version !== 'string') return undefined
  return pinnedVersionFromSpec(version)
}

/**
 * Whether the profile's `pnpm-lock.yaml` importer agrees with its `package.json` dependencies.
 *
 * A profile manifest whose specifier differs from the lockfile importer (for example after
 * `dsh-plus plugin update` or a manual edit) needs a lockfile refresh before a frozen install.
 *
 * @param profileDirectory - Profile root holding `package.json` and `pnpm-lock.yaml`.
 * @returns true when both exist and every dependency specifier matches.
 */
export function profileLockfileMatchesManifest(profileDirectory: string): boolean {
  const manifestPath = resolve(profileDirectory, 'package.json')
  const lockPath = resolve(profileDirectory, 'pnpm-lock.yaml')
  if (!existsSync(manifestPath) || !existsSync(lockPath)) return false
  const manifest = readJsonObject(manifestPath, 'DSH profile manifest')
  const declared = manifest.dependencies
  if (declared === null || typeof declared !== 'object' || Array.isArray(declared)) return false
  const manifestDeps = declared as Record<string, unknown>
  const document = parseDocument(readFileSync(lockPath, 'utf8'))
  if (document.errors.length > 0) return false
  const parsed = document.toJS() as unknown
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return false
  const importers = (parsed as Record<string, unknown>).importers
  if (importers === null || typeof importers !== 'object' || Array.isArray(importers)) return false
  const root = (importers as Record<string, unknown>)['.']
  if (root === null || typeof root !== 'object' || Array.isArray(root)) return false
  const importerDeps = (root as Record<string, unknown>).dependencies
  const lockDeps = importerDeps !== null && typeof importerDeps === 'object' && !Array.isArray(importerDeps)
    ? importerDeps as Record<string, unknown>
    : {}
  const manifestNames = Object.keys(manifestDeps)
  if (manifestNames.length !== Object.keys(lockDeps).length) return false
  return manifestNames.every((name) => {
    const declaredSpec = manifestDeps[name]
    if (typeof declaredSpec !== 'string') return false
    const locked = lockDeps[name]
    return locked !== null && typeof locked === 'object' && !Array.isArray(locked)
      && (locked as Record<string, unknown>).specifier === declaredSpec
  })
}

/**
 * Refresh a profile lockfile whose importer no longer matches the profile manifest.
 *
 * @param profileDirectory - Profile root whose lockfile may be stale.
 */
function refreshStaleProfileLockfile(profileDirectory: string): void {
  if (!existsSync(resolve(profileDirectory, 'pnpm-lock.yaml'))) return
  if (profileLockfileMatchesManifest(profileDirectory)) return
  console.log('[dsh-plus] profile manifest differs from pnpm-lock.yaml; refreshing the profile lockfile')
  runPnpm(profileDirectory, ['install', '--lockfile-only'], 'pnpm install --lockfile-only in Plus profile')
}

function tryResolveTargetVersion(
  targetDirectory: string,
  profileDirectory: string,
  targetName: string,
  profileDependencySpecs: Readonly<Record<string, string>>,
  resolveRangeVersion?: (name: string, spec: string) => string | undefined,
): string | undefined {
  const manifestPath = resolve(targetDirectory, 'node_modules', targetName, 'package.json')
  if (existsSync(manifestPath)) {
    return resolveInstalledPackage(targetDirectory, targetName).version
  }
  if (targetDirectory === profileDirectory) {
    const spec = profileDependencySpecs[targetName]
    if (spec !== undefined) {
      return pinnedVersionFromSpec(spec)
        ?? lockfileResolvedVersion(profileDirectory, targetName)
        ?? resolveRangeVersion?.(targetName, spec)
    }
  }
  return undefined
}

function groupPatchVariants(variants: readonly ParsedVariant[]): Map<string, ParsedVariant[]> {
  const groups = new Map<string, ParsedVariant[]>()
  for (const variant of variants) {
    const entries = groups.get(variant.id) ?? []
    entries.push(variant)
    groups.set(variant.id, entries)
  }
  return groups
}

function validateDistributionHeader(distributionDirectory: string): {
  distributionName: string
  distributionVersion: string
  plus: Record<string, unknown>
  dshRange: string
  baseRevision: string
  profile: Record<string, unknown>
  dependencies: Record<string, unknown>
} {
  const distributionManifest = readJsonObject(resolve(distributionDirectory, 'package.json'), 'Plus distribution manifest')
  const distributionName = requireString(distributionManifest.name, 'Plus distribution name')
  const distributionVersion = requireVersion(distributionManifest.version, 'Plus distribution version')
  const plus = requireObject(distributionManifest.dshPlus, 'Plus distribution dshPlus')
  if (plus.formatVersion !== FORMAT_VERSION) {
    throw new Error('unsupported dshPlus formatVersion: ' + String(plus.formatVersion))
  }
  const compatibility = requireObject(plus.compatibility, 'dshPlus.compatibility')
  const dshRange = requireRange(compatibility.dsh, 'dshPlus.compatibility.dsh')
  const sourceBase = requireObject(plus.sourceBase, 'dshPlus.sourceBase')
  const baseRevision = requireString(sourceBase.revision, 'dshPlus.sourceBase.revision')
  const profile = requireObject(plus.profile, 'dshPlus.profile')
  const dependencies = requireObject(distributionManifest.dependencies, 'Plus distribution dependencies')
  return { distributionName, distributionVersion, plus, dshRange, baseRevision, profile, dependencies }
}

function validateDshCheckout(
  dshRoot: string,
  distributionName: string,
  distributionVersion: string,
  dshRange: string,
  baseRevision: string,
  skipBuild: boolean,
): { dshVersion: string; checkoutRevision: string } {
  const dshManifest = readJsonObject(resolve(dshRoot, 'package.json'), 'DSH source manifest')
  const dshVersion = requireVersion(dshManifest.version, 'DSH source version')
  if (!satisfies(dshVersion, dshRange, { includePrerelease: true })) {
    throw new Error(distributionName + '@' + distributionVersion + ' requires DSH ' + dshRange + ', found ' + dshVersion)
  }
  const checkoutRevision = requireSourceBase(dshRoot, baseRevision, skipBuild)
  return { dshVersion, checkoutRevision }
}

function preflightPendingSourcePatches(
  dshRoot: string,
  orderedGroups: ReadonlyArray<readonly [string, ParsedVariant[]]>,
  dshVersion: string,
  baseRevision: string,
): Map<string, ReturnType<typeof sourcePatchState>> {
  const sourceStates = new Map<string, ReturnType<typeof sourcePatchState>>()
  for (const [, groupVariants] of orderedGroups) {
    for (const variant of groupVariants) {
      if (variant.target.kind !== 'dsh-source'
        || variant.target.baseRevision !== baseRevision
        || !satisfies(dshVersion, variant.dsh, { includePrerelease: true })) continue
      const file = resolvePatchFile(variant.patchPackage.directory, variant.file)
      sourceStates.set(file.absoluteFile, sourcePatchState(dshRoot, file.absoluteFile))
    }
  }
  const pendingSourceFiles = [...sourceStates].flatMap(([file, state]) => state === 'pending' ? [file] : [])
  preflightSourcePatches(dshRoot, pendingSourceFiles)
  return sourceStates
}

// 先验证official source，再物化Plus声明的profile依赖，避免source不匹配时改动用户profile。
function prepareSelection(
  distributionDirectory: string,
  profileDirectory: string,
  dshRoot: string,
  skipBuild: boolean,
  editionId?: string,
  extraExcludes: readonly string[] = [],
): {
  lock: Record<string, unknown>
  patches: SelectedPatch[]
  bundles: string[]
  runtimePackages: RuntimePackage[]
  profileDependencies: RuntimePackage[]
  profileDependencySpecs: Record<string, string>
  allowBuilds: Record<string, boolean>
  omittedPackages: Record<string, string>
  officialPackages: OfficialWorkspacePackage[]
  needsProfileInstall: boolean
  sourceRevision: string
} {
  const {
    distributionName,
    distributionVersion,
    plus,
    dshRange,
    baseRevision,
    profile,
    dependencies,
  } = validateDistributionHeader(distributionDirectory)

  let bundles: string[]
  let profileDependencySpecs: Record<string, string>
  let allowBuilds: Record<string, boolean>
  let omittedPackages: Record<string, string> = {}
  let compatibilityExemptions: readonly string[]
  let selectedEdition: ProfileEdition | undefined
  if (plus.patchPackages === undefined) {
    const facts = readDistributionFacts(distributionDirectory)
    const projection = projectEdition(facts, editionId, extraExcludes)
    selectedEdition = editionId === undefined ? undefined : facts.editions[editionId]
    bundles = [...projection.bundles]
    profileDependencySpecs = { ...projection.dependencies }
    allowBuilds = { ...projection.allowBuilds }
    omittedPackages = { ...projection.omittedPackages }
    compatibilityExemptions = facts.compatibilityExemptions
  for (const entry of compatibilityExemptions) {
    const separator = entry.lastIndexOf('@')
    const name = entry.slice(0, separator)
    const version = entry.slice(separator + 1)
    if (facts.dependencies[name] !== version
      && facts.packageDependencies[name] !== version
      && facts.packageDependencies[name] !== '^' + version) {
      throw new Error('dshPlus.profile.compatibility names ' + entry + ', which dshPlus.profile.dependencies does not pin')
    }
  }
  } else {
    bundles = requireStringArray(profile.bundles, 'dshPlus.profile.bundles')
    const rawProfileDependencySpecs = requireObject(profile.dependencies, 'dshPlus.profile.dependencies')
    profileDependencySpecs = {}
    for (const [name, spec] of Object.entries(rawProfileDependencySpecs)) {
      profileDependencySpecs[name] = requireString(spec, 'dshPlus.profile.dependencies.' + name)
    }
    const rawAllowBuilds = requireObject(profile.allowBuilds, 'dshPlus.profile.allowBuilds')
    allowBuilds = {}
    for (const [name, allowed] of Object.entries(rawAllowBuilds)) {
      if (typeof allowed !== 'boolean') throw new Error('dshPlus.profile.allowBuilds.' + name + ' must be a boolean')
      allowBuilds[name] = allowed
    }
    compatibilityExemptions = profile.compatibility === undefined
      ? []
      : requireStringArray(profile.compatibility, 'dshPlus.profile.compatibility')
    for (const entry of compatibilityExemptions) {
      const separator = entry.lastIndexOf('@')
      const name = entry.slice(0, separator)
      const version = entry.slice(separator + 1)
      if (separator <= 0 || valid(version) === null) {
        throw new Error('dshPlus.profile.compatibility entry must be an exact package@version, got: ' + entry)
      }
      if (profileDependencySpecs[name] !== version) {
        throw new Error('dshPlus.profile.compatibility names ' + entry + ', which dshPlus.profile.dependencies does not pin')
      }
    }
  }

  const patchPackageNames = resolvePatchPackageNames(plus)
  const { dshVersion, checkoutRevision } = validateDshCheckout(
    dshRoot,
    distributionName,
    distributionVersion,
    dshRange,
    baseRevision,
    skipBuild,
  )
  const distributionManifest = readJsonObject(resolve(distributionDirectory, 'package.json'), 'Plus distribution manifest')
  const variants = plus.patchPackages === undefined
    ? patchSetVariants({
      name: distributionName,
      version: distributionVersion,
      directory: distributionDirectory,
      manifest: distributionManifest,
    })
    : patchPackageVariants(distributionDirectory, patchPackageNames)
  const orderedGroups = [...groupPatchVariants(variants)].sort(([left], [right]) => left.localeCompare(right))
  const sourceStates = skipBuild
    ? new Map<string, ReturnType<typeof sourcePatchState>>()
    : preflightPendingSourcePatches(dshRoot, orderedGroups, dshVersion, baseRevision)

  const officialPackages = listOfficialWorkspacePackages(dshRoot)
  const officialNames = new Set(officialPackages.map(entry => entry.name))
  const requirementsChanged = writeProfileRequirements(
    profileDirectory,
    profileDependencySpecs,
    allowBuilds,
    omittedPackages,
    officialNames,
    distributionDirectory,
  )
  writeProfileCompatibility(profileDirectory, compatibilityExemptions, dshVersion)
  seedEditionAuthenticationToken(profileDirectory, selectedEdition)

  const runtimeDependencySpecs = Object.entries(dependencies)
    .filter(([name]) => !patchPackageNames.includes(name)
      && !name.startsWith('@deepseek-ai/')
      && profileDependencySpecs[name] === undefined)
    .map(([name, raw]) => [name, requireString(raw, 'distribution.dependencies.' + name)] as const)
  const runtimeDependencySpecMap: Record<string, string> = Object.fromEntries(runtimeDependencySpecs)

  // Compose the full manifest (runtime deps + bundles) BEFORE any install so the install sees the
  // final graph. Versions resolve from disk, an exact pin, or the shipped lockfile; a range none of
  // these resolves falls back to its raw spec so the single install pass resolves it. This removes
  // the second profile install: composition used to run after a preinstall and change the manifest.
  const tolerantVersion = (name: string, spec: string, searchDir: string): string =>
    (existsSync(resolve(searchDir, 'node_modules', name, 'package.json'))
      ? resolveInstalledPackage(searchDir, name).version
      : undefined)
    ?? pinnedVersionFromSpec(spec)
    ?? lockfileResolvedVersion(profileDirectory, name)
    ?? spec
  const runtimePackagesPre = [
    ...runtimeDependencySpecs.map(([name, spec]) => ({ name, version: tolerantVersion(name, spec, distributionDirectory) })),
    ...Object.keys(profileDependencySpecs).sort().map(name => ({ name, version: tolerantVersion(name, profileDependencySpecs[name] ?? '', profileDirectory) })),
  ].sort((left, right) => left.name.localeCompare(right.name))
  const compositionChanged = writeProfileComposition(
    profileDirectory,
    bundles,
    runtimePackagesPre,
    { ...runtimeDependencySpecMap, ...profileDependencySpecs },
  )
  const lockfileStale = existsSync(resolve(profileDirectory, 'pnpm-lock.yaml'))
    && !profileLockfileMatchesManifest(profileDirectory)

  // Only pre-install before patch selection when an npm patch target or distribution dependency
  // lacks an exact pin and is not yet present on disk; pinned plugins resolve in a single install pass.
  const canResolveWithoutPreinstall = [
    ...Object.entries(profileDependencySpecs),
    ...runtimeDependencySpecs,
  ].every(([name, spec]) =>
    existsSync(resolve(profileDirectory, 'node_modules', name, 'package.json'))
    || existsSync(resolve(distributionDirectory, 'node_modules', name, 'package.json'))
    || existsSync(resolve(distributionDirectory, '..', '..', name, 'package.json'))
    || pinnedVersionFromSpec(spec) !== undefined
    || lockfileResolvedVersion(profileDirectory, name) !== undefined,
  ) && orderedGroups.every(([, groupVariants]) =>
    groupVariants.every((variant) => {
      if (variant.target.kind !== 'npm' || !satisfies(dshVersion, variant.dsh, { includePrerelease: true })) return true
      const targetDirectory = variant.target.name in profileDependencySpecs ? profileDirectory : distributionDirectory
      return tryResolveTargetVersion(targetDirectory, profileDirectory, variant.target.name, profileDependencySpecs) !== undefined
    }),
  )
  const missingInstalled = Object.keys(profileDependencySpecs).some(name =>
    !existsSync(resolve(profileDirectory, 'node_modules', name, 'package.json')),
  ) || !existsSync(resolve(profileDirectory, 'node_modules', '@sparkelf/dsh-plus', 'package.json'))
  let ranPreinstall = false
  if (!canResolveWithoutPreinstall) {
    repointProfilePacks(profileDirectory)
    refreshStaleProfileLockfile(profileDirectory)
    const installArgs = profileInstallArgs(profileDirectory)
    if (installArgs.includes('--frozen-lockfile')) {
      runPnpm(profileDirectory, ['fetch', '--config.node-linker=isolated', '--config.minimumReleaseAge=0'], 'pnpm fetch Plus profile store')
    }
    runPnpm(profileDirectory, installArgs, 'pnpm install Plus profile dependencies')
    ranPreinstall = true
  }

  const profileDependencies = Object.keys(profileDependencySpecs).sort().map((name) => {
    const installedPath = resolve(profileDirectory, 'node_modules', name, 'package.json')
    const spec = profileDependencySpecs[name] ?? ''
    const version = existsSync(installedPath)
      ? resolveInstalledPackage(profileDirectory, name).version
      : (pinnedVersionFromSpec(spec)
        ?? lockfileResolvedVersion(profileDirectory, name)
        ?? (existsSync(resolve(distributionDirectory, 'node_modules', name, 'package.json'))
          || existsSync(resolve(distributionDirectory, '..', '..', name, 'package.json'))
          ? resolveInstalledPackage(distributionDirectory, name).version
          : resolveInstalledPackage(profileDirectory, name).version))
    return { name, version }
  })
  const runtimePackages = [
    ...Object.keys(dependencies).filter(name => !patchPackageNames.includes(name)
      && !name.startsWith('@deepseek-ai/')
      && profileDependencySpecs[name] === undefined).sort().map((name) => {
      const version = existsSync(resolve(distributionDirectory, 'node_modules', name, 'package.json'))
        || existsSync(resolve(distributionDirectory, '..', '..', name, 'package.json'))
        ? resolveInstalledPackage(distributionDirectory, name).version
        : (pinnedVersionFromSpec(requireString(dependencies[name], 'distribution.dependencies.' + name))
          ?? lockfileResolvedVersion(profileDirectory, name)
          ?? resolveInstalledPackage(distributionDirectory, name).version)
      return { name, version }
    }),
    ...profileDependencies,
  ].sort((left, right) => left.name.localeCompare(right.name))

  const selected: SelectedPatch[] = []
  // 每个patch id必须在当前DSH、official base与installed npm graph上唯一命中，不能fallback到第二variant。
  for (const [id, groupVariants] of orderedGroups) {
    const candidates = groupVariants.flatMap((variant): SelectedPatch[] => {
      if (!satisfies(dshVersion, variant.dsh, { includePrerelease: true })) return []
      if (variant.target.kind === 'dsh-source') {
        const file = resolvePatchFile(variant.patchPackage.directory, variant.file)
        if (variant.target.baseRevision !== baseRevision) return []
        return [{
          id,
          patchPackage: { name: variant.patchPackage.name, version: variant.patchPackage.version },
          file: file.relativeFile,
          absoluteFile: file.absoluteFile,
          target: { kind: 'dsh-source', baseRevision, packages: [...variant.target.packages] },
          alreadyApplied: skipBuild || sourceStates.get(file.absoluteFile) === 'applied',
        }]
      }
      const npm = selectNpmPatchVariant(id, variant, dshVersion, profileDirectory, distributionDirectory, profileDependencySpecs)
      return npm === undefined ? [] : [npm]
    })
    const [candidate] = candidates
    if (candidate === undefined) throw new Error('no compatible patch variant for ' + id + ' on DSH ' + dshVersion)
    if (candidates.length > 1) throw new Error('multiple compatible patch variants for ' + id + ' on DSH ' + dshVersion)
    selected.push(candidate)
  }

  const lockPatches = selected.map((patch) => {
    if ('alreadyApplied' in patch) {
      const { absoluteFile: _absoluteFile, alreadyApplied: _alreadyApplied, ...locked } = patch
      return locked
    }
    const { absoluteFile: _absoluteFile, ...locked } = patch
    return locked
  })
  return {
    patches: selected,
    bundles,
    runtimePackages,
    profileDependencies,
    profileDependencySpecs,
    allowBuilds,
    omittedPackages,
    officialPackages,
    needsProfileInstall: !ranPreinstall && (requirementsChanged || missingInstalled || compositionChanged || lockfileStale),
    sourceRevision: checkoutRevision,
    lock: {
      formatVersion: FORMAT_VERSION,
      distribution: { name: distributionName, version: distributionVersion },
      dsh: { version: dshVersion, baseRevision, checkoutRevision },
      runtimePackages,
      patches: lockPatches,
    },
  }
}

/** 保留每个独立payload，并为同一npm目标生成pnpm可消费的唯一组合patch。 */
/**
 * Select one npm patch variant for the profile's package graph, or undefined when it does not
 * apply to this DSH version or resolved target version. Shared by `apply` selection and the
 * lockfile-generation materialization so both record the same npm patches.
 *
 * @param id - patch entry id.
 * @param variant - parsed patch variant whose target is an npm package.
 * @param dshVersion - runtime DSH version the patch must satisfy.
 * @param profileDirectory - profile root whose dependencies resolve the target version.
 * @param distributionDirectory - installed Plus distribution directory.
 * @param profileDependencySpecs - profile dependency specifiers keyed by package name.
 * @returns the selected npm patch, or undefined when the variant does not apply.
 */
function selectNpmPatchVariant(
  id: string,
  variant: ParsedVariant,
  dshVersion: string,
  profileDirectory: string,
  distributionDirectory: string,
  profileDependencySpecs: Readonly<Record<string, string>>,
  resolveRangeVersion?: (name: string, spec: string) => string | undefined,
): SelectedNpmPatch | undefined {
  if (variant.target.kind !== 'npm') return undefined
  if (!satisfies(dshVersion, variant.dsh, { includePrerelease: true })) return undefined
  const file = resolvePatchFile(variant.patchPackage.directory, variant.file)
  const targetDirectory = variant.target.name in profileDependencySpecs ? profileDirectory : distributionDirectory
  let targetVersion = tryResolveTargetVersion(
    targetDirectory,
    profileDirectory,
    variant.target.name,
    profileDependencySpecs,
    resolveRangeVersion,
  )
  if (targetVersion === undefined) {
    try {
      targetVersion = resolveInstalledPackage(targetDirectory, variant.target.name).version
    } catch (error) {
      const spec = profileDependencySpecs[variant.target.name]
      if (spec === undefined) throw error
      throw new Error(
        'cannot resolve a concrete version for npm patch target ' + variant.target.name
        + ' from profile spec ' + spec + ': no installed manifest, lockfile entry, or matching registry version was found',
        { cause: error },
      )
    }
  }
  if (!satisfies(targetVersion, variant.target.range, { includePrerelease: true })) return undefined
  return {
    id,
    patchPackage: { name: variant.patchPackage.name, version: variant.patchPackage.version },
    file: file.relativeFile,
    absoluteFile: file.absoluteFile,
    target: { kind: 'npm', name: variant.target.name, version: targetVersion },
  }
}

/**
 * Materialize the distribution's npm patches into a profile exactly as `apply` does, so a lockfile
 * generated against this profile records the same `patchedDependencies` a frozen consumer install
 * requires. Without this the shipped lockfile omits `patchedDependencies` and every frozen install
 * refuses with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`.
 *
 * @param profileDirectory - profile root whose `pnpm-workspace.yaml` and patch directory are written.
 * @param distributionDirectory - installed Plus distribution declaring `thirdPartyPatches`.
 * @param dshVersion - runtime DSH version selecting the applicable patches.
 * @param profileDependencySpecs - profile dependency specifiers resolving each npm target version.
 * @param resolveRangeVersion - resolves a profile dependency range to the concrete version it
 *   installs; defaults to querying the configured npm registry.
 * @returns whether the profile workspace configuration changed.
 */
export function materializeProfileNpmPatches(
  profileDirectory: string,
  distributionDirectory: string,
  dshVersion: string,
  profileDependencySpecs: Readonly<Record<string, string>>,
  resolveRangeVersion: (name: string, spec: string) => string | undefined = registryRangeResolver(configuredRegistry()),
): boolean {
  const distributionManifest = readJsonObject(resolve(distributionDirectory, 'package.json'), 'Plus distribution manifest')
  const distributionName = requireString(distributionManifest.name, 'Plus distribution name')
  const distribution = resolveInstalledPackage(distributionDirectory, distributionName)
  const orderedGroups = [...groupPatchVariants(patchSetVariants(distribution))].sort(([left], [right]) => left.localeCompare(right))
  const selected: SelectedNpmPatch[] = []
  for (const [id, groupVariants] of orderedGroups) {
    const candidates = groupVariants.flatMap((variant): SelectedNpmPatch[] => {
      const npm = selectNpmPatchVariant(
        id,
        variant,
        dshVersion,
        profileDirectory,
        distributionDirectory,
        profileDependencySpecs,
        resolveRangeVersion,
      )
      return npm === undefined ? [] : [npm]
    })
    const [candidate] = candidates
    if (candidate === undefined) continue
    if (candidates.length > 1) throw new Error('multiple compatible patch variants for ' + id + ' on DSH ' + dshVersion)
    selected.push(candidate)
  }
  const materialized = materializePatchFiles(profileDirectory, selected)
  const workspace = profilePatchConfiguration(profileDirectory, materialized.npmPatchFiles)
  if (workspace.changed) writeFileSync(resolve(profileDirectory, 'pnpm-workspace.yaml'), workspace.text)
  return workspace.changed
}

function materializePatchFiles(profileDirectory: string, patches: readonly SelectedPatch[]): MaterializedPatches {
  const root = resolve(profileDirectory, '.dsh-plus', 'patches')
  rmSync(root, { recursive: true, force: true })
  const stablePatches = patches.map((patch) => {
    const destination = resolve(root, patch.patchPackage.name, patch.patchPackage.version, patch.file)
    mkdirSync(dirname(destination), { recursive: true })
    copyFileSync(patch.absoluteFile, destination)
    return { ...patch, absoluteFile: destination }
  })
  const npmGroups = new Map<string, [SelectedNpmPatch, ...SelectedNpmPatch[]]>()
  for (const patch of stablePatches) {
    if (!isSelectedNpmPatch(patch)) continue
    const key = patch.target.name + '@' + patch.target.version
    const group = npmGroups.get(key)
    if (group === undefined) npmGroups.set(key, [patch])
    else group.push(patch)
  }
  const npmPatchFiles = new Map<string, string>()
  for (const [key, group] of npmGroups) {
    const first = group[0]
    if (group.length === 1) {
      npmPatchFiles.set(key, first.absoluteFile)
      continue
    }
    // 成员或版本变化必须改变workspace路径，使pnpm重新应用新的组合payload。
    const members = group.map(patch => encodeURIComponent(patch.id + '@' + patch.patchPackage.version)).join('+')
    const destination = resolve(root, 'combined', encodeURIComponent(key), members + '.patch')
    mkdirSync(dirname(destination), { recursive: true })
    const contents = group.map((patch) => {
      const content = readFileSync(patch.absoluteFile, 'utf8')
      return content.endsWith('\n') ? content : content + '\n'
    }).join('')
    writeFileSync(destination, contents)
    npmPatchFiles.set(key, destination)
  }
  return { patches: stablePatches, npmPatchFiles }
}

function profilePatchConfiguration(
  profileDirectory: string,
  npmPatchFiles: ReadonlyMap<string, string>,
): { text: string; changed: boolean } {
  const path = resolve(profileDirectory, 'pnpm-workspace.yaml')
  const document = parseDocument(readFileSync(path, 'utf8'))
  const [documentError] = document.errors
  if (documentError !== undefined) throw new Error('Plus profile workspace is not valid YAML', { cause: documentError })
  let changed = false
  const desiredKeys = new Set(npmPatchFiles.keys())
  const workspace = requireObject(document.toJS() as unknown, 'Plus profile workspace')
  const configured = workspace.patchedDependencies === undefined
    ? {}
    : requireObject(workspace.patchedDependencies, 'Plus profile patchedDependencies')
  for (const [key, value] of Object.entries(configured)) {
    if (typeof value === 'string' && value.startsWith('.dsh-plus/patches/') && !desiredKeys.has(key)) {
      document.deleteIn(['patchedDependencies', key])
      changed = true
    }
  }
  for (const [key, file] of npmPatchFiles) {
    const value = relative(profileDirectory, file).replaceAll('\\', '/')
    const current = document.getIn(['patchedDependencies', key])
    if (current !== undefined && current !== value
      && (typeof current !== 'string' || !current.startsWith('.dsh-plus/patches/'))) {
      throw new Error('profile patchedDependencies.' + key + ' is already owned by another payload')
    }
    if (current === value) continue
    document.setIn(['patchedDependencies', key], value)
    changed = true
  }
  return { text: String(document), changed }
}

// 用户显式执行apply后，这里一次性写入profile root依赖与唯一native build许可，并清理旧版官方npm重定向。
function writeProfileRequirements(
  profileDirectory: string,
  dependencySpecs: Readonly<Record<string, string>>,
  allowBuilds: Readonly<Record<string, boolean>>,
  omittedPackages: Readonly<Record<string, string>>,
  officialNames: ReadonlySet<string>,
  distributionDirectory: string,
): boolean {
  const manifestPath = resolve(profileDirectory, 'package.json')
  const manifest = readJsonObject(manifestPath, 'DSH profile manifest')
  const dependencies = requireObject(manifest.dependencies, 'DSH profile dependencies')
  let manifestChanged = false
  for (const name of Object.keys(dependencies)) {
    if (name.startsWith('@deepseek-ai/')) {
      delete dependencies[name]
      manifestChanged = true
    }
  }
  if (dropLegacySidebarAlias(dependencies, dependencySpecs)) manifestChanged = true
  // The profile declares the distribution itself as a dependency so pnpm installs the carrier.
  // staleDistributionDependencies also sees the carrier in the bundle list; keep the distribution
  // self-pin alongside the projected plugin dependencies, matching ensureProfile's owned set.
  const distributionName = readDistributionFacts(distributionDirectory).name
  const keepDependencies = new Set([distributionName, ...Object.keys(dependencySpecs)])
  for (const name of staleDistributionDependencies(distributionDirectory, keepDependencies)) {
    if (dependencies[name] !== undefined) {
      delete dependencies[name]
      manifestChanged = true
    }
  }
  for (const [name, spec] of Object.entries(dependencySpecs)) {
    // The profile owns plugin specifiers after creation: the edition supplies the baseline only,
    // so a specifier written by `dsh-plus plugin update` survives apply.
    if (dependencies[name] !== undefined) continue
    dependencies[name] = spec
    manifestChanged = true
  }
  const workspacePath = resolve(profileDirectory, 'pnpm-workspace.yaml')
  const document = parseDocument(readFileSync(workspacePath, 'utf8'))
  const [documentError] = document.errors
  if (documentError !== undefined) throw new Error('Plus profile workspace is not valid YAML', { cause: documentError })
  let workspaceChanged = false
  const autoInstallPeers = document.get('autoInstallPeers')
  if (autoInstallPeers !== undefined && autoInstallPeers !== false) {
    throw new Error('profile autoInstallPeers must be false because official peers come from the selected DSH source')
  }
  if (autoInstallPeers === undefined) {
    document.set('autoInstallPeers', false)
    workspaceChanged = true
  }
  const managedFileAsset = (value: string): boolean => value.startsWith('file:')
    && (/[\\/]\.dsh[\\/]releases[\\/]plus[\\/].*[\\/]packages[\\/]/u.test(value)
      || /[\\/]\.dsh-plus[\\/]packages[\\/]/u.test(value))
  const retiredOverrides = new Set([
    '@huanlin/dsh-plugin-better-sidebar-plugin-office',
    '@sparkelf/dsh-office-viewer-fonts',
    'dsh-better-sidebar',
    'dsh-video-preview',
  ])
  const workspace = requireObject(document.toJS() as unknown, 'Plus profile workspace')
  const configuredOverrides = workspace.overrides === undefined ? {} : requireObject(workspace.overrides, 'Plus profile overrides')
  for (const [name, value] of Object.entries(configuredOverrides)) {
    if (retiredOverrides.has(name)
      || (name.startsWith('@deepseek-ai/') && omittedPackages[name] === undefined)
      || (typeof value === 'string' && managedFileAsset(value))) {
      document.deleteIn(['overrides', name])
      workspaceChanged = true
    }
  }
  for (const [name, spec] of Object.entries(omittedPackages)) {
    if (document.getIn(['overrides', name]) !== spec) {
      document.setIn(['overrides', name], spec)
      workspaceChanged = true
    }
  }
  for (const [name, allowed] of Object.entries(allowBuilds)) {
    const current = document.getIn(['allowBuilds', name])
    if (current !== undefined && current !== allowed) {
      throw new Error('profile allowBuilds.' + name + ' is configured as ' + JSON.stringify(current) + ', expected ' + String(allowed))
    }
    if (current === undefined) {
      document.setIn(['allowBuilds', name], allowed)
      workspaceChanged = true
    }
  }
  if (manifestChanged) {
    manifest.dependencies = dependencies
    writeFileSync(manifestPath, JSON.stringify(manifest, undefined, 2) + '\n')
  }
  if (workspaceChanged) writeFileSync(workspacePath, String(document))
  const pnpmfileChanged = writeProfilePnpmfile(profileDirectory, officialNames)
  return manifestChanged || workspaceChanged || pnpmfileChanged
}

function writeProfileComposition(
  profileDirectory: string,
  bundles: readonly string[],
  runtimePackages: readonly RuntimePackage[],
  profileDependencySpecs: Readonly<Record<string, string>>,
): boolean {
  const path = resolve(profileDirectory, 'package.json')
  const manifest = readJsonObject(path, 'DSH profile manifest')
  const dependencies = requireObject(manifest.dependencies, 'DSH profile dependencies')
  let changed = false
  for (const runtimePackage of runtimePackages) {
    // The profile owns a dependency specifier it already declares: the edition supplies the
    // baseline only, and `dsh-plus plugin update` changes one specifier without a new release.
    if (dependencies[runtimePackage.name] === undefined) {
      dependencies[runtimePackage.name] = profileDependencySpecs[runtimePackage.name] ?? runtimePackage.version
      changed = true
    }
  }
  const dsh = manifest.dsh === undefined ? {} : requireObject(manifest.dsh, 'DSH profile dsh')
  const profile = dsh.profile === undefined ? {} : requireObject(dsh.profile, 'DSH profile dsh.profile')
  if (JSON.stringify(profile.bundles) !== JSON.stringify(bundles)) changed = true
  manifest.dependencies = dependencies
  manifest.dsh = { ...dsh, profile: { ...profile, bundles: [...bundles] } }
  if (changed) writeFileSync(path, JSON.stringify(manifest, undefined, 2) + '\n')
  return changed
}

/**
 * Install arguments for the Plus profile tree, decided by the profile lockfile's presence.
 *
 * A profile `pnpm-lock.yaml` (host-generated, or shipped inside the distribution tarball) pins the
 * exact edition graph, so the install must be frozen and offline and cannot silently re-resolve.
 * pnpm 11 ignores the `npm_config_*` spelling, and a CLI `--no-frozen-lockfile` overrides
 * `PNPM_CONFIG_FROZEN_LOCKFILE`, so the flags travel on the CLI rather than through the environment.
 * Without a lockfile the install resolves online (the prior behavior) and says so.
 *
 * @param profileDirectory - Profile root whose `pnpm-lock.yaml` decides the mode.
 * @returns `install` plus frozen/offline flags when a lockfile exists, else `--no-frozen-lockfile`.
 */
export function profileInstallArgs(profileDirectory: string): string[] {
  if (existsSync(resolve(profileDirectory, 'pnpm-lock.yaml'))) {
    return ['install', '--frozen-lockfile', '--offline']
  }
  console.warn('[dsh-plus] profile has no pnpm-lock.yaml; installing online without a frozen lockfile')
  return ['install', '--no-frozen-lockfile']
}

/**
 * Repoint unpublished candidate packages at local packs before a profile install resolves them.
 *
 * The apply path installs the profile here (not through `installProfilePackages`), so it shares the
 * same `DSH_PLUS_PACKS_DIR` repoint the registry install path uses: the carrier launcher pin and any
 * version-matched candidate dependency resolve from the local tarballs instead of failing
 * `NO_MATCHING_VERSION` on an unpublished version. No-op when the env var is unset.
 *
 * @param profileDirectory - profile whose candidate declarations are repointed before install.
 */
function repointProfilePacks(profileDirectory: string): void {
  const packsDir = process.env.DSH_PLUS_PACKS_DIR
  if (packsDir !== undefined && packsDir !== '') repointCandidatesToPacks(profileDirectory, packsDir)
}

function runPnpm(profileDirectory: string, args: readonly string[], label: string): void {
  const result = spawnSync('pnpm', args, { cwd: profileDirectory, stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) throw new Error(label + ' failed with exit code ' + String(result.status))
}

function pendingSourcePatchFiles(patches: readonly SelectedPatch[]): string[] {
  return patches.flatMap(patch => 'alreadyApplied' in patch && !patch.alreadyApplied
    ? [patch.absoluteFile]
    : [])
}

/**
 * Digest of the source half of a patch selection.
 *
 * The row set matches `scripts/apply-plus-preflight.sh`: one row per selected `dsh-source`
 * patch with its id, distribution-relative file, base revision, and payload bytes, sorted by
 * id. Hashing the sorted JSON keeps the digest independent of selection order.
 *
 * @param patches - Selected patches, after or before materialization; payload bytes are equal.
 * @returns Lowercase hex SHA-256 of the canonical row list.
 */
export function sourcePatchsetDigest(patches: readonly SelectedPatch[]): string {
  const rows = patches
    .filter((patch): patch is SelectedSourcePatch => patch.target.kind === 'dsh-source')
    .map(patch => ({
      id: patch.id,
      file: patch.file,
      baseRevision: patch.target.baseRevision,
      sha256: createHash('sha256').update(readFileSync(patch.absoluteFile)).digest('hex'),
    }))
    .sort((left, right) => left.id.localeCompare(right.id))
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex')
}

/**
 * Write the build marker after `build:official` succeeds.
 * @param dshRoot - Built official checkout.
 * @param sourceRevision - Its `git rev-parse HEAD`, already checked against the distribution.
 * @param patches - Selected patches whose source half the build now contains.
 * @returns Absolute marker path.
 */
export function writeBuildMarker(
  dshRoot: string,
  sourceRevision: string,
  patches: readonly SelectedPatch[],
): string {
  const path = resolve(dshRoot, BUILD_MARKER)
  const marker: BuildMarker = {
    sourceRevision,
    patchsetDigest: sourcePatchsetDigest(patches),
    builtAt: new Date().toISOString(),
  }
  const temporary = path + '.tmp'
  writeFileSync(temporary, JSON.stringify(marker, undefined, 2) + '\n')
  renameSync(temporary, path)
  return path
}

/**
 * Refuse `--skip-build` unless the checkout still carries the exact prebuilt result.
 *
 * Four facts have to agree: every selected source patch is already applied, the marker
 * belongs to the checkout revision, the marker's digest covers the same patch bytes the
 * distribution selects now, and the build entry points exist. Skipping any one of them
 * would ship stale `lib/` output under a patch set that no longer matches it.
 *
 * When the source phase pruned `.git`, the marker is the only revision record left; the caller
 * passes the revision it already resolved from that marker and the distribution base.
 *
 * @param dshRoot - Official checkout the profile links into.
 * @param patches - Selected patches, materialized into the profile.
 * @param pendingFiles - Selected source patch payloads git still reports as unapplied.
 * @param expectedRevision - Revision `prepareSelection` verified against the official base.
 */
export function assertPrebuiltSource(
  dshRoot: string,
  patches: readonly SelectedPatch[],
  pendingFiles: readonly string[],
  expectedRevision?: string,
): void {
  if (pendingFiles.length > 0) {
    throw new Error(
      '--skip-build requires every selected source patch to be applied already; '
      + String(pendingFiles.length) + ' still pending',
    )
  }
  const marker = readBuildMarker(dshRoot)
  if (marker === undefined) {
    throw new Error('--skip-build needs ' + resolve(dshRoot, BUILD_MARKER) + ' from an earlier full apply')
  }
  const gitRevision = existsSync(resolve(dshRoot, '.git'))
    ? requireString(git(dshRoot, ['rev-parse', 'HEAD']), 'built source revision')
    : expectedRevision
  if (gitRevision === undefined) {
    throw new Error('--skip-build needs the checkout revision and ' + resolve(dshRoot, '.git') + ' is absent')
  }
  if (marker.sourceRevision !== gitRevision) {
    throw new Error('--skip-build marker revision ' + marker.sourceRevision
      + ' differs from checkout ' + gitRevision)
  }
  const digest = sourcePatchsetDigest(patches)
  if (marker.patchsetDigest !== digest) {
    throw new Error('--skip-build patch set differs from the prebuilt marker')
  }
  const entries = [
    resolve(dshRoot, 'apps/cli/lib/bin.js'),
    resolve(dshRoot, 'packages/client/ui-chat/lib/client.js'),
  ]
  const missing = entries.filter(entry => !existsSync(entry))
  if (missing.length > 0) {
    throw new Error('--skip-build prebuilt entry points are missing: ' + missing.join(', '))
  }
  console.log('[dsh-plus] skip-build verified ' + resolve(dshRoot, BUILD_MARKER) + ' (' + digest + ')')
}

const MANIFEST_DIFF_HEADER = /^diff --git a\/(?:.*\/)?(?:package\.json|pnpm-workspace\.yaml|pnpm-lock\.yaml|npm-shrinkwrap\.json) b\//mu

/**
 * Whether a unified diff modifies any package manifest, workspace config, or lockfile.
 *
 * When official `node_modules` already exist (as after `source-deps` in the workspace image)
 * and none of the newly applied source patches alters a manifest or workspace config, re-running
 * `pnpm install --no-frozen-lockfile` across the monorepo adds no new edges and is skipped.
 *
 * @param patchContent - UTF-8 text of a `dsh-source` patch payload.
 * @returns `true` when the patch touches a manifest, workspace yaml, or lockfile.
 */
export function patchTouchesManifest(patchContent: string): boolean {
  return MANIFEST_DIFF_HEADER.test(patchContent)
}

/**
 * Official packages the given source patches touch.
 *
 * Each patchSet entry names the packages it modifies; the union is the impact scope a
 * scoped rebuild would cover. Empty means the patch set declares no package (root or
 * documentation patches).
 *
 * @param patches - selected source patches.
 * @returns sorted unique package names.
 */
export function patchAffectedPackages(patches: readonly SelectedSourcePatch[]): string[] {
  const names = new Set<string>()
  for (const patch of patches) for (const name of patch.target.packages) names.add(name)
  return [...names].sort()
}

function applySourcePatchesAndBuild(
  dshRoot: string,
  patches: readonly SelectedPatch[],
  sourceRevision: string,
): void {
  const sourceFiles = pendingSourcePatchFiles(patches)
  // Docker/overlay copy会使内容未变的文件stat失效；先刷新clean index项，脏文件仍由git apply判冲突。
  if (sourceFiles.length > 0) git(dshRoot, ['update-index', '--refresh'], true)
  for (const file of sourceFiles) git(dshRoot, ['apply', '--3way', file])
  const affected = patchAffectedPackages(patches.filter(isSelectedSourcePatch))
  if (affected.length > 0) console.log('[dsh-plus] patch affected packages: ' + affected.join(', '))
  if (patches.some(patch => patch.target.kind === 'dsh-source')) {
    const manifestTouched = sourceFiles.some(file => patchTouchesManifest(readFileSync(file, 'utf8')))
    if (!existsSync(resolve(dshRoot, 'node_modules')) || manifestTouched) {
      runPnpm(dshRoot, ['install', '--no-frozen-lockfile'], 'pnpm install after source patches')
    }
    runPnpm(dshRoot, ['run', 'build:official'], 'official DSH build after source patches')
    const marker = writeBuildMarker(dshRoot, sourceRevision, patches)
    console.log('[dsh-plus] wrote build marker ' + marker)
  }
}

function applySelectedPatches(
  profileDirectory: string,
  dshRoot: string,
  patches: readonly SelectedPatch[],
  profileChanged: boolean,
  skipBuild: boolean,
  sourceRevision: string,
): void {
  const materialized = materializePatchFiles(profileDirectory, patches)
  const workspacePath = resolve(profileDirectory, 'pnpm-workspace.yaml')
  const workspace = profilePatchConfiguration(profileDirectory, materialized.npmPatchFiles)
  if (workspace.changed) writeFileSync(workspacePath, workspace.text)
  if (profileChanged || workspace.changed) {
    repointProfilePacks(profileDirectory)
    refreshStaleProfileLockfile(profileDirectory)
    const installArgs = profileInstallArgs(profileDirectory)
    // A frozen/offline install reads the store, so populate it first. The fetch must run after the
    // npm patches are materialized: the shipped lockfile records patchedDependencies, and pnpm
    // refuses the fetch when the patch payload they name is not yet on disk.
    if (installArgs.includes('--frozen-lockfile')) {
      // Fetch under the isolated linker: a hoisted fetch applies patches while laying out
      // node_modules and chdirs into a package directory that does not exist yet (ENOENT). The
      // isolated fetch only fills the content-addressable store; the hoisted frozen install then
      // links from that store and applies the patches in its own layout pass.
      runPnpm(profileDirectory, ['fetch', '--config.node-linker=isolated', '--config.minimumReleaseAge=0'], 'pnpm fetch Plus profile store')
    }
    runPnpm(profileDirectory, installArgs, 'pnpm install in Plus profile')
  }
  const sourceFiles = pendingSourcePatchFiles(materialized.patches)
  if (skipBuild) {
    // The source build belongs to the earlier phase. Applying a still-pending patch here or
    // reinstalling the source tree would leave the marker describing different bytes than the
    // `lib/` output the profile links, so both are refused instead of silently recomputed.
    assertPrebuiltSource(dshRoot, materialized.patches, sourceFiles, sourceRevision)
    return
  }
  applySourcePatchesAndBuild(dshRoot, materialized.patches, sourceRevision)
}

// The profile's official scope unions the CLI's installed tree with the source workspace roster.
function officialPackageRoot(dshRoot: string): string {
  return resolve(dshRoot, 'apps', 'cli')
}

/**
 * Parse pnpm's workspace roster into exact official package directories.
 * @param dshRoot - exact official DSH checkout root.
 * @param stdout - JSON emitted by `pnpm -r list --json --depth -1`.
 * @returns sorted official package names and directories inside the checkout.
 */
export function parseOfficialWorkspacePackages(dshRoot: string, stdout: string): OfficialWorkspacePackage[] {
  const parsed: unknown = JSON.parse(stdout)
  if (!Array.isArray(parsed)) throw new Error('pnpm workspace package list must be an array')
  const packages = new Map<string, string>()
  for (const [index, value] of parsed.entries()) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('pnpm workspace package list[' + String(index) + '] must be an object')
    }
    const entry = value as Record<string, unknown>
    if (typeof entry.name !== 'string' || !entry.name.startsWith('@deepseek-ai/')) continue
    const localName = entry.name.slice('@deepseek-ai/'.length)
    if (localName === '' || localName.includes('/')) {
      throw new Error('unsupported official workspace package name: ' + entry.name)
    }
    if (typeof entry.path !== 'string' || entry.path === '') {
      throw new Error('pnpm workspace package ' + entry.name + ' has no path')
    }
    const directory = resolve(dshRoot, entry.path)
    const local = relative(dshRoot, directory)
    if (isAbsolute(local) || local === '..' || local.startsWith('../')) {
      throw new Error('official workspace package escapes DSH root: ' + entry.name)
    }
    const previous = packages.get(entry.name)
    if (previous !== undefined && previous !== directory) {
      throw new Error('duplicate official workspace package: ' + entry.name)
    }
    packages.set(entry.name, directory)
  }
  return [...packages].sort(([left], [right]) => left.localeCompare(right))
    .map(([name, directory]) => ({ name, directory }))
}

function listOfficialWorkspacePackages(dshRoot: string): OfficialWorkspacePackage[] {
  const result = spawnSync('pnpm', ['-r', 'list', '--json', '--depth', '-1'], {
    cwd: dshRoot,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) {
    throw new Error('pnpm list official DSH workspace packages failed with exit code ' + String(result.status))
  }
  return parseOfficialWorkspacePackages(dshRoot, result.stdout)
}

/**
 * Build the profile's official scope from the CLI closure plus source workspaces.
 * @param profileDirectory - materialized Plus profile root.
 * @param cliScope - official packages already installed under the DSH CLI.
 * @param workspacePackages - additional official source workspaces required by external peers.
 * @param omittedNames - official package names the profile omits; their scope links are skipped.
 */
export function materializeOfficialPackageScope(
  profileDirectory: string,
  cliScope: string,
  workspacePackages: readonly OfficialWorkspacePackage[],
  omittedNames: ReadonlySet<string> = new Set(),
): void {
  if (!existsSync(cliScope)) throw new Error('official DSH dependencies are missing under ' + cliScope)
  const destination = resolve(profileDirectory, 'node_modules', '@deepseek-ai')
  rmSync(destination, { recursive: true, force: true })
  mkdirSync(destination, { recursive: true })
  const linkType = process.platform === 'win32' ? 'junction' : 'dir'
  for (const name of readdirSync(cliScope).sort()) {
    if (omittedNames.has('@deepseek-ai/' + name)) continue
    symlinkSync(resolve(cliScope, name), resolve(destination, name), linkType)
  }
  for (const entry of workspacePackages) {
    if (omittedNames.has(entry.name)) continue
    const name = entry.name.slice('@deepseek-ai/'.length)
    const target = resolve(destination, name)
    // Source patches mutate the reviewed workspace checkout. The profile must
    // never shadow those artifacts with the same-version clean CLI package.
    rmSync(target, { recursive: true, force: true })
    symlinkSync(entry.directory, target, linkType)
  }
}

// Profile plugins resolve official peers from the exact source checkout, including peers outside the CLI closure.
function linkOfficialPackages(
  profileDirectory: string,
  dshRoot: string,
  workspacePackages: readonly OfficialWorkspacePackage[],
  omittedNames: ReadonlySet<string>,
): void {
  const cliScope = resolve(officialPackageRoot(dshRoot), 'node_modules', '@deepseek-ai')
  materializeOfficialPackageScope(profileDirectory, cliScope, workspacePackages, omittedNames)
}

/**
 * Project the lock's bundle rows to the versions the profile mounts.
 *
 * A bundle the profile manifest declares resolves from the profile's installed graph. Every
 * other bundle is an official workspace package the profile links from the exact source
 * checkout, so its version comes from the roster directory's manifest. `apps/cli` is not a
 * resolution root: it does not declare every official bundle, and pnpm's strict linking
 * exposes only declared dependencies there.
 *
 * @param bundles - bundle names the composed profile mounts.
 * @param installedProfileDependencies - profile manifest dependencies after composition.
 * @param profileDirectory - materialized Plus profile root.
 * @param workspacePackages - official workspace roster of the exact DSH checkout.
 * @returns one `{ name, version }` row per bundle, in input order.
 * @throws when a bundle is neither a profile dependency nor a roster package, or a resolved
 * manifest lacks a semantic version.
 */
export function projectBundleVersions(
  bundles: readonly string[],
  installedProfileDependencies: Readonly<Record<string, unknown>>,
  profileDirectory: string,
  workspacePackages: readonly OfficialWorkspacePackage[],
): RuntimePackage[] {
  const roster = new Map(workspacePackages.map(entry => [entry.name, entry.directory]))
  return bundles.map((name) => {
    if (installedProfileDependencies[name] !== undefined) {
      return { name, version: resolveInstalledPackage(profileDirectory, name).version }
    }
    const directory = roster.get(name)
    if (directory === undefined) {
      // The staged distribution carrier is excluded from the profile manifest (the shipped lockfile
      // excludes its self-pin to avoid the unpublished-pin chicken-and-egg) but is present in
      // node_modules after the builder stages it and apply restores it from .ignored. Resolve its
      // version from the staged manifest rather than refusing the bundle the profile boots.
      const stagedManifest = resolve(profileDirectory, 'node_modules', name, 'package.json')
      if (existsSync(stagedManifest)) {
        return { name, version: requireVersion(readJsonObject(stagedManifest, name + ' staged manifest').version, name + ' staged version') }
      }
      throw new Error('bundle ' + name + ' is neither a profile dependency nor an official workspace package of the DSH checkout')
    }
    const manifest = readJsonObject(resolve(directory, 'package.json'), name + ' workspace manifest')
    return { name, version: requireVersion(manifest.version, name + ' workspace version') }
  })
}

function writeLock(profileDirectory: string, lock: Record<string, unknown>): string {
  const directory = resolve(profileDirectory, '.dsh-plus')
  mkdirSync(directory, { recursive: true })
  const path = resolve(directory, 'patchset.lock.json')
  writeFileSync(path, JSON.stringify(lock, undefined, 2) + '\n', { mode: 0o600 })
  chmodSync(path, 0o600)
  return path
}

const APPLY_USAGE = 'usage: dsh-plus apply --dsh-root <official-dsh-root> [--profile <dir>] [--edition <id>] [--exclude <pkg>] [--skip-build | --source-only]'

function parseApplyArguments(argv: readonly string[]): {
  dshRoot: string
  profileDirectory: string
  edition: string | undefined
  exclude: readonly string[]
  skipBuild: boolean
  sourceOnly: boolean
} {
  if (argv[0] !== 'apply') throw new Error(APPLY_USAGE)
  let dshRoot: string | undefined
  let profileDirectory = process.cwd()
  let edition: string | undefined
  const exclude: string[] = []
  let skipBuild = false
  let sourceOnly = false
  for (let index = 1; index < argv.length; index += 1) {
    const key = argv[index]
    if (key === '--skip-build') {
      skipBuild = true
      continue
    }
    if (key === '--source-only') {
      sourceOnly = true
      continue
    }
    const value = argv[index + 1]
    if (value === undefined) throw new Error(APPLY_USAGE)
    if (key === '--dsh-root') dshRoot = resolve(value)
    else if (key === '--profile') profileDirectory = resolve(value)
    else if (key === '--edition') edition = value
    else if (key === '--exclude') exclude.push(value)
    else throw new Error(APPLY_USAGE)
    index += 1
  }
  if (dshRoot === undefined) throw new Error(APPLY_USAGE)
  if (skipBuild && sourceOnly) {
    throw new Error('--source-only cannot be combined with --skip-build')
  }
  return { dshRoot, profileDirectory, edition, exclude, skipBuild, sourceOnly }
}

/**
 * Locate the installed distribution from a profile tree.
 *
 * A fresh profile created by `dsh-plus install` declares `@sparkelf/dsh-plus` before its first
 * install, so a missing `node_modules` resolution returns undefined and the caller falls back to
 * the CLI's own distribution package.
 *
 * @param profileDirectory - profile root to inspect.
 * @returns the installed distribution directory, or undefined when the profile has none yet.
 */
export function resolveProfileDistribution(profileDirectory: string): string | undefined {
  const unpackedManifest = resolve(profileDirectory, 'node_modules', '@sparkelf', 'dsh-plus', 'package.json')
  if (existsSync(unpackedManifest)) return dirname(unpackedManifest)
  const manifestPath = resolve(profileDirectory, 'package.json')
  if (existsSync(manifestPath)) {
    const profileManifest = readJsonObject(manifestPath, 'DSH profile manifest')
    const dependencies = requireObject(profileManifest.dependencies, 'DSH profile dependencies')
    if (dependencies['@sparkelf/dsh-plus'] !== undefined) {
      try {
        return dirname(createRequire(manifestPath).resolve('@sparkelf/dsh-plus/package.json'))
      } catch {
        // A fresh profile declares the carrier before its first install; the caller falls back to
        // the installed CLI's own distribution directory.
      }
    }
  }
  return undefined
}

function resolveDistributionFromProfileOrPackage(profileDirectory: string): string {
  return resolveProfileDistribution(profileDirectory) ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
}

function runSourceOnlyApply(distributionDirectory: string, dshRoot: string): void {
  const { distributionName, distributionVersion, plus, dshRange, baseRevision } = validateDistributionHeader(distributionDirectory)
  const { dshVersion, checkoutRevision } = validateDshCheckout(
    dshRoot,
    distributionName,
    distributionVersion,
    dshRange,
    baseRevision,
    false,
  )
  const distributionManifest = readJsonObject(resolve(distributionDirectory, 'package.json'), 'Plus distribution manifest')
  const variants = plus.patchPackages === undefined
    ? patchSetVariants({
      name: distributionName,
      version: distributionVersion,
      directory: distributionDirectory,
      manifest: distributionManifest,
    })
    : []
  const orderedGroups = [...groupPatchVariants(variants)].sort(([left], [right]) => left.localeCompare(right))
  const sourceStates = preflightPendingSourcePatches(dshRoot, orderedGroups, dshVersion, baseRevision)
  const selected: SelectedSourcePatch[] = []
  for (const [id, groupVariants] of orderedGroups) {
    if (!groupVariants.some(variant => variant.target.kind === 'dsh-source')) continue
    const candidates = groupVariants.flatMap((variant): SelectedSourcePatch[] => {
      if (variant.target.kind !== 'dsh-source') return []
      if (!satisfies(dshVersion, variant.dsh, { includePrerelease: true })) return []
      if (variant.target.baseRevision !== baseRevision) return []
      const file = resolvePatchFile(variant.patchPackage.directory, variant.file)
      return [{
        id,
        patchPackage: { name: variant.patchPackage.name, version: variant.patchPackage.version },
        file: file.relativeFile,
        absoluteFile: file.absoluteFile,
        target: { kind: 'dsh-source', baseRevision, packages: [...variant.target.packages] },
        alreadyApplied: sourceStates.get(file.absoluteFile) === 'applied',
      }]
    })
    const [candidate] = candidates
    if (candidate === undefined) throw new Error('no compatible patch variant for ' + id + ' on DSH ' + dshVersion)
    if (candidates.length > 1) throw new Error('multiple compatible patch variants for ' + id + ' on DSH ' + dshVersion)
    selected.push(candidate)
  }
  applySourcePatchesAndBuild(dshRoot, selected, checkoutRevision)
  process.stdout.write('[dsh-plus] applied ' + String(selected.length) + ' source patch(es) (--source-only)\n')
}

/**
 * Restore the staged distribution carrier the frozen install moved aside.
 *
 * The shipped lockfile excludes the carrier self-pin, so a frozen install treats the builder's
 * manually staged `node_modules/@sparkelf/dsh-plus` as extraneous and moves it to
 * `node_modules/.ignored`. The profile boots that carrier, so move it back before the bundle lock
 * resolves its version. Idempotent: acts only when the carrier is absent and present under .ignored.
 *
 * @param profileDirectory - materialized Plus profile root.
 */
function restoreStagedCarrier(profileDirectory: string): void {
  const ignored = resolve(profileDirectory, 'node_modules', '.ignored', '@sparkelf', 'dsh-plus')
  const target = resolve(profileDirectory, 'node_modules', '@sparkelf', 'dsh-plus')
  if (existsSync(ignored) && !existsSync(target)) {
    mkdirSync(dirname(target), { recursive: true })
    renameSync(ignored, target)
  }
}

/**
 * Apply the installed Plus distribution metadata from a DSH profile directory.
 *
 * A full run owns both phases: source patches, the official build and its marker, and the
 * profile install/link. `--source-only` runs only the source patches, build, and marker without
 * touching or installing the profile; `--skip-build` runs the profile half only and verifies the
 * marker an earlier build left in the checkout.
 *
 * @param argv - `apply --dsh-root <path>` plus optional `--profile`, `--edition`, `--exclude`, `--skip-build` or `--source-only`.
 */
export function runApply(argv: readonly string[]): void {
  const { dshRoot, profileDirectory, edition, exclude, skipBuild, sourceOnly } = parseApplyArguments(argv)
  if (sourceOnly) {
    const distributionDirectory = resolveDistributionFromProfileOrPackage(profileDirectory)
    runSourceOnlyApply(distributionDirectory, dshRoot)
    return
  }
  // A fresh profile created by `dsh-plus install` has no node_modules yet: the distribution is
  // resolved from the installed CLI's own package directory until apply installs the profile from
  // its manifest (which declares @sparkelf/dsh-plus as a dependency).
  const distributionDirectory = resolveDistributionFromProfileOrPackage(profileDirectory)
  const selection = prepareSelection(distributionDirectory, profileDirectory, dshRoot, skipBuild, edition, exclude)
  // Composition already ran inside prepareSelection before the single install pass; the install
  // trigger is needsProfileInstall (requirements/missing/composition) plus any npm-patch workspace change.
  const omittedSet = new Set(Object.keys(selection.omittedPackages))
  applySelectedPatches(
    profileDirectory,
    dshRoot,
    selection.patches,
    selection.needsProfileInstall,
    skipBuild,
    selection.sourceRevision,
  )
  restoreStagedCarrier(profileDirectory)
  linkOfficialPackages(profileDirectory, dshRoot, selection.officialPackages, omittedSet)
  alignReplacedPackageNames(join(profileDirectory, 'node_modules'), omittedSet)
  const resolvedProfileDependencies = Object.keys(selection.profileDependencySpecs).sort().map((name) => {
    const installed = resolveInstalledPackage(profileDirectory, name)
    return { name, version: installed.version }
  })
  const installedProfileDependencies = requireObject(
    readJsonObject(resolve(profileDirectory, 'package.json'), 'DSH profile manifest').dependencies,
    'DSH profile dependencies',
  )
  selection.lock.profile = {
    bundles: projectBundleVersions(selection.bundles, installedProfileDependencies, profileDirectory, selection.officialPackages),
    dependencies: resolvedProfileDependencies,
    allowBuilds: selection.allowBuilds,
  }
  const lock = writeLock(profileDirectory, selection.lock)
  writePlusBaseline(profileDirectory, baselineFromDistribution(distributionDirectory, edition))
  process.stdout.write('[dsh-plus] applied ' + String(selection.patches.length) + ' patches; lock ' + lock + '\n')
}
