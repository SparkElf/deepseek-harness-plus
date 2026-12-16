/**
 * Runtime paths and profile composition for a standalone Plus installation.
 *
 * A standalone consumer installs the distribution from the registry and owns its
 * profile, so this module answers the two questions every command shares: where the
 * DSH home and profile live, and what the profile manifest must contain. The bundle
 * order comes from the installed distribution rather than from a copy here, because
 * the launcher mounts exactly the bundles the profile names and nothing expands a
 * bundle's own list.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, posix, resolve, win32 } from 'node:path'
import { isMap, isSeq, parseDocument } from 'yaml'
import { projectEdition, readDistributionFacts, writeProfileCompatibility, type ProfileEdition } from './manifest.ts'
import { readPatchSet } from './patch-set.ts'
import { writeProfilePnpmfile } from './profile-pnpmfile.ts'

/** Profile name the launcher materializes when no edition is selected. */
export const DEFAULT_PROFILE = 'plus'

/** Resolved locations for one standalone installation. */
export interface StandalonePaths {
  /** DSH home holding profiles, credentials, and session data. */
  readonly home: string
  /** Profile name the launcher boots, as the installing package declares it. */
  readonly profileName: string
  /** Capabilities the deployment omits, as package name to override spec. */
  readonly omittedPackages: Readonly<Record<string, string>>
  /** Profile directory the launcher boots. */
  readonly profileDirectory: string
  /** Installed Plus distribution directory. */
  readonly distributionDirectory: string
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + ' must be an object')
  return value as Record<string, unknown>
}

/**
 * Resolve the file that was actually invoked from the path the shell was handed.
 *
 * A global npm install links `<prefix>/bin/dsh-plus` to the package entry. Resolving
 * `@sparkelf/dsh-plus` from that link starts at the bin directory, which has no
 * `node_modules`, so every globally installed command reported the distribution as
 * missing. The real path is the package file, and the package resolves its own name.
 *
 * @param invoked - `process.argv[1]`, or undefined when node ran without a script.
 * @param fallback - this module's own file, used when there is no script path.
 * @returns an absolute path that exists, or the input when it cannot be resolved.
 */
export function resolveInvocationAnchor(invoked: string | undefined, fallback: string): string {
  if (invoked === undefined || invoked === '') return realpathSync(fallback)
  try {
    return realpathSync(invoked)
  } catch {
    // A path the filesystem no longer knows cannot be resolved; the caller's error message is
    // more useful with what it was given than with a second failure here.
    return resolve(invoked)
  }
}

/** Resolve the DSH home, honouring the environment override the launcher itself reads. */
export function resolveHome(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.DSH_HOME
  return configured === undefined || configured === '' ? join(homedir(), '.dsh') : resolve(configured)
}

/**
 * Whether one absolute path is the other or sits beneath it.
 *
 * A path outside the parent has a relative form starting with `..`, which every
 * platform answers the same way. Comparing the text against a literal separator is
 * not: Windows separates with a backslash, so a nested path never matched its own
 * ancestor and every Windows installation reported the distribution as sitting
 * outside its own tree.
 *
 * @param candidate - absolute path to test.
 * @param parent - absolute path that may contain it.
 * @param platform - separating convention, injectable so the Windows answer is
 * testable where the suite runs on a POSIX host.
 * @returns true when the candidate is the parent or inside it.
 */
export function isWithin(candidate: string, parent: string, platform: NodeJS.Platform = process.platform): boolean {
  if (candidate === parent) return true
  const path = platform === 'win32' ? win32 : posix
  const inside = path.relative(parent, candidate)
  return inside !== '' && !inside.startsWith('..') && !inside.startsWith(path.sep + '..')
}

/**
 * Resolve the installed distribution directory from one requiring anchor.
 *
 * The anchor must be a path inside the consumer's own tree. Resolving from this
 * module instead would find the distribution the module itself was loaded from,
 * which is the repository during development and the consumer's install otherwise.
 *
 * @param anchor - `package.json` path or directory in the consumer tree.
 * @returns absolute path to the installed distribution.
 */
