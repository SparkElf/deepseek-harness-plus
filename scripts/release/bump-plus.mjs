/**
 * Bump the Plus distribution manifest and only the `packages/plus/*` members whose sources
 * changed since the previous release, refreshing the lockfile afterwards.
 *
 * A release used to move the distribution and every member to one version even when only one
 * member changed. Members keep their own version lines: unchanged members stay at their current
 * version, and only the distribution's range and profile pin for a bumped member move with it.
 *
 * Usage:
 *   node scripts/release/bump-plus.mjs <version> [--dry-run] [--members <dir,dir>] [--since <git-ref>]
 */
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Where the distribution manifest lives, relative to the repository root. */
const MANIFEST_DISTRIBUTION = 'packages/bundle/plus'

const rootDir = fileURLToPath(new URL('../..', import.meta.url))

/**
 * The runtime floor the distribution declares, which its manifests publish as the launcher
 * dependency. Derived rather than restated: a copy here drifts on the first release that
 * raises the floor, and the manifests it regenerates then contradict the distribution.
 *
 * @returns the minimum-only range without its comparator, or an empty string when absent.
 */
export function manifestRuntime() {
  const declared = JSON.parse(readFileSync(resolve(rootDir, MANIFEST_DISTRIBUTION, 'package.json'), 'utf8')).dshPlus.compatibility.dsh
  return /^>=?(.+)$/.exec(declared)?.[1] ?? ''
}

/**
 * Every Plus distribution member present in this repository.
 *
 * Since monorepo consolidation, patches are embedded in `packages/bundle/plus/package.json`
 * (`dshPlus.patchSet`), while `packages/plus/*` holds any workspace Plus add-ons if present.
 *
 * @param root - repository root to scan.
 * @returns repository-relative manifest paths.
 */
export function plusMemberManifests(root = rootDir) {
  return globSync(['packages/bundle/plus/package.json', 'packages/plus/*/package.json'], { cwd: root })
    .filter(path => existsSync(resolve(root, path)))
    .sort()
}

/**
 * Move the reviewed deployment pins of the bumped members to the new version.
 *
 * @param profileDependencies - the reviewed `dshPlus.profile.dependencies` table, mutated in place.
 * @param memberNames - package names of the members being bumped this release.
 * @param version - the version the bumped members take.
 * @returns how many pins moved.
 */
export function syncProfileMemberPins(profileDependencies, memberNames, version) {
  let changed = 0
  for (const name of Object.keys(profileDependencies)) {
    if (!memberNames.has(name) || profileDependencies[name] === version) continue
    profileDependencies[name] = version
    changed += 1
  }
  return changed
}

/**
 * The `packages/plus/*` member directories changed since the previous release commit.
 *
 * The previous release commit is the one that set the distribution's current version, unless a
 * base ref is supplied. Working-tree and untracked changes count too, so a bump can run before
 * the source change is committed.
 *
 * @param root - repository root.
 * @param opts - currentVersion of the distribution and an optional base git ref.
 * @returns member directory basenames, or null when no base commit can be found.
 */
export function changedPlusMemberDirs(root, { currentVersion, baseRef } = {}) {
  const runGit = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  let base = baseRef
  if (base === undefined) {
    if (currentVersion === undefined) return null
    try {
      base = runGit(['log', '-1', '--format=%H', '-S', '"version": "' + currentVersion + '"', '--', 'packages/bundle/plus/package.json'])
    } catch {
      return null
    }
    if (base === '') return null
  } else {
    try {
      base = runGit(['rev-parse', '--verify', base + '^{commit}'])
    } catch {
      return null
    }
  }
  const names = new Set()
  const add = (paths) => {
    for (const path of paths.split('\n')) {
      const match = /^packages\/plus\/([^/]+)\//u.exec(path.trim())
      if (match !== null) names.add(match[1])
    }
  }
  add(runGit(['diff', '--name-only', base, 'HEAD', '--', 'packages/plus']))
  add(runGit(['diff', '--name-only', 'HEAD', '--', 'packages/plus']))
  add(runGit(['ls-files', '--others', '--exclude-standard', '--', 'packages/plus']))
  return names
}

/**
 * Bump the distribution and only the named changed members; leave other members untouched.
 *
 * @param version - the version the distribution and bumped members take.
 * @param dryRun - report the change without writing it.
 * @param opts - repository root and changed member directory basenames.
 * @returns the manifests and tables that changed.
 */
