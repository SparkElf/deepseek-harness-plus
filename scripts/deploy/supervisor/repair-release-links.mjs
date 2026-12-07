#!/usr/bin/env node
/**
 * Release link integrity gate: every workspace copy in a release resolves its declared dependencies.
 *
 * A profile `pnpm install` reconciles the profile's hoisted graph against the union links that point
 * into the release sources. When the profile manifest changed since the last install, that reconcile
 * replaces a union symlink with the registry copy and removes the linked release directory's own
 * `node_modules`. Measured 2026-12-07 on a minimal fixture: after the profile manifest gained a
 * dependency, the re-install deleted `packages/util/values/node_modules` outright; plus-134 needed
 * 1321 workspace links and 17 nested-copy links restored by hand before it could boot. The release
 * then starts to a REFUSED interlock, or every tool call fails on an unresolved import.
 *
 * This walks the release's own workspace packages and the nested installed copies of them, restores
 * each missing or broken link from the pnpm topology (workspace source, then release root
 * `node_modules`, then profile `node_modules`, then the `.pnpm` virtual store), and REFUSES when a
 * hard dependency of a platform-supported package has no source anywhere. Peer and optional
 * dependencies are restored when a source exists but never refuse: `autoInstallPeers: false` and
 * platform-optional packages leave them legitimately absent.
 *
 * The caller decides whether repair is safe. `preflight-start.mjs` runs it on the tree about to
 * start; `dsh-plus-build` runs it after the root install on a mirror it first proves is not in use.
 * This script itself does not check liveness, because the release a starting unit names is "in use"
 * by its own ExecStart yet must still be repaired.
 *
 * Exit codes: 0 healthy or repaired, 1 REFUSED (a hard dependency is unresolvable, or `--check`
 * found links to restore), 2 usage error.
 *
 * Usage: repair-release-links.mjs --release <dir> [--profile <dir>] [--check] [--json]
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync, unlinkSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const argv = process.argv.slice(2)
let release
let profile
let check = false
let asJson = false
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === '--release') { release = resolve(argv[i + 1]); i += 1; continue }
  if (argv[i] === '--profile') { profile = resolve(argv[i + 1]); i += 1; continue }
  if (argv[i] === '--check') { check = true; continue }
  if (argv[i] === '--json') { asJson = true; continue }
  console.error('unknown option: ' + argv[i])
  process.exit(2)
}
if (release === undefined) {
  console.error('usage: repair-release-links.mjs --release <dir> [--profile <dir>] [--check] [--json]')
  process.exit(2)
}
if (!existsSync(release)) {
  console.error('release root does not exist: ' + release)
  process.exit(2)
}
if (profile === undefined) {
  const candidate = join(release, 'profiles', 'plus')
  if (existsSync(candidate)) profile = candidate
}

/**
 * Every package the release ships, keyed by its manifest name.
 *
 * The directory name is not always the package name, so the manifest decides. The walk stops at a
 * manifest and never descends into `node_modules`, mirroring the workspace roster under `packages/`,
 * `vendor/` and `apps/`.
 * @param root - release root.
 * @returns package name to source directory.
 */
function collectSources(root) {
  const found = new Map()
  const scan = (dir, depth) => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return } // an absent root ships nothing
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const child = join(dir, entry.name)
      const manifest = join(child, 'package.json')
      if (existsSync(manifest)) {
        try {
          const parsed = JSON.parse(readFileSync(manifest, 'utf8'))
          if (typeof parsed.name === 'string') found.set(parsed.name, child)
        } catch { /* an unreadable manifest is not a package */ }
        continue
      }
      if (depth < 2) scan(child, depth + 1)
    }
  }
  for (const name of ['packages', 'vendor', 'apps']) scan(join(root, name), 0)
  return found
}

/**
 * Whether pnpm would install this manifest on the current platform.
 *
 * A package whose `os`/`cpu` excludes this host is skipped by the install, so its dependency links
 * are legitimately absent and must not be counted as a defect.
 * @param manifest - parsed package manifest.
 * @returns true when the host satisfies the manifest's platform fields.
 */
function platformSupported(manifest) {
  const matches = (field, value) => {
    const allowed = manifest[field]
    if (!Array.isArray(allowed) || allowed.length === 0) return true
    const negated = allowed.filter(entry => entry.startsWith('!'))
    const positive = allowed.filter(entry => !entry.startsWith('!'))
    if (negated.some(entry => entry.slice(1) === value)) return false
    return positive.length === 0 || positive.includes(value)
  }
  return matches('os', process.platform) && matches('cpu', process.arch)
}

const sources = collectSources(release)

/**
 * The workspace sources plus every nested installed copy of a shipped package.
 *
 * A nested copy is a real directory under an owned package's `node_modules` whose manifest name the
 * release also ships (for example an installed `dsh-session-format-v0-to-v1` beside the workspace
 * source). pnpm manages registry dependencies the release does not ship, so those are left alone.
 * Symlinked workspace dependencies resolve through their source's own `node_modules` and are not
 * copies. The seen set bounds the walk against cyclic nesting.
 */
const nestedCopies = []
const owned = [...sources.values()]
const seen = new Set()
for (const dir of owned) { try { seen.add(realpathSync(dir)) } catch { seen.add(dir) } }
const queue = [...owned]
while (queue.length > 0) {
  const dir = queue.shift()
  const modules = join(dir, 'node_modules')
  let entries
  try { entries = readdirSync(modules, { withFileTypes: true }) } catch { continue } // no node_modules: nothing nested
  const candidates = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.name.startsWith('@')) {
      let scoped
      try { scoped = readdirSync(join(modules, entry.name), { withFileTypes: true }) } catch { continue }
      for (const child of scoped) candidates.push(join(modules, entry.name, child.name))
    } else candidates.push(join(modules, entry.name))
  }
  for (const candidate of candidates) {
    let stat
    try { stat = lstatSync(candidate) } catch { continue }
    if (!stat.isDirectory()) continue // a symlink resolves through its target; a file is not a package
    let manifest
    try { manifest = JSON.parse(readFileSync(join(candidate, 'package.json'), 'utf8')) } catch { continue }
    if (typeof manifest.name !== 'string' || !sources.has(manifest.name)) continue
    let real
    try { real = realpathSync(candidate) } catch { continue }
    if (seen.has(real)) continue
    seen.add(real)
    nestedCopies.push(candidate)
    queue.push(candidate)
  }
}