export function resolveDistributionDirectory(anchor: string): string {
  let resolved: string
  try {
    resolved = dirname(createRequire(anchor).resolve('@sparkelf/dsh-plus/package.json'))
  } catch {
    throw new Error('@sparkelf/dsh-plus is not installed in ' + dirname(anchor) + '; run this command from the directory that installed it')
  }
  // A resolution that leaves the consumer tree means the module answered from its own
  // installation, which reports health for a distribution the consumer never installed.
  // The comparison walks up from the anchor because the resolved package sits under the
  // anchor's \`node_modules\`, not beside it: requiring \`<root>/package.json\` legitimately
  // reports \`<root>/node_modules/@sparkelf/dsh-plus\`.
  let current = resolve(dirname(anchor))
  for (;;) {
    if (isWithin(resolved, current)) return resolved
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  throw new Error('@sparkelf/dsh-plus resolved outside ' + resolve(dirname(anchor)) + ' (found ' + resolved + '); run this command from the directory that installed it')
}

/** The reviewed bundle order and pins the installed distribution declares, for one variant. */
export function readDistributionProfile(distributionDirectory: string, editionId?: string, extraExcludes: readonly string[] = []): {
  readonly name: string
  readonly version: string
  readonly dshRange: string
  readonly runtimeVersion: string
  readonly bundles: readonly string[]
  readonly dependencies: Readonly<Record<string, string>>
  readonly compatibilityExemptions: readonly string[]
  readonly allowBuilds: Readonly<Record<string, boolean>>
  readonly overrides: Readonly<Record<string, string>>
  readonly omittedPackages: Readonly<Record<string, string>>
  readonly editions: ReturnType<typeof readDistributionFacts>['editions']
} {
  const facts = readDistributionFacts(distributionDirectory)
  const projection = projectEdition(facts, editionId, extraExcludes)
  return {
    name: facts.name,
    version: facts.version,
    dshRange: '>=' + facts.runtimeVersion,
    runtimeVersion: facts.runtimeVersion,
    bundles: projection.bundles,
    dependencies: projection.dependencies,
    compatibilityExemptions: facts.compatibilityExemptions,
    allowBuilds: projection.allowBuilds,
    overrides: projection.overrides,
    omittedPackages: projection.omittedPackages,
    editions: facts.editions,
  }
}

/**
 * Give the profile its own installed tree, built from the distribution's declarations.
 *
 * The launcher resolves a bundle from the profile directory, so the profile needs its
 * own `node_modules`. Pointing it at the consumer's tree was cheaper, but it made the
 * profile inherit whatever npm had already installed — including the official packages
 * the distribution's `overrides` exist to replace. npm applies `overrides` only from a
 * project's own root, so a profile without its own tree cannot receive them at all, and
 * a patch delivered that way silently never arrives.
 *
 * Installing here makes the profile that root: pnpm reads `overrides` from the
 * profile's own `pnpm-workspace.yaml`, which `writeProfileOverrides` writes before this
 * runs. The install is skipped once the tree exists so a start does not pay for it
 * twice; `dsh-plus apply` remains the command that reinstalls after a change.
 *
 * @param paths - resolved standalone paths.
 */
export function installProfilePackages(
  paths: StandalonePaths,
  omitted: ReadonlySet<string> = new Set(),
): void {
  // The profile owns its dependency tree: it declares the plugins, so it can install without
  // a consumer tree beside it. A globally installed distribution has none -- its only
  // node_modules is the one npm laid out around the command itself.
  const profileModules = join(paths.profileDirectory, 'node_modules')
  if (existsSync(profileModules)) {
    linkNestedBundles(paths, profileModules)
    return
  }
  // Pre-publish rehearsal: when DSH_PLUS_PACKS_DIR names a candidate tarball set, repoint the
  // unpublished candidate declarations at local file: tarballs BEFORE pnpm resolves them, so an
  // unpublished version installs from the packs instead of failing NO_MATCHING_VERSION.
  const packsDir = process.env.DSH_PLUS_PACKS_DIR
  if (packsDir !== undefined && packsDir !== '') repointCandidatesToPacks(paths.profileDirectory, packsDir)
  installWithRegistryFallback(paths.profileDirectory)
  alignReplacedPackageNames(profileModules, omitted)
  linkNestedBundles(paths, profileModules)
  assertProfileBundles(paths.profileDirectory)
}

/**
 * Repoint a profile's unpublished candidate packages at local file: tarballs.
 *
 * Both declaration forms are handled: `npm:<name>@...` alias overrides in `pnpm-workspace.yaml`
 * (the republish form) and plain `<name>: <version>` dependencies in `package.json` (the
 * post-retirement form, where plus-only members are ordinary dependencies). A plain dependency is
 * repointed only when its declared version exactly matches the packed candidate's version, so a
 * published candidate at another version is left untouched. This runs before the profile install
 * resolves dependencies, never after.
 *
 * @param profileDir - the installed profile directory whose declarations are repointed.
 * @param packsDir - directory holding the candidate `.tgz` set.
 */
export function repointCandidatesToPacks(profileDir: string, packsDir: string): void {
  const byName = new Map<string, { tarball: string, version: string }>()
  for (const file of readdirSync(packsDir).filter(entry => entry.endsWith('.tgz'))) {
    const tarball = join(packsDir, file)
    const result = spawnSync('tar', ['-xOf', tarball, 'package/package.json'], { encoding: 'utf8' })
    if (result.status !== 0) throw new Error('repointCandidatesToPacks: cannot read ' + tarball)
    const manifest = JSON.parse(result.stdout) as { name: string, version: string }
    byName.set(manifest.name, { tarball, version: manifest.version })
  }
  const workspacePath = join(profileDir, 'pnpm-workspace.yaml')
  if (existsSync(workspacePath)) {
    let text = readFileSync(workspacePath, 'utf8')
    for (const [name, { tarball }] of byName) {
      text = text.replace(new RegExp(`(npm:${name.replace('/', '\\/')}@)[^\\s]+`, 'gu'), `file:${tarball}`)
    }
    writeFileSync(workspacePath, text)
  }
  const manifestPath = join(profileDir, 'package.json')
  if (!existsSync(manifestPath)) return
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies?: Record<string, string> }
  const dependencies = manifest.dependencies
  if (dependencies === undefined) return
  let changed = false
  for (const [name, { tarball, version }] of byName) {
    if (dependencies[name] === version) {
      dependencies[name] = `file:${tarball}`
      changed = true
    }
  }
  if (changed) writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
}