export function bumpPlus(version, dryRun = false, opts = {}) {
  const root = opts.root ?? rootDir
  const changedMembers = opts.changedMembers
  if (changedMembers === undefined) throw new Error('bump-plus: changedMembers is required (pass --members or --since)')
  const changedDirs = new Set(changedMembers)
  const manifests = plusMemberManifests(root)
  const knownDirs = new Set(manifests.map(path => /^packages\/plus\/([^/]+)\//u.exec(path)?.[1]).filter(Boolean))
  for (const dir of changedDirs) {
    if (!knownDirs.has(dir)) throw new Error('bump-plus: --members names no packages/plus member: ' + dir)
  }
  const changed = []
  const changedNames = new Set()
  for (const path of manifests) {
    const manifest = JSON.parse(readFileSync(resolve(root, path), 'utf8'))
    const memberDir = /^packages\/plus\/([^/]+)\//u.exec(path)?.[1]
    if (memberDir !== undefined && !changedDirs.has(memberDir)) continue
    if (memberDir === undefined) continue
    if (manifest.version === version) continue
    changed.push({ path, from: manifest.version, to: version })
    changedNames.add(manifest.name)
    if (dryRun) continue
    const text = readFileSync(resolve(root, path), 'utf8')
    writeFileSync(resolve(root, path), text.replace(/"version": "[^"]+"/u, '"version": "' + version + '"'))
  }
  const distributionPath = 'packages/bundle/plus/package.json'
  const distribution = JSON.parse(readFileSync(resolve(root, distributionPath), 'utf8'))
  const versionChanged = distribution.version !== version
  if (versionChanged) changed.push({ path: distributionPath, from: distribution.version, to: version })
  let rangesChanged = 0
  for (const name of Object.keys(distribution.dependencies ?? {})) {
    if (!changedNames.has(name)) continue
    const current = distribution.dependencies[name]
    // Plugin dependencies are caret ranges in the published bundle; workspace members keep
    // their historical minimum range. Preserve whichever form the manifest already uses.
    let spec = 'workspace:>=' + version
    if (typeof current === 'string') {
      if (current.startsWith('^')) spec = '^' + version
      else if (current.startsWith('npm:')) {
        const at = current.lastIndexOf('@')
        if (at > 4) spec = current.slice(0, at + 1) + '^' + version
      }
    }
    if (distribution.dependencies[name] === spec) continue
    distribution.dependencies[name] = spec
    rangesChanged += 1
  }
  if (rangesChanged > 0) {
    changed.push({ path: distributionPath, from: 'member ranges', to: String(rangesChanged) + ' -> ' + version })
  }
  const profileDependencies = distribution.dshPlus?.profile?.dependencies ?? {}
  const pinsChanged = syncProfileMemberPins(profileDependencies, changedNames, version)
  if (pinsChanged > 0) {
    changed.push({ path: distributionPath, from: 'profile member pins', to: String(pinsChanged) + ' -> ' + version })
  }
  if ((versionChanged || rangesChanged > 0 || pinsChanged > 0) && !dryRun) {
    distribution.version = version
    writeFileSync(resolve(root, distributionPath), JSON.stringify(distribution, null, 2) + '\n')
  }
  return changed
}

function main() {
  const argv = process.argv.slice(2)
  const dryRun = argv.includes('--dry-run')
  let version
  let baseRef
  let explicitMembers
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--dry-run') continue
    if (arg === '--since') { baseRef = argv[i + 1]; i += 1; continue }
    if (arg === '--members') {
      explicitMembers = String(argv[i + 1] ?? '').split(',').map(s => s.trim()).filter(Boolean)
      i += 1
      continue
    }
    if (arg.startsWith('--')) throw new Error('bump-plus: unknown option ' + arg)
    if (version === undefined) { version = arg; continue }
    throw new Error('bump-plus: unexpected argument ' + arg)
  }
  if (version === undefined) throw new Error('usage: bump-plus.mjs <version> [--dry-run] [--members <dir,dir>] [--since <git-ref>]')
  const currentVersion = JSON.parse(readFileSync(resolve(rootDir, MANIFEST_DISTRIBUTION, 'package.json'), 'utf8')).version
  const detectedMembers = explicitMembers ?? changedPlusMemberDirs(rootDir, { currentVersion, baseRef })
  if (detectedMembers === null) {
    throw new Error('bump-plus: cannot find the previous release commit to tell which members changed; pass --since <ref> or --members <dir,dir>')
  }
  const members = Array.isArray(detectedMembers) ? detectedMembers : [...detectedMembers]
  const manifests = plusMemberManifests()
  const changed = bumpPlus(version, dryRun, { changedMembers: members })
  console.log('bump-plus: ' + (dryRun ? 'would set ' : 'set ') + changed.length + ' change(s); changed member(s): ' + (members.length === 0 ? '(none)' : members.join(', ')) + '; manifests: ' + String(manifests.length))
  for (const entry of changed) console.log('  ' + entry.path + ': ' + entry.from + ' -> ' + entry.to)
  if (dryRun) return
  const run = (command, args, name) => {
    execFileSync(command, args, { cwd: rootDir, stdio: 'inherit' })
    console.log('bump-plus: ' + name)
  }
  run('pnpm', ['install', '--lockfile-only'], 'lockfile updated')
}

if (process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  main()
}
