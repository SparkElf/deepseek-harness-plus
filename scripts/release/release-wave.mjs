#!/usr/bin/env node
/**
 * Publish a Plus release as one wave instead of hand-run sequences.
 *
 * The publishers already exist and are correct on their own:
 *   plugins/publish-package.mjs     each downstream plugin (the plus-line)
 *   publish-plus.mjs                the @sparkelf/dsh-plus distribution
 * What a release lost when a human ran them in sequence was the joins: knowledge-base and
 * cockpit-3d-generator were published as their own late wave, the registry readback happened
 * once per wave (or not at all), and registry.npmmirror.com was synced package-by-package as
 * each wave finished. This conductor runs the independent waves in parallel, then does ONE
 * readback sweep over the whole member set and ONE npmmirror sync pass.
 *
 * The republish wave is retired: #931 returned the patched official workspaces to `dsh-plus apply`
 * against the source checkout, so officials are source-linked, never republished as @sparkelf
 * aliases. `republish` is rejected here so a stale invocation cannot revive the retired publisher.
 *
 * Wave dependency: `plus` publishes the distribution whose profile pins name the plugin and member
 * versions, so it runs after the other three. `plus-line`, `kb-cockpit`, and `plus-members` are
 * independent package sets and run in parallel. `plus-line` is every downstream plugin EXCEPT
 * knowledge-base and cockpit-3d-generator, which form the `kb-cockpit` wave; `plus-members` is the
 * `packages/plus/*` plus-only members. The three partitions are disjoint (downstream plugins vs the
 * two named plugins vs packages/plus members) so no package is published twice. publish-plus.mjs is
 * invoked WITHOUT --with-plugins for the same reason.
 *
 * Failure is a marker, not a rollback: npm publication cannot be unpublished, so a wave that
 * fails writes `.release-wave-state.json` naming every member's status and exits non-zero
 * WITHOUT running the readback or the sync (a partial wave must not be synced as if complete).
 * Re-running with the same --state resumes: waves already published are skipped, and a member
 * whose version the registry already holds (npm E409 "Cannot publish over previously
 * published/staged version") is classified as already published instead of failing the wave.
 * The readback sweep still proves serving and `latest`; when any member was E409-skipped the
 * conductor also runs the latest-tag sync an interrupted publish-plus tail never reached.
 *
 * Usage:
 *   node scripts/release/release-wave.mjs [--tag alpha] [--dry-run]
 *     [--waves plus-line,kb-cockpit,plus-members,plus] [--concurrency 4] [--state <path>] [--skip-sync]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { distributionSyncNames, syncLatestTags } from './sync-latest-tags.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const rootDir = resolve(here, '../..')
const REGISTRY = process.env.DSH_PUBLISH_REGISTRY ?? 'https://registry.npmjs.org'
const MIRROR_REGISTRY = 'https://registry.npmmirror.com'
/** The two plugins that form their own wave; plus-line excludes them so the partition is disjoint. */
export const KB_COCKPIT = ['knowledge-base', 'cockpit-3d-generator']
/** npm's E409 publish conflict: the registry already holds this version (published or staged). */
const ALREADY_PUBLISHED_CONFLICT = /Cannot publish over previously (?:published|staged) version/u

/**
 * Run one command, capturing both streams; never throws on non-zero (the conductor decides).
 * @param {string} command - executable name.
 * @param {string[]} args - command arguments.
 * @param {object} [opts] - extra spawnSync options.
 * @returns {{status: number|null, stdout: string, stderr: string}} the captured outcome.
 */
export function attempt(command, args, opts = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts })
  if (result.error !== undefined) throw result.error
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/**
 * Downstream plugin directories: @sparkelf scope, not private, with a build script (publish-plus.mjs's rule).
 * @param {string} [root] - repository root holding downstream/packages/plugins.
 * @returns {Array<{dir:string,name:string,version:string,base:string}>} publishable plugins sorted by directory.
 */