/**
 * Assert every bundle row the profile declares resolves in its installed tree.
 *
 * A row without an installed package mounts nothing and reports nothing: the client module
 * system simply never registers it, and every earlier step passes. Reading the rows back from
 * the manifest on disk rather than from the projection is what makes this cover the tree the
 * launcher actually boots.
 *
 * @param profileDirectory - profile whose node_modules was just installed.
 */
export function assertProfileBundles(profileDirectory: string): void {
  const manifest = JSON.parse(readFileSync(join(profileDirectory, 'package.json'), 'utf8')) as {
    dsh?: { profile?: { bundles?: string[] } }
  }
  const missing: string[] = []
  for (const name of manifest.dsh?.profile?.bundles ?? []) {
    if (!existsSync(join(profileDirectory, 'node_modules', name, 'package.json'))) missing.push(name)
  }
  if (missing.length > 0) {
    throw new Error('the profile mounts bundles it did not install: ' + missing.join(', '))
  }
}

/**
 * Install the profile from the first registry that answers.
 *
 * The install fetches a full dependency closure, and a mainland consumer reaches the
 * mirror far faster than the origin. Trying the preferred registry and falling back once
 * keeps a first start quick without failing when the preferred one is unreachable.
 *
 * @param paths - resolved standalone paths.
 */
function installWithRegistryFallback(profileDirectory: string): void {
  const registries = registryOrder()
  for (const [index, registry] of registries.entries()) {
    const result = spawnSync('pnpm', ['install', '--no-frozen-lockfile', '--registry', registry], {
      cwd: profileDirectory,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    })
    if (result.error !== undefined) throw result.error
    if (result.status === 0) return
    const next = registries[index + 1]
    if (next === undefined) {
      throw new Error('pnpm install in the plus profile failed with exit code ' + String(result.status))
    }
    console.log('Install from ' + registry + ' failed; trying ' + next + '.')
  }
}

/**
 * Make each replaced package declare the name of the location it occupies.
 *
 * \`overrides\` installs our build at the official path, but the manifest inside still
 * names our scope. The client module system resolves a loader entry's declared name and
 * then requires the manifest it finds to declare that same name
 * (\`client/modules\`: \`name === expectedPackageName\`); a mismatch makes the package own no
 * browser module at all. The symptom is silent — the packages install, the server starts,
 * and the panels those packages render simply never appear.
 *
 * The rewrite replaces the file rather than writing through it: pnpm hard-links a package
 * manifest into its content-addressed store, so an in-place write would edit every
 * profile sharing that store entry.
 *
 * @param profileModules - the profile's \`node_modules\` directory.
 */
export function alignReplacedPackageNames(profileModules: string, omitted: ReadonlySet<string> = new Set()): void {
  if (!existsSync(profileModules)) return
  // A replaced package is installed at the name its loader row declares, but the manifest inside
  // still names our scope: the client module system requires the directory's package to declare
  // the directory name, so the panels it renders would never register. Both scopes are walked
  // because a row can be an unscoped alias (`dsh-better-sidebar`) onto a scoped build.
  const align = (expected: string, manifestPath: string): void => {
    if (!existsSync(manifestPath)) return
    const declared = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>
    if (declared.name === expected || omitted.has(expected)) return
    const temporary = manifestPath + '.dsh-name'
    writeFileSync(temporary, JSON.stringify({ ...declared, name: expected }, null, 2) + '\n')
    renameSync(temporary, manifestPath)
    // typert-loader 要求 typert manifest 的 owner package 名等于导出它的包名；client loader
    // 要求包名等于目录名。改包名对齐目录时同步重写 typert owner，两 loader 名才一致。
    const packageDirectory = dirname(manifestPath)
    for (const face of ['typert.host.js', 'typert.remote-client.js']) {
      const file = join(packageDirectory, 'lib', face)
      if (!existsSync(file)) continue
      const text = readFileSync(file, 'utf8')
      const rewritten = text.replaceAll(`package: '${String(declared.name)}'`, `package: '${expected}'`)
      if (rewritten !== text) writeFileSync(file, rewritten)
    }
  }
  for (const entry of readdirSync(profileModules)) {
    if (entry.startsWith('.')) continue
    if (!entry.startsWith('@')) {
      // An unscoped row is an npm alias onto a scoped build. The package imports its real
      // scoped name, so renaming it would break its own imports; exposing the scoped name as
      // a link is what makes both the row and the package resolve.
      const manifestPath = join(profileModules, entry, 'package.json')
      if (!existsSync(manifestPath)) continue
      const declared = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: string }
      if (declared.name === undefined || declared.name === entry) continue
      const [scope, name] = declared.name.split('/')
      if (scope === undefined || name === undefined) continue
      mkdirSync(join(profileModules, scope), { recursive: true })
      const link = join(profileModules, scope, name)
      if (existsSync(link)) continue
      try {
        symlinkSync(join('..', entry), link, 'junction')
      } catch {
        // A concurrent install may have created the same link; the existing one is equivalent.
      }
      continue
    }
    for (const scoped of readdirSync(join(profileModules, entry))) {
      if (scoped.startsWith('.')) continue
      const pkgDir = join(profileModules, entry, scoped)
      try {
        if (lstatSync(pkgDir).isSymbolicLink()) continue
      } catch {
        continue
      }
      align(entry + '/' + scoped, join(pkgDir, 'package.json'))
    }
  }
}

