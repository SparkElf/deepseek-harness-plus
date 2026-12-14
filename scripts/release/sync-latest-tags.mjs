#!/usr/bin/env node
/**
 * Keep the npm `latest` dist-tag of every repaired/plus-line package on its newest published
 * version, so a tagless `npm install <pkg>` resolves the current compatible build instead of a
 * stale one that a newer baseline rejects.
 *
 * Policy (2026-12-14 lead decision, recorded in
 * .agents/notes/implemented/process/2026-12-14-plus-latest-tag-policy.md):
 * - Deployments (release mirrors, workspace images, profiles) keep explicit version pins; this
 *   module only moves registry dist-tags and never publishes or unpublishes anything.
 * - The distribution bundle `@sparkelf/dsh-plus` is exempt: its `latest` stays frozen at
 *   0.2.9-alpha.253 by product release-channel decision, and the `alpha` tag carries the new line.
 * - "Newest compatible version" is the semver-highest published version of the package: every
 *   published version in these populations is a gated build of our release flow, and the highest
 *   one is the line the current baseline ships.
 *
 * Usage:
 *   node scripts/release/sync-latest-tags.mjs [--check] [--dry-run] [--registry <url>] [--names <a,b,c>]
 *
 * --check reports drift and exits 1 without writing; --dry-run prints the planned moves without
 * writing; the default applies them with `npm dist-tag add`.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import semver from 'semver'

/** Registry every tag move targets unless a caller overrides it. */
export const DEFAULT_REGISTRY = 'https://registry.npmjs.org'

/** The distribution bundle whose `latest` is a product release-channel decision, not a sync target. */
export const BUNDLE_NAME = '@sparkelf/dsh-plus'

/** The version the bundle's `latest` stays frozen at while the `alpha` tag carries the new line. */
export const BUNDLE_FROZEN_LATEST = '0.2.9-alpha.253'

/** Packages whose `latest` this module must never move. */
export const LATEST_TAG_EXEMPT = new Set([BUNDLE_NAME])

/**
 * The semver-highest published version, prereleases included.
 *
 * @param versions - every published version of one package.
 * @returns the highest version, or undefined when nothing is published.
 */
export function newestVersion(versions) {
  if (versions.length === 0) return undefined
  return semver.rsort([...versions])[0]
}

/**
 * Plan the `latest` moves for a set of registry packuments.
 *
 * @param packuments - rows of { name, distTags, versions } read from the registry.
 * @returns one { name, from, to } row per package whose `latest` is not its newest version;
 *   exempt packages and packages with no published versions never appear.
 */
export function planLatestMoves(packuments) {
  const moves = []
  for (const { name, distTags, versions } of packuments) {
    if (LATEST_TAG_EXEMPT.has(name)) continue
    const to = newestVersion(versions ?? [])
    if (to === undefined) continue
    const from = distTags?.latest ?? null
    if (from === to) continue
    moves.push({ name, from, to })
  }
  return moves
}

/** Read one manifest, returning undefined when the directory holds none. */
function readManifest(directory) {
  const path = join(directory, 'package.json')
  if (!existsSync(path)) return undefined
  return JSON.parse(readFileSync(path, 'utf8'))
}

/**
 * The plus-line package names: publishable downstream plugins and packages/plus members.
 *
 * @param rootDir - monorepo root.
 * @returns deduplicated package names in sorted order, private packages excluded.
 */
