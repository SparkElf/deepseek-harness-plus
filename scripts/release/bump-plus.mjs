/**
 * Bump the Plus distribution manifest (and any `packages/plus/*` members if present) to one version
 * and refresh what depends on them in the lockfile.
 *
 * Usage:
 *   node scripts/release/bump-plus.mjs <version> [--dry-run]
 */
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Where the distribution manifest lives, relative to the repository root. */
const MANIFEST_DISTRIBUTION = 'packages/bundle/plus'

const root = fileURLToPath(new URL('../..', import.meta.url))

/**
 * The runtime floor the distribution declares, which its manifests publish as the launcher
 * dependency. Derived rather than restated: a copy here drifts on the first release that
 * raises the floor, and the manifests it regenerates then contradict the distribution.
 *
 * @returns the minimum-only range without its comparator, or an empty string when absent.
 */
export function manifestRuntime() {
  const declared = JSON.parse(readFileSync(resolve(root, MANIFEST_DISTRIBUTION, 'package.json'), 'utf8')).dshPlus.compatibility.dsh
  return /^>=?(.+)$/.exec(declared)?.[1] ?? ''
}

/**
 * Every Plus distribution member present in this repository.
 *
 * Since monorepo consolidation, patches are embedded in `packages/bundle/plus/package.json`
 * (`dshPlus.patchSet`), while `packages/plus/*` holds any workspace Plus add-ons if present.
 *
 * @returns repository-relative manifest paths.
 */
export function plusMemberManifests() {
  return globSync(['packages/bundle/plus/package.json', 'packages/plus/*/package.json'], { cwd: root })
    .filter(path => existsSync(resolve(root, path)))
    .sort()
}

/**
 * Rewrite every member's version to \`version\`.
 *
 * @param version - the version the whole family takes.
 * @param dryRun - report the change without writing it.
 * @returns the paths whose version changed.
 */
/**
 * Move the reviewed deployment pins on plus-family members to the family version.
 * A concrete pin left at an older version names a release the registry may not carry, so a
 * registry install fails NO_MATCHING. Only plus-family members move; downstream plugins on
 * their own version lines stay untouched.
 * @param profileDependencies - the reviewed `dshPlus.profile.dependencies` table, mutated in place.
 * @param memberNames - plus-family member package names.
 * @param version - the version the whole family takes.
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

export function bumpPlus(version, dryRun) {
  const changed = []
  for (const path of plusMemberManifests()) {
    const manifest = JSON.parse(readFileSync(resolve(root, path), 'utf8'))
    if (manifest.version === version) continue
    changed.push({ path, from: manifest.version, to: version })
    if (dryRun) continue
    const text = readFileSync(resolve(root, path), 'utf8')
    writeFileSync(resolve(root, path), text.replace(/"version": "[^"]+"/u, '"version": "' + version + '"'))
  }
  // The distribution's ranges on its own patch packages move with the family. A range left
  // behind names an older prerelease, which npm then installs in preference to the one being
  // published — and those older patches declare the previous official base, so \`apply\`
  // finds no variant matching the source it was pointed at.
  // Every member counts, not only the patch packages. A range on a plugin or on the skill
  // center pins the deployment to whatever release first satisfied it: a minimum-only range
  // like >=0.2.0-rc.9 is satisfied by every later prerelease, so an upgrade installed the new
  // distribution and kept the old plugin beside it. The member list is the same authority the
  // versions above come from, so no member can be forgotten here.
  const memberNames = new Set(plusMemberManifests().map(path =>
    JSON.parse(readFileSync(resolve(root, path), 'utf8')).name))
  const distributionPath = 'packages/bundle/plus/package.json'
  const distribution = JSON.parse(readFileSync(resolve(root, distributionPath), 'utf8'))
  let rangesChanged = 0
  for (const name of Object.keys(distribution.dependencies ?? {})) {
    if (!memberNames.has(name)) continue
    const spec = 'workspace:>=' + version
    if (distribution.dependencies[name] === spec) continue
    distribution.dependencies[name] = spec
    rangesChanged += 1
  }
  if (rangesChanged > 0) {
    changed.push({ path: distributionPath, from: 'member ranges', to: String(rangesChanged) + ' -> ' + version })
  }
  // The reviewed deployment pins on plus-family members move with the family too. A concrete
  // profile.dependencies pin left at the old version names a release the registry may not carry
  // (the old plus-line was only ever staged locally), so a registry install fails NO_MATCHING.
  // Only plus-family members move; downstream plugins on their own version lines stay untouched.
  const profileDependencies = distribution.dshPlus?.profile?.dependencies ?? {}
  const pinsChanged = syncProfileMemberPins(profileDependencies, memberNames, version)
  if (pinsChanged > 0) {
    changed.push({ path: distributionPath, from: 'profile member pins', to: String(pinsChanged) + ' -> ' + version })
  }
  if ((rangesChanged > 0 || pinsChanged > 0) && !dryRun) {
    const updated = JSON.parse(readFileSync(resolve(root, distributionPath), 'utf8'))
    for (const [name, value] of Object.entries(distribution.dependencies)) updated.dependencies[name] = value
    for (const [name, value] of Object.entries(profileDependencies)) updated.dshPlus.profile.dependencies[name] = value
    writeFileSync(resolve(root, distributionPath), JSON.stringify(updated, null, 2) + '\n')
  }
  return changed
}

function main() {
  const argv = process.argv.slice(2)
  const dryRun = argv.includes('--dry-run')
  const version = argv.find(argument => !argument.startsWith('--'))
  if (version === undefined) throw new Error('usage: bump-plus.mjs <version> [--dry-run]')
  const members = plusMemberManifests()
  const changed = bumpPlus(version, dryRun)
  const label = changed.length + ' of ' + String(members.length) + ' member(s)'
  console.log('bump-plus: ' + (dryRun ? 'would set ' : 'set ') + label + ' to ' + version)
  for (const entry of changed) console.log('  ' + entry.path + ': ' + entry.from + ' -> ' + entry.to)
  if (dryRun) return
  const run = (command, args, name) => {
    execFileSync(command, args, { cwd: root, stdio: 'inherit' })
    console.log('bump-plus: ' + name)
  }
  run('pnpm', ['install', '--lockfile-only'], 'lockfile updated')
}

if (process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  main()
}