/** The npm registry the distribution installs from by default. */
const OFFICIAL_REGISTRY = 'https://registry.npmjs.org'

/** The mainland mirror, which serves the same packages and answers faster there. */
const MAINLAND_REGISTRY = 'https://registry.npmmirror.com'

/** Mainland China IANA timezones, used as fallback when POSIX locale vars are neutral (e.g. C.UTF-8). */
const MAINLAND_TIMEZONES: ReadonlySet<string> = new Set([
  'Asia/Shanghai',
  'Asia/Chongqing',
  'Asia/Chungking',
  'Asia/Harbin',
  'Asia/Urumqi',
  'Asia/Kashgar',
  'PRC',
])

/**
 * The registries to try, in order, for this machine.
 *
 * A mainland locale or mainland timezone reaches the mirror faster than the origin, which is
 * why the Desktop installer already prefers it there. `DSH_PLUS_INSTALL_REGISTRY` (or
 * `npm_config_registry` when set by the caller) overrides the auto-detected order, and a failure
 * falls back once to the other registry.
 *
 * @returns registries to try in order.
 */
export function registryOrder(): readonly string[] {
  const configured = [
    process.env.DSH_PLUS_INSTALL_REGISTRY,
    process.env.npm_config_registry,
    process.env.NPM_CONFIG_REGISTRY,
  ].find(value => value !== undefined && value !== '')
  if (configured !== undefined) {
    const normalized = configured.replace(/\/+$/u, '')
    const fallback = normalized === MAINLAND_REGISTRY ? OFFICIAL_REGISTRY : MAINLAND_REGISTRY
    return [configured, fallback]
  }
  // Intl reports the system locale and timezone on every platform. Containerized Linux hosts
  // often default LANG to C.UTF-8 while keeping a mainland timezone, and Windows consoles set
  // neither LANG nor LC_ALL.
  const resolved = Intl.DateTimeFormat().resolvedOptions()
  const locale = [process.env.LC_ALL, process.env.LANG, resolved.locale]
    .filter(value => value !== undefined && value !== '')
    .join(' ')
    .toLowerCase()
  const mainlandFirst = locale.includes('zh')
    || locale.includes('cn')
    || MAINLAND_TIMEZONES.has(resolved.timeZone)
  return mainlandFirst ? [MAINLAND_REGISTRY, OFFICIAL_REGISTRY] : [OFFICIAL_REGISTRY, MAINLAND_REGISTRY]
}
/**
 * Report whether pnpm can run.
 *
 * The profile installs its own tree so its \`overrides\` apply, and only pnpm reads those
 * from a workspace, so pnpm is a prerequisite the distribution cannot supply. Probing
 * first turns a cryptic failure from the install into a message naming what is missing.
 *
 * @returns \`true\` when pnpm answers with a version.
 */
export function pnpmAvailable(): boolean {
  const probe = spawnSync('pnpm', ['--version'], {
    stdio: 'pipe',
    shell: process.platform === 'win32',
    encoding: 'utf8',
  })
  return probe.status === 0
}

/**
 * The commands that install pnpm, in the order worth trying.
 *
 * Corepack ships with Node and needs no download, so it comes first; npm is the fallback
 * for an installation whose Corepack is absent or disabled. Both are the consumer's own
 * toolchain, which is what lets the first start offer to install rather than only report.
 *
 * @returns commands to try in order, stopping at the first that works.
 */
export function pnpmInstallCommands(): readonly string[] {
  const registry = registryOrder()[0]
  if (registry === undefined) return ['corepack enable pnpm', 'npm install -g pnpm']
  // Both installers take the registry explicitly. npm does so with a flag; corepack reads
  // COREPACK_NPM_REGISTRY, which the caller sets. A mainland consumer therefore downloads
  // the package from the mirror, for the same reason the profile install prefers it.
  return ['corepack enable pnpm', 'npm install -g pnpm --registry ' + registry]
}

/**
 * The command to show a consumer who declines the automatic install.
 *
 * @returns the preferred command, which is the one the offer runs first.
 */
export function pnpmInstallCommand(): string {
  return pnpmInstallCommands()[0] ?? 'npm install -g pnpm'
}

/**
 * Expose the distribution's nested packages at the top level the profile searches.
 *
 * The profile resolves a bundle from one directory, so a package npm nested under the
 * distribution is invisible there even though the installation carries it. Linking each
 * one beside the hoisted packages keeps a single installed copy and needs no reinstall.
 *
 * @param paths - resolved standalone paths.
 * @param consumerModules - the consumer's `node_modules` directory.
 */