/** The `.pnpm` virtual store listing, read once. */
let pnpmEntries
function virtualStore() {
  if (pnpmEntries === undefined) {
    try { pnpmEntries = readdirSync(join(release, 'node_modules', '.pnpm')).sort() } catch { pnpmEntries = [] }
  }
  return pnpmEntries
}

const resolved = new Map()
/**
 * Resolve a dependency name to a real directory through the pnpm topology.
 *
 * A shipped name resolves to its workspace source first, so every consumer links one module
 * instance. Other names try the release root, the profile, then the virtual store.
 * @param name - dependency package name.
 * @returns the real source directory, or undefined when no source exists.
 */
function resolveSource(name) {
  if (resolved.has(name)) return resolved.get(name)
  let found
  const candidates = []
  const source = sources.get(name)
  if (source !== undefined) candidates.push(source)
  candidates.push(join(release, 'node_modules', name))
  if (profile !== undefined) candidates.push(join(profile, 'node_modules', name))
  for (const candidate of candidates) {
    try { if (existsSync(candidate)) { found = realpathSync(candidate); break } } catch { /* a broken candidate is not a source */ }
  }
  if (found === undefined) {
    const prefix = name.replace('/', '+') + '@'
    for (const entry of virtualStore()) {
      if (!entry.startsWith(prefix)) continue
      const candidate = join(release, 'node_modules', '.pnpm', entry, 'node_modules', name)
      try { if (existsSync(candidate)) { found = realpathSync(candidate); break } } catch { /* keep scanning */ }
    }
  }
  resolved.set(name, found)
  return found
}

const added = []
const replaced = []
const unresolvedHard = []
const unresolvedSoft = []
let skippedPlatform = 0

/**
 * Restore one owned package's declared dependency links.
 * @param dir - the package directory (workspace source or nested copy).
 */
function repairPackage(dir) {
  let manifest
  try { manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) } catch { return } // unreadable: nothing to repair
  if (!platformSupported(manifest)) { skippedPlatform += 1; return }
  const relativeDir = relative(release, dir)
  const hard = new Set(Object.keys(manifest.dependencies ?? {}))
  const names = new Set([
    ...hard,
    ...Object.keys(manifest.peerDependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ])
  for (const name of names) {
    const link = join(dir, 'node_modules', name)
    let stat
    try { stat = lstatSync(link) } catch { stat = undefined }
    let broken = false
    if (stat !== undefined) {
      if (stat.isDirectory()) continue // an installed copy resolves
      if (stat.isSymbolicLink()) {
        try { realpathSync(link); continue } catch { broken = true } // a broken link is repaired below
      } else continue // a non-directory, non-link entry is not this gate's to replace
    }
    const source = resolveSource(name)
    if (source === undefined) {
      if (hard.has(name)) unresolvedHard.push({ package: relativeDir, name })
      else unresolvedSoft.push({ package: relativeDir, name })
      continue
    }
    if (check) { added.push({ package: relativeDir, name, source: relative(release, source) }); continue }
    mkdirSync(dirname(link), { recursive: true })
    if (broken) unlinkSync(link)
    symlinkSync(relative(dirname(link), source), link, 'dir')
    const record = { package: relativeDir, name, source: relative(release, source) }
    if (broken) replaced.push(record)
    else added.push(record)
  }
}

for (const dir of [...owned, ...nestedCopies]) repairPackage(dir)

const refused = unresolvedHard.length > 0
const report = {
  release,
  profile: profile ?? null,
  packagesScanned: owned.length + nestedCopies.length,
  nestedCopies: nestedCopies.length,
  skippedPlatform,
  linksAdded: added.length,
  linksReplaced: replaced.length,
  unresolvedHard,
  unresolvedSoft,
  refused,
  check,
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2))
} else {
  for (const record of [...added, ...replaced]) {
    console.log('  ' + (check ? 'would link ' : 'linked ') + record.name + ' -> ' + record.source + ' into ' + record.package)
  }
  console.log('repair-release-links: packages=' + report.packagesScanned + ' nestedCopies=' + nestedCopies.length +
    ' skippedPlatform=' + skippedPlatform + ' ' + (check ? 'wouldLink=' : 'linksAdded=') + added.length +
    ' linksReplaced=' + replaced.length + ' unresolvedHard=' + unresolvedHard.length + ' unresolvedSoft=' + unresolvedSoft.length)
  for (const entry of unresolvedHard) console.log('  MISS ' + entry.name + ' (hard dependency of ' + entry.package + ')')
  for (const entry of unresolvedSoft.slice(0, 10)) console.log('  soft-absent ' + entry.name + ' (' + entry.package + ')')
  if (refused) console.log('RESULT: REFUSED - a hard dependency has no source; the release cannot resolve it')
  else if (check) console.log(added.length + replaced.length > 0 ? 'RESULT: links missing' : 'RESULT: healthy')
  else console.log(added.length + replaced.length > 0 ? 'RESULT: repaired' : 'RESULT: healthy')
}

if (check) process.exit(added.length + replaced.length > 0 || refused ? 1 : 0)
process.exit(refused ? 1 : 0)