export function plusLineNames(rootDir) {
  const names = new Set()
  const pluginsRoot = join(rootDir, 'downstream/packages/plugins')
  if (existsSync(pluginsRoot)) {
    for (const entry of readdirSync(pluginsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const manifest = readManifest(join(pluginsRoot, entry.name))
      if (manifest === undefined || manifest.private === true) continue
      if (typeof manifest.name !== 'string' || !manifest.name.startsWith('@sparkelf/')) continue
      if (manifest.scripts?.build === undefined) continue
      names.add(manifest.name)
    }
  }
  const membersRoot = join(rootDir, 'packages/plus')
  if (existsSync(membersRoot)) {
    for (const entry of readdirSync(membersRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const manifest = readManifest(join(membersRoot, entry.name))
      if (manifest === undefined || manifest.private === true) continue
      if (typeof manifest.name !== 'string' || !manifest.name.startsWith('@sparkelf/')) continue
      names.add(manifest.name)
    }
  }
  return [...names].sort()
}

/**
 * The patched-official package names, derived from the distribution patchSet.
 *
 * The republish layer is retired: official packages are source-linked by `dsh-plus apply` rather
 * than republished, so the patched workspace roster lives in `dshPlus.patchSet` (the `dsh-source`
 * entries' `target.packages`), not in a separate republish list. The scope-rewritten `@sparkelf/`
 * names identify the historical republished builds whose `latest` this policy still tracks; a name
 * with no published version is skipped at fetch time.
 *
 * @param rootDir - monorepo root whose Plus manifest carries the patchSet.
 * @returns the scope-rewritten names, deduplicated and sorted.
 */
export function repairedOfficialNames(rootDir) {
  const manifest = JSON.parse(readFileSync(join(rootDir, 'packages/bundle/plus/package.json'), 'utf8'))
  const entries = manifest.dshPlus?.patchSet?.entries ?? []
  const names = new Set()
  for (const entry of entries) {
    if (entry.target?.kind !== 'dsh-source') continue
    for (const pkg of entry.target.packages ?? []) {
      if (typeof pkg === 'string' && pkg.startsWith('@deepseek-ai/')) {
        names.add(pkg.replace(/^@deepseek-ai\//, '@sparkelf/'))
      }
    }
  }
  return [...names].sort()
}

/**
 * Read one package's abbreviated packument (dist-tags and version list).
 *
 * @param name - package name.
 * @param registry - registry base URL.
 * @returns { name, distTags, versions }, or { name, missing: true } when unpublished.
 */
export async function fetchPackument(name, registry) {
  const url = registry.replace(/\/$/, '') + '/' + name.replace('/', '%2f')
  const response = await fetch(url, { headers: { accept: 'application/vnd.npm.install-v1+json' } })
  if (response.status === 404) return { name, missing: true }
  if (!response.ok) throw new Error('sync-latest-tags: ' + name + ' packument HTTP ' + String(response.status))
  const doc = await response.json()
  return { name, distTags: doc['dist-tags'] ?? {}, versions: Object.keys(doc.versions ?? {}) }
}

/**
 * Move every stale `latest` in the set to its newest published version.
 *
 * @param options - { names, registry?, dryRun?, log? }: the names to sync, a registry override,
 *   a plan-only flag, and an optional line logger (defaults to console.log).
 * @returns { moves, applied, missing } — the planned moves, the moves written, and unpublished names.
 * @throws when any `npm dist-tag add` fails; the error names every failed package.
 */
export async function syncLatestTags({ names, registry = DEFAULT_REGISTRY, dryRun = false, log = console.log }) {
  const packuments = []
  const missing = []
  let next = 0
  async function worker() {
    while (next < names.length) {
      const index = next
      next += 1
      const doc = await fetchPackument(names[index], registry)
      if (doc.missing) missing.push(doc.name)
      else packuments.push(doc)
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, names.length) }, worker))
  const moves = planLatestMoves(packuments)
  let applied = 0
  const failures = []
  for (const move of moves) {
    if (dryRun) {
      log('sync-latest-tags: would move ' + move.name + ' latest ' + String(move.from) + ' -> ' + move.to)
      continue
    }
    try {
      execFileSync('npm', ['dist-tag', 'add', move.name + '@' + move.to, 'latest', '--registry', registry], { stdio: 'inherit' })
    } catch (error) {
      // The aggregated throw below names every failure; one failed move must not hide the rest.
      failures.push(move.name + ': ' + String(error.message))
      continue
    }
    applied += 1
    log('sync-latest-tags: ' + move.name + ' latest ' + String(move.from) + ' -> ' + move.to)
  }
  if (failures.length > 0) {
    throw new Error('sync-latest-tags: failed to move latest for ' + failures.join('; '))
  }
  return { moves, applied, missing }
}

/** Parse the CLI options. */
function parseArgs(argv) {
  let check = false
  let dryRun = false
  let registry = process.env.DSH_PUBLISH_REGISTRY ?? DEFAULT_REGISTRY
  let names
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--check') { check = true; continue }
    if (argv[index] === '--dry-run') { dryRun = true; continue }
    if (argv[index] === '--registry') { registry = argv[index + 1]; index += 1; continue }
    if (argv[index] === '--names') { names = argv[index + 1].split(','); index += 1; continue }
    throw new Error('sync-latest-tags: unknown option ' + argv[index])
  }
  return { check, dryRun, registry, names }
}

async function main() {
  const { check, dryRun, registry, names } = parseArgs(process.argv.slice(2))
  const rootDir = resolve(fileURLToPath(new URL('../..', import.meta.url)))
  const population = names ?? [...plusLineNames(rootDir), ...repairedOfficialNames(rootDir)]
  const { moves, applied, missing } = await syncLatestTags({ names: population, registry, dryRun: dryRun || check })
  for (const name of missing) console.log('sync-latest-tags: unpublished, skipped ' + name)
  // The bundle is never moved; a drifted frozen value is reported so the release-channel
  // decision stays visible instead of silently rotting.
  const bundle = await fetchPackument(BUNDLE_NAME, registry)
  if (!bundle.missing && bundle.distTags.latest !== BUNDLE_FROZEN_LATEST) {
    console.error('sync-latest-tags: bundle latest is ' + String(bundle.distTags.latest) + ', expected frozen ' + BUNDLE_FROZEN_LATEST)
    if (check) process.exitCode = 1
  }
  if (check) {
    if (moves.length > 0) {
      console.error('sync-latest-tags: ' + String(moves.length) + ' package(s) with stale latest')
      process.exitCode = 1
    } else {
      console.log('sync-latest-tags: every latest is its newest published version (bundle exempt)')
    }
    return
  }
  console.log('sync-latest-tags: ' + String(applied) + ' latest tag(s) moved, ' + String(moves.length) + ' planned')
}

if (process.argv[1] !== undefined
  && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