function linkNestedBundles(paths: StandalonePaths, consumerModules: string): void {
  const nested = join(paths.distributionDirectory, 'node_modules')
  if (!existsSync(nested)) return
  for (const entry of readdirSync(nested)) {
    if (entry.startsWith('@')) {
      for (const scoped of readdirSync(join(nested, entry))) {
        linkBundle(consumerModules, join(entry, scoped), join(nested, entry, scoped))
      }
      continue
    }
    linkBundle(consumerModules, entry, join(nested, entry))
  }
}

/** Link one nested bundle into the consumer's top level when it is not already there. */
function linkBundle(consumerModules: string, name: string, source: string): void {
  const destination = join(consumerModules, name)
  if (existsSync(destination)) return
  try {
    symlinkSync(source, destination, 'junction')
  } catch {
    // A concurrent start may have created the same link; the existing one is equivalent.
  }
}

/** Resolve every path a command needs, without creating anything. */
export function resolvePaths(anchor: string, env: NodeJS.ProcessEnv = process.env, editionId?: string): StandalonePaths {
  const home = resolveHome(env)
  const distributionDirectory = resolveDistributionDirectory(anchor)
  // The edition is a fact of the distribution: it names the profile and the capabilities the
  // deployment omits. No edition means the full distribution and its default profile.
  let profileName = DEFAULT_PROFILE
  let omittedPackages: Readonly<Record<string, string>> = {}
  if (editionId !== undefined) {
    const projection = projectEdition(readDistributionFacts(distributionDirectory), editionId)
    profileName = projection.profileName
    omittedPackages = projection.omittedPackages
  }
  return {
    home,
    profileName,
    omittedPackages,
    profileDirectory: join(home, 'profiles', profileName),
    distributionDirectory,
  }
}

/**
 * Drop the legacy unscoped sidebar alias when the distribution owns the real scoped package.
 *
 * Profiles created before the real package name moved from `dsh-better-sidebar` (an npm alias
 * onto the scoped build) to `@sparkelf/dsh-better-sidebar` still carry the alias dependency.
 * The real package is added below; keeping the alias would leave both copies installed and make
 * the two names disagree with the client module graph.
 *
 * @param dependencies - mutable profile dependency table.
 * @param ownedDependencies - dependencies the distribution owns.
 * @returns whether the legacy alias row was removed.
 */
export function dropLegacySidebarAlias(
  dependencies: Record<string, unknown>,
  ownedDependencies: Readonly<Record<string, string>>,
): boolean {
  if (ownedDependencies['@sparkelf/dsh-better-sidebar'] === undefined) return false
  if (dependencies['dsh-better-sidebar'] === undefined) return false
  delete dependencies['dsh-better-sidebar']
  return true
}

/**
 * Write the profile manifest when it is absent, leaving an existing one untouched.
 *
 * The distribution's own plugin dependencies are seeded here so the launcher can
 * resolve every bundle from the profile directory: a bundle the profile cannot
 * resolve fails activation with a module-resolution error, and no step in the
 * launcher expands the distribution's bundle list on its own.
 *
 * The profile also links the consumer's installed packages, because the launcher
 * resolves each bundle from the profile directory rather than from the directory
 * that installed them.
 *
 * @param paths - resolved standalone paths.
 * @param editionId - product edition to materialize.
 * @param extraExcludes - packages the caller drops on top of the edition's own exclusions.
 * @param dryRun - write the profile files without installing their dependency tree.
 * @param install - install the dependency tree after writing (defaults to the opposite of dryRun).
 * @param officialNames - source-linked official roster for the profile pnpmfile; empty when the
 *   caller has no official checkout at hand, and `apply` rewrites the pnpmfile with the live roster.
 * @returns whether this call created the manifest.
 */
/**
 * Distribution-owned dependency names the selected projection does not install.
 *
 * A profile materialized from the full distribution (no edition) keeps every
 * `dshPlus.profile.dependencies` pin. When an edition materialization follows, those
 * pins must be dropped: the edition lockfile does not install them and the plugin
 * manager then lists packages marked unavailable.
 *
 * @param distributionDirectory - installed distribution.
 * @param keep - dependency names of the selected projection.
 * @returns owned names to delete from the profile dependencies.
 */
export function staleDistributionDependencies(distributionDirectory: string, keep: ReadonlySet<string>): string[] {
  const facts = readDistributionFacts(distributionDirectory)
  const names = new Set<string>([...Object.keys(facts.dependencies), ...facts.bundles])
  for (const edition of Object.values(facts.editions)) {
    for (const name of edition.packages) names.add(name)
    for (const name of edition.bundles) names.add(name)
  }
  return [...names].filter(name => !keep.has(name) && !name.startsWith('@deepseek-ai/'))
}