export function pluginDirectories(root = rootDir) {
  const pluginsRoot = resolve(root, 'downstream/packages/plugins')
  if (!existsSync(pluginsRoot)) return []
  const dirs = []
  for (const entry of readdirSync(pluginsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(pluginsRoot, entry.name)
    const manifestPath = join(dir, 'package.json')
    if (!existsSync(manifestPath)) continue
    const manifest = readJson(manifestPath)
    if (manifest.private === true) continue
    if (typeof manifest.name !== 'string' || !manifest.name.startsWith('@sparkelf/')) continue
    if (manifest.scripts?.build === undefined) continue
    dirs.push({ dir, name: manifest.name, version: manifest.version, base: entry.name })
  }
  return dirs.sort((left, right) => left.dir.localeCompare(right.dir))
}

/**
 * Plus member directories: `packages/plus/*` non-private `@sparkelf` packages.
 *
 * These are the plus-only members the distribution mounts (mcp-server, bot-agent, proactive-toggle,
 * ui-skill-center, web-runtime-compat, backup, mcp-credentials, omitted, web-search-mixed). Unlike
 * downstream plugins they carry no build script, so the build-script rule does not apply. The
 * derivation mirrors the `packages/plus` branch of `plusLineNames` in sync-latest-tags.mjs — the
 * single source of the publishable plus-line population — so the conductor and the latest-tag policy
 * agree on the member set.
 * @param {string} [root] - repository root holding packages/plus.
 * @returns {Array<{dir:string,name:string,version:string,base:string}>} publishable members sorted by directory.
 */
export function plusMemberDirectories(root = rootDir) {
  const membersRoot = resolve(root, 'packages/plus')
  if (!existsSync(membersRoot)) return []
  const dirs = []
  for (const entry of readdirSync(membersRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(membersRoot, entry.name)
    const manifestPath = join(dir, 'package.json')
    if (!existsSync(manifestPath)) continue
    const manifest = readJson(manifestPath)
    if (manifest.private === true) continue
    if (typeof manifest.name !== 'string' || !manifest.name.startsWith('@sparkelf/')) continue
    dirs.push({ dir, name: manifest.name, version: manifest.version, base: entry.name })
  }
  return dirs.sort((left, right) => left.dir.localeCompare(right.dir))
}

/**
 * Compute the wave plan: each wave's command(s) and the members it publishes.
 * @param {object} opts - tag, selected waves, state dir, repository root.
 * @returns {Array<{id:string, members:Array<{name:string,version:string}>, commands:Array<{args:string[],env?:object}>}>}
 */
export function computeWaves(opts) {
  const { tag = 'alpha', waves, root = rootDir } = opts
  const plugins = pluginDirectories(root)
  const plusManifest = readJson(resolve(root, 'packages/bundle/plus/package.json'))
  const plan = []
  const wanted = new Set(waves)

  // The republish publisher is retired (#931); refuse it so a stale --waves cannot revive it.
  if (wanted.has('republish')) {
    throw new Error('release-wave: the republish wave is retired (#931); officials are source-linked by dsh-plus apply, not republished')
  }
  const pluginWave = (id, list) => ({
    id,
    members: list.map(p => ({ name: p.name, version: p.version })),
    commands: list.map(p => ({
      args: [process.execPath, resolve(here, 'plugins/publish-package.mjs'), '--dir', p.dir, '--access', 'public', '--tag', tag],
    })),
  })
  if (wanted.has('plus-line')) plan.push(pluginWave('plus-line', plugins.filter(p => !KB_COCKPIT.includes(p.base))))
  if (wanted.has('kb-cockpit')) plan.push(pluginWave('kb-cockpit', plugins.filter(p => KB_COCKPIT.includes(p.base))))
  if (wanted.has('plus-members')) plan.push(pluginWave('plus-members', plusMemberDirectories(root)))
  if (wanted.has('plus')) {
    plan.push({
      id: 'plus',
      members: [{ name: plusManifest.name, version: plusManifest.version }],
      // No --with-plugins: plus-line, kb-cockpit, and plus-members already publish every plugin and member.
      commands: [{ args: [process.execPath, resolve(here, 'publish-plus.mjs'), '--tag', tag] }],
    })
  }
  return plan
}

/**
 * Load the resume marker, or a fresh state when none exists.
 * @param {string} path - state file path.
 * @returns {object} the persisted state or a fresh pending state.
 */
export function loadState(path) {
  if (existsSync(path)) return readJson(path)
  return { status: 'pending', waves: {}, members: {} }
}

/**
 * Persist the wave state marker, creating its parent directory.
 * @param {string} path - state file path.
 * @param {object} state - the state to write.
 */
export function saveState(path, state) {
  mkdirSync(resolve(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify(state, null, 2) + '\n')
}

/**
 * Run a bounded pool of thunks, resolving every outcome (a rejection becomes a failed result).
 * @param {Array<() => Promise<any>>} thunks - work items.
 * @param {number} concurrency - pool size, at least 1.
 * @returns {Promise<Array<{ok: boolean, value?: unknown, error?: string}>>} every outcome in input order.
 */
export async function pool(thunks, concurrency) {
  const size = Math.max(1, concurrency)
  const results = new Array(thunks.length)
  let next = 0
  const workers = Array.from({ length: Math.min(size, thunks.length) }, async () => {
    for (;;) {
      const index = next++
      if (index >= thunks.length) return
      try {
        results[index] = { ok: true, value: await thunks[index]() }
      } catch (error) {
        results[index] = { ok: false, error: String(error?.message ?? error) }
      }
    }
  })
  await Promise.all(workers)
  return results
}

/**
 * One readback sweep over the whole member set: the registry must serve each version and
 * `latest` must resolve it. Follows verify-published.ts's served-versions + latest-tag pattern.
 * @param {Array<{name:string,version:string}>} members - published members to verify.
 * @param {string} [registry] - registry to query.
 * @param {object} [opts] - injected attempt/sleep/timeout/poll for specs.
 * @returns {{pending: Array, staleTags: Array}} empty arrays when every member is served.
 */
export async function readbackSweep(members, registry = REGISTRY, opts = {}) {
  const tryAttempt = opts.attempt ?? attempt
  const timeout = opts.timeout ?? 15 * 60_000
  const poll = opts.poll ?? 15_000
  const sleep = opts.sleep ?? (ms => new Promise(r => setTimeout(r, ms)))
  const pending = new Map(members.map(m => [m.name, m.version]))
  const deadline = Date.now() + timeout
  for (;;) {
    for (const [name, version] of [...pending]) {
      const result = tryAttempt('npm', ['view', name, 'versions', '--json', '--registry', registry])
      if (result.status !== 0) continue
      let versions = []
      try {
        const parsed = JSON.parse(result.stdout)
        versions = Array.isArray(parsed) ? parsed.map(String) : typeof parsed === 'string' ? [parsed] : []
      } catch { versions = [] }
      if (versions.includes(version)) pending.delete(name)
    }
    if (pending.size === 0) break
    if (Date.now() >= deadline) break
    await sleep(poll)
  }
  const staleTags = []
  for (const member of members) {
    if (pending.has(member.name)) continue
    const result = tryAttempt('npm', ['view', member.name, 'dist-tags.latest', '--registry', registry])
    const tag = result.stdout.trim()
    if (result.status !== 0 || tag !== member.version) staleTags.push({ ...member, latest: tag })
  }
  return { pending: [...pending].map(([name, version]) => ({ name, version })), staleTags }
}

/**
 * One npmmirror sync pass over every published name (PUT the sync endpoint, fire-and-forget).
 * @param {string[]} names - unique package names to sync.
 * @param {object} [opts] - injected fetch for specs.
 * @returns {Promise<Array<{name:string,ok:boolean,status?:number,error?:string}>>} per-name sync outcomes.
 */
export async function syncMirror(names, opts = {}) {
  const doFetch = opts.fetch ?? globalThis.fetch
  const results = []
  for (const name of names) {
    const url = MIRROR_REGISTRY + '/-/package/' + encodeURIComponent(name) + '/syncs'
    try {
      const response = await doFetch(url, { method: 'PUT' })
      results.push({ name, ok: response.ok, status: response.status })
    } catch (error) {
      results.push({ name, ok: false, error: String(error?.message ?? error) })
    }
  }
  return results
}

/**
 * Orchestrate the waves: parallel independent waves, plus last, one readback, one sync.
 * Exported for specs; `opts.run` injects the command runner so a spec never publishes.
 * @param {object} opts - source, tag, waves, state path, injected run/readbackOpts/syncOpts/syncTags.
 * @returns {Promise<{status:string, state?:object, plan?:Array}>} the wave outcome.
 */
export async function orchestrate(opts) {
  const {
    tag = 'alpha', waves = ['plus-line', 'kb-cockpit', 'plus-members', 'plus'],
    concurrency, state: statePath, dryRun = false, skipSync = false, root = rootDir,
    run = attempt, registry = REGISTRY, readbackOpts = {}, syncOpts = {}, syncTags = syncLatestTags, log = console.log,
  } = opts
  const stateDir = resolve(statePath, '..')
  const plan = computeWaves({ tag, waves, stateDir, root })
  const state = loadState(statePath)
  state.status = 'running'
  state.waves ??= {}
  state.members ??= {}

  if (dryRun) {
    log('release-wave: dry run, nothing published')
    for (const wave of plan) {
      const members = wave.members.map(m => m.name + '@' + m.version).join(', ')
      log('  wave ' + wave.id + ': ' + String(wave.commands.length) + ' command(s); members: ' + members)
    }
    return { status: 'dry-run', plan }
  }

  let anyAlreadyPublished = false
  const runCommand = (command) => {
    // Capture the member's output so the conductor can classify npm's E409 conflict; the full
    // text is echoed when the command completes (classification needs the whole buffer).
    const result = run(command.args[0], command.args.slice(1), { env: { ...process.env, ...(command.env ?? {}) }, stdio: ['ignore', 'pipe', 'pipe'] })
    if (result.stdout) process.stdout.write(result.stdout)
    if (result.stderr) process.stderr.write(result.stderr)
    if (result.status !== 0) {
      if (ALREADY_PUBLISHED_CONFLICT.test((result.stdout ?? '') + (result.stderr ?? ''))) {
        anyAlreadyPublished = true
        log('release-wave: version already published (E409); idempotent skip: ' + command.args.join(' '))
        return result
      }
      throw new Error('command failed exit ' + String(result.status) + ': ' + command.args.join(' '))
    }
    return result
  }
  const runWave = async (wave) => {
    const already = state.waves[wave.id]?.status === 'published'
    if (already) { log('release-wave: wave ' + wave.id + ' already published; skipping'); return }
    log('release-wave: wave ' + wave.id + ' START (' + String(wave.commands.length) + ' command(s))')
    // A single-command wave (plus) runs directly; plugin waves publish their members in a bounded pool.
    const results = wave.commands.length === 1
      ? [await (async () => { try { runCommand(wave.commands[0]); return { ok: true } } catch (e) { return { ok: false, error: String(e.message) } } })()]
      : await pool(wave.commands.map(command => async () => runCommand(command)), concurrency ?? Math.max(1, Math.min(4, availableParallelism() - 1)))
    const failed = results.filter(r => !r.ok)
    const members = wave.members
    for (const member of members) state.members[member.name + '@' + member.version] = { ...member, wave: wave.id, status: failed.length > 0 ? 'partial' : 'published' }
    state.waves[wave.id] = { status: failed.length > 0 ? 'failed' : 'published', errors: failed.map(f => f.error) }
    saveState(statePath, state)
    if (failed.length > 0) throw new Error('wave ' + wave.id + ' failed: ' + failed.map(f => f.error).join('; '))
    log('release-wave: wave ' + wave.id + ' DONE (' + String(members.length) + ' member(s))')
  }

  const independent = plan.filter(w => w.id !== 'plus')
  const plusWave = plan.find(w => w.id === 'plus')
  const waveResults = await pool(independent.map(wave => () => runWave(wave)), concurrency ?? Math.max(1, Math.min(4, availableParallelism() - 1)))
  const independentFailed = waveResults.filter(r => !r.ok)
  if (plusWave !== undefined && independentFailed.length === 0) {
    try { await runWave(plusWave) } catch (e) { independentFailed.push({ ok: false, error: String(e.message) }) }
  } else if (plusWave !== undefined) {
    state.waves.plus = { status: 'blocked', errors: ['upstream wave failed; plus not published'] }
    saveState(statePath, state)
  }

  if (independentFailed.length > 0) {
    state.status = 'failed'
    state.failed = independentFailed.map(f => f.error)
    saveState(statePath, state)
    log('release-wave: FAILED; marker ' + statePath + '; readback and sync skipped (partial wave)')
    return { status: 'failed', state }
  }

  if (anyAlreadyPublished) {
    // An E409-skipped publish-plus never reached its own latest-tag sync; complete it here so
    // the readback's `latest` assertion sees the tags a finished release would have set.
    log('release-wave: E409 resume — syncing latest tags the interrupted publish tail may have left stale')
    await syncTags({ names: distributionSyncNames(root), registry, log })
  }

  const members = Object.values(state.members).filter(m => m.status === 'published')
  log('release-wave: readback sweep over ' + String(members.length) + ' member(s)')
  const readback = await readbackSweep(members, registry, readbackOpts)
  if (readback.pending.length > 0 || readback.staleTags.length > 0) {
    state.status = 'readback-failed'
    state.readback = readback
    saveState(statePath, state)
    log('release-wave: readback FAILED; pending=' + String(readback.pending.length) + ' staleTags=' + String(readback.staleTags.length))
    return { status: 'readback-failed', state }
  }
  if (!skipSync) {
    log('release-wave: npmmirror sync pass over ' + String(members.length) + ' name(s)')
    state.sync = await syncMirror([...new Set(members.map(m => m.name))], syncOpts)
  }
  state.status = 'complete'
  saveState(statePath, state)
  log('release-wave: complete; ' + String(members.length) + ' member(s) published, served, and synced')
  return { status: 'complete', state }
}

function parseArgs(argv) {
  const opts = { waves: ['plus-line', 'kb-cockpit', 'plus-members', 'plus'], tag: 'alpha' }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const value = argv[i + 1]
    if (arg === '--tag') { opts.tag = value; i += 1; continue }
    if (arg === '--waves') { opts.waves = value.split(',').map(s => s.trim()).filter(Boolean); i += 1; continue }
    if (arg === '--concurrency') { opts.concurrency = Number.parseInt(value, 10); i += 1; continue }
    if (arg === '--state') { opts.state = value; i += 1; continue }
    if (arg === '--dry-run') { opts.dryRun = true; continue }
    if (arg === '--skip-sync') { opts.skipSync = true; continue }
    throw new Error('release-wave: unknown option ' + arg)
  }
  if (opts.state === undefined) opts.state = resolve(rootDir, '.release-wave-state.json')
  if (opts.concurrency !== undefined && (!Number.isFinite(opts.concurrency) || opts.concurrency < 1)) {
    throw new Error('release-wave: --concurrency must be a positive integer')
  }
  return opts
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2))
  orchestrate(opts).then(result => {
    process.exit(result.status === 'complete' || result.status === 'dry-run' ? 0 : 1)
  }).catch(error => {
    console.error('release-wave: ' + String(error?.message ?? error))
    process.exit(1)
  })
}