export function ensureProfile(
  paths: StandalonePaths,
  editionId?: string,
  extraExcludes: readonly string[] = [],
  dryRun = false,
  install = !dryRun,
  officialNames: Iterable<string> = [],
): boolean {
  const manifestPath = join(paths.profileDirectory, 'package.json')
  const distribution = readDistributionProfile(paths.distributionDirectory, editionId, extraExcludes)
  // The distribution owns the launcher distribution pin and external/downstream plugin pins;
  // official `@deepseek-ai/*` packages come from the patched DSH source linked during `apply`.
  const ownedDependencies: Record<string, string> = {
    '@sparkelf/dsh-plus': distribution.version,
    ...distribution.dependencies,
  }
  // The app-boot preflight reads this before importing any plugin, so an upgraded or
  // freshly created profile must carry the distribution's grants on every materialization.
  writeProfileCompatibility(paths.profileDirectory, distribution.compatibilityExemptions, distribution.runtimeVersion)
  const selectedEdition = editionId === undefined ? undefined : distribution.editions[editionId]
  seedMarketSidebarEntry(paths.profileDirectory, selectedEdition)
  seedEditionAuthenticationToken(paths.profileDirectory, selectedEdition)
  retireDelegatedPermissionPreset(paths.profileDirectory)
  if (existsSync(manifestPath)) {
    const existing = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies?: Record<string, string> }
    const dependencies = { ...existing.dependencies }
    let pinsChanged = false
    for (const name of Object.keys(dependencies)) {
      if (name.startsWith('@deepseek-ai/')) {
        delete dependencies[name]
        pinsChanged = true
      }
    }
    if (dropLegacySidebarAlias(dependencies, ownedDependencies)) pinsChanged = true
    for (const name of staleDistributionDependencies(paths.distributionDirectory, new Set(Object.keys(ownedDependencies)))) {
      if (dependencies[name] !== undefined) {
        delete dependencies[name]
        pinsChanged = true
      }
    }
    for (const [name, spec] of Object.entries(ownedDependencies)) {
      // The distribution self-pin is the release identity and follows the installed
      // distribution; every other dependency specifier belongs to the profile after creation.
      if (name !== distribution.name && dependencies[name] !== undefined) continue
      if (dependencies[name] !== spec) {
        dependencies[name] = spec
        pinsChanged = true
      }
    }
    if (pinsChanged) {
      writeFileSync(manifestPath, JSON.stringify({ ...existing, dependencies }, null, 2) + '\n')
    }
    writeProfileOverrides(
      paths.profileDirectory,
      distribution.overrides,
      distribution.allowBuilds,
      { ...paths.omittedPackages, ...distribution.omittedPackages },
    )
    writeProfilePnpmfile(paths.profileDirectory, officialNames)
    if (!dryRun && install) {
      installProfilePackages(
        paths,
        new Set(Object.keys(distribution.omittedPackages)),
      )
    }
    return false
  }
  mkdirSync(paths.profileDirectory, { recursive: true })
  const manifest = {
    name: 'dsh-profile-' + paths.profileName,
    private: true,
    type: 'module',
    dependencies: ownedDependencies,
    dsh: {
      profile: {
        bundles: distribution.bundles,
        patchReload: 'live',
      },
    },
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  writeProfileOverrides(
    paths.profileDirectory,
    distribution.overrides,
    distribution.allowBuilds,
    { ...paths.omittedPackages, ...distribution.omittedPackages },
  )
  writeProfilePnpmfile(paths.profileDirectory, officialNames)
  if (!dryRun && install) {
    installProfilePackages(
      paths,
      new Set(Object.keys(distribution.omittedPackages)),
    )
  }
  return true
}

/**
 * Seed the market's saved sidebar-entry answer for an edition that ships the row off.
 *
 * dshmarket decides its `sidebar.panellist` row from the answer persisted in
 * `<profile>/.dsh-market/state.json` (`sidebarEntry`), the same store its settings card
 * writes through `/dsh-market/sidebar-entry`; since 1.85.1 an absent answer means on.
 * The edition fact is a default, not a choice: a saved boolean answer — either value —
 * is the user's and survives, and an unreadable state file is left to the market's own
 * recovery rather than replaced. The write is atomic so a concurrent market boot never
 * reads a half-written state.
 *
 * @param profileDirectory - the standalone profile directory.
 * @param edition - the edition being materialized, or undefined for the full distribution.
 */
function writeTextFileAtomic(targetPath: string, content: string): void {
  mkdirSync(dirname(targetPath), { recursive: true })
  const temporary = targetPath + '.dsh-plus-tmp'
  writeFileSync(temporary, content)
  renameSync(temporary, targetPath)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasPatchRowId(entries: readonly unknown[], rowId: string): boolean {
  for (const entry of entries) {
    if (!isPlainRecord(entry)) continue
    if (entry.id === rowId) return true
    if (Array.isArray(entry.insert) && hasPatchRowId(entry.insert, rowId)) return true
  }
  return false
}

/**
 * Seed an edition's authentication-token policy into the profile user layer (`cordis.patch.yml`)
 * when no `authentication-token` row has been configured yet.
 *
 * Existing user overrides win unconditionally, and malformed or non-array layers are left alone
 * so launcher validation surfaces the operator's error untouched.
 *
 * @param profileDirectory - the standalone profile directory.
 * @param edition - the edition being materialized, or undefined for the full distribution.
 */
export function seedEditionAuthenticationToken(profileDirectory: string, edition: ProfileEdition | undefined): void {
  const tokenConfig = edition?.authenticationToken
  if (tokenConfig === undefined) return
  const patchPath = join(profileDirectory, 'cordis.patch.yml')
  const rowLines = [
    '- id: authentication-token',
    '  config:',
    '    cookieMaxAgeDays: ' + String(tokenConfig.cookieMaxAgeDays),
    '    launchTokenMode: ' + tokenConfig.launchTokenMode,
  ].join('\n')

  if (!existsSync(patchPath)) {
    writeTextFileAtomic(patchPath, rowLines + '\n')
    return
  }

  let existing: string
  try {
    existing = readFileSync(patchPath, 'utf8')
  } catch {
    return
  }

  if (existing.trim() === '') {
    writeTextFileAtomic(patchPath, rowLines + '\n')
    return
  }

  let document: ReturnType<typeof parseDocument>
  try {
    document = parseDocument(existing)
  } catch {
    return
  }
  if (document.errors.length > 0) return
  const parsed: unknown = document.toJS()
  if (!Array.isArray(parsed)) return
  if (hasPatchRowId(parsed, 'authentication-token')) return

  if (parsed.length === 0) {
    const replaced = /^\[\]\s*$/mu.test(existing)
      ? existing.replace(/^\[\]\s*$/mu, rowLines)
      : existing.trimEnd() + '\n\n' + rowLines
    writeTextFileAtomic(patchPath, replaced.replace(/\n+$/u, '') + '\n')
    return
  }

  writeTextFileAtomic(patchPath, existing.trimEnd() + '\n\n' + rowLines + '\n')
}

/** The private delegation preset identity the retirement decision removed from the official table. */
const RETIRED_PERMISSION_PRESET = 'delegated-full-access'

/**
 * Remove the retired `delegated-full-access` preset key from a profile loader layer.
 *
 * Subagents act under the official preset table; the private identity and its display-only
 * `selectable` gate were retired together, so a layer written before the retirement now
 * advertises the entry as a switchable catalog row in every session's permission menu.
 * Only the retired presets key and the comments attached to it are deleted; every other
 * row, preset, comment, and blank line stays verbatim. Malformed YAML is returned
 * unchanged so launcher validation surfaces the operator's error untouched.
 *
 * @param existing - the layer's current YAML text.
 * @returns the remaining text and whether the retired key was actually removed.
 */
export function dropRetiredPermissionPreset(existing: string): { text: string; removed: boolean } {
  let document: ReturnType<typeof parseDocument>
  try {
    document = parseDocument(existing)
  } catch {
    // Syntax errors arrive as document.errors; a throw here is an internal parser
    // failure, and the operator's layer must survive it untouched.
    return { text: existing, removed: false }
  }
  if (document.errors.length > 0) return { text: existing, removed: false }
  let removed = false
  const visit = (node: unknown): void => {
    if (isSeq(node)) {
      for (const item of node.items) visit(item)
      return
    }
    if (!isMap(node)) return
    if (node.get('id') === 'permission') {
      const presets = node.getIn(['config', 'presets'])
      if (isMap(presets) && presets.has(RETIRED_PERMISSION_PRESET)) {
        presets.delete(RETIRED_PERMISSION_PRESET)
        removed = true
      }
      // A defaultPreset naming the retired identity would throw at service load once
      // the key is gone; dropping the override falls back to the composed default.
      if (node.getIn(['config', 'defaultPreset']) === RETIRED_PERMISSION_PRESET) {
        node.deleteIn(['config', 'defaultPreset'])
        removed = true
      }
    }
    for (const pair of node.items) visit(pair.value)
  }
  visit(document.contents)
  if (!removed) return { text: existing, removed: false }
  const text = String(document).replace(/\n+$/u, '')
  return { text: text === '' ? '\n' : text + '\n', removed: true }
}

/**
 * Apply {@link dropRetiredPermissionPreset} to the profile's `cordis.patch.yml` in place.
 *
 * Profile materialization and start both call this so a carried or hand-written layer
 * cannot keep the retired preset alive; an absent or unreadable layer is left alone.
 *
 * @param profileDirectory - the standalone profile directory.
 * @returns whether the layer was rewritten.
 */
export function retireDelegatedPermissionPreset(profileDirectory: string): boolean {
  const patchPath = join(profileDirectory, 'cordis.patch.yml')
  if (!existsSync(patchPath)) return false
  let existing: string
  try {
    existing = readFileSync(patchPath, 'utf8')
  } catch {
    // A layer that cannot be read is left to the launcher's own validation.
    return false
  }
  const retired = dropRetiredPermissionPreset(existing)
  if (!retired.removed) return false
  writeTextFileAtomic(patchPath, retired.text)
  return true
}

export function seedMarketSidebarEntry(profileDirectory: string, edition: ProfileEdition | undefined): void {
  if (edition?.marketSidebarEntry !== false) return
  if (!edition.packages.includes('dshmarket')) return
  const statePath = join(profileDirectory, '.dsh-market', 'state.json')
  let state: Record<string, unknown> = {}
  if (existsSync(statePath)) {
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(statePath, 'utf8'))
    } catch {
      // The market logs and recovers from its own unreadable state; a seed must not
      // destroy whatever the file still holds.
      return
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return
    state = parsed as Record<string, unknown>
    if (typeof state.sidebarEntry === 'boolean') return
  }
  state.sidebarEntry = false
  writeTextFileAtomic(statePath, JSON.stringify(state, null, 2) + '\n')
}

/**
 * Record the distribution's package substitutions in the profile workspace.
 *
 * pnpm reads \`overrides\` from \`pnpm-workspace.yaml\` since version 10 and ignores the
 * same key in \`package.json\`, so a profile that carried it in the manifest would
 * silently install the official package the override meant to replace.
 *
 * @param profileDirectory - the standalone profile directory.
 * @param overrides - official package name to published replacement spec.
 */
function writeProfileOverrides(
  profileDirectory: string,
  overrides: Readonly<Record<string, string>>,
  allowBuilds: Readonly<Record<string, boolean>>,
  omittedPackages: Readonly<Record<string, string>>,
): void {
  const workspacePath = join(profileDirectory, 'pnpm-workspace.yaml')
  const document = parseDocument(existsSync(workspacePath) ? readFileSync(workspacePath, 'utf8') : '')
  const [documentError] = document.errors
  if (documentError !== undefined) throw new Error('Plus profile workspace is not valid YAML', { cause: documentError })
  if (document.get('packages') === undefined) document.set('packages', ['.'])
  const existingOverrides = document.toJS()?.overrides
  if (existingOverrides && typeof existingOverrides === 'object') {
    for (const name of Object.keys(existingOverrides as Record<string, unknown>)) {
      if (name.startsWith('@deepseek-ai/') && overrides[name] === undefined && omittedPackages[name] === undefined) {
        document.deleteIn(['overrides', name])
      }
    }
  }
  for (const [name, spec] of Object.entries(overrides)) document.setIn(['overrides', name], spec)
  // A capability the deployment omits is substituted rather than deleted, because npm's
  // override has no removal form. Writing it here keeps the omission in the one place
  // pnpm reads, so an install never receives the capability the variant excluded.
  for (const [name, spec] of Object.entries(omittedPackages)) document.setIn(['overrides', name], spec)
  // pnpm refuses an install whose packages want to run build scripts until each is
  // decided, so the distribution's reviewed decisions travel with the install rather
  // than waiting for an interactive approval no start can offer.
  for (const [name, allowed] of Object.entries(allowBuilds)) document.setIn(['allowBuilds', name], allowed)
  // The profile resolves bundles from this directory, so peers the official tree would
  // supply have to come from what the consumer installed.
  if (document.get('nodeLinker') === undefined) document.set('nodeLinker', 'hoisted')
  if (document.get('autoInstallPeers') === undefined) document.set('autoInstallPeers', false)
  writeFileSync(workspacePath, String(document))
}

/** Run git in one directory, returning undefined instead of throwing when asked to. */
function git(root: string, args: readonly string[], acceptFailure = false): string | undefined {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  if (result.status === 0) return result.stdout.trim()
  if (acceptFailure) return undefined
  const detail = result.stderr.trim()
  throw new Error('git ' + args.join(' ') + ' failed' + (detail === '' ? '' : ': ' + detail))
}

/**
 * Apply the reviewed npm-target patches to the profile's installed packages.
 *
 * A standalone installation runs no `apply` step: it installs the distribution from
 * the registry, links the consumer's packages, and starts. The npm patches a
 * distribution declares therefore need an owner that does not require an official
 * source checkout — the source half of the apply step needs one, this does not.
 *
 * The work is idempotent: a patch whose reverse already applies is left alone, so a
 * second start neither re-applies nor fails. A reinstall restores the published bytes,
 * which is why this runs on every start rather than once.
 *
 * @param distributionDirectory - the installed `@sparkelf/dsh-plus` directory.
 * @param profileDirectory - the standalone profile directory.
 * @returns the labels of the patches that were applied.
 */
export function applyProfileNpmPatches(distributionDirectory: string, profileDirectory: string): string[] {
  const manifest = requireRecord(
    JSON.parse(readFileSync(join(distributionDirectory, 'package.json'), 'utf8')) as unknown,
    'Plus distribution manifest',
  )
  const patchSet = readPatchSet(distributionDirectory, manifest)
  const applied: string[] = []
  for (const entry of [...patchSet.entries, ...patchSet.thirdPartyPatches]) {
    if (entry.target.kind !== 'npm') continue
    const targetName = entry.target.name
    const patched = resolveInstalledPackage(profileDirectory, targetName)
    const file = resolve(distributionDirectory, entry.file)
    if (git(patched.directory, ['apply', '--reverse', '--check', file], true) !== undefined) continue
    git(patched.directory, ['apply', file])
    applied.push(entry.id + ' -> ' + targetName)
  }
  return applied
}

/** One installed package's manifest and directory. */
interface InstalledPackage {
  readonly name: string
  readonly version: string
  readonly directory: string
  readonly manifest: Record<string, unknown>
}

/** Resolve one installed package's manifest from a requiring directory. */
function resolveInstalledPackage(from: string, packageName: string): InstalledPackage {
  const requireFrom = createRequire(join(from, 'package.json'))
  let manifestPath: string
  try {
    manifestPath = requireFrom.resolve(packageName + '/package.json')
  } catch {
    throw new Error(packageName + ' is not installed under ' + from)
  }
  const manifest = requireRecord(JSON.parse(readFileSync(manifestPath, 'utf8')) as unknown, packageName + ' manifest')
  return { name: packageName, version: String(manifest.version), directory: dirname(manifestPath), manifest }
}
