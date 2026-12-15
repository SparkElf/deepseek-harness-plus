#!/usr/bin/env node
/**
 * Release pre-gate: prove a candidate Plus bundle installs from a registry into an isolated
 * DSH_HOME, boots, runs a real turn, recovers its session across a restart, and reports zero
 * typert ownership errors and zero skipped plugins — before the bundle is published.
 *
 * This solidifies the base-rc1 isolated-verify flow (pack -> registry install -> boot -> turn ->
 * recovery -> typert0/skip0) into one reusable command. A bundle that passes the packed-tarball
 * payload gate can still boot into nothing: a deferred plugin, a split typert registry, or a
 * session that does not survive a restart leaves no trace in the tarball. Only an installed,
 * booted carrier reveals those, so publication waits on this gate.
 *
 * Usage:
 *   node scripts/deploy/registry-boot-smoke.mjs --tarball <plus.tgz> [options]
 *
 * Options:
 *   --registry <url>      registry the isolated install resolves from (default npmjs).
 *   --base <spec>         official base package spec (default @deepseek-ai/dsh@<sourceBase version>).
 *   --edition <name>      Plus edition to install (default personal).
 *   --home <dir>          isolated DSH_HOME (default a fresh temp dir, removed on exit).
 *   --port <n>            web port (default an atomically allocated loopback port).
 *   --packs <dir>         pre-publish tarball dir; repoints profile overrides to file: tarballs.
 *   --turn-task <path>    verify-kit turn task (default the sibling registry-boot-smoke-turn.mjs).
 *   --skip-turn           skip the real model turn (keyless boot/recovery subset).
 *   --keep                keep the isolated home and carrier for inspection.
 *   --evidence-out <path> write the green-run evidence JSON here (consumed by publish-plus).
 *
 * The pure helpers (verifyCandidateBundle, parseBootHealth, bootHealthOk, sessionRecoveryVerdict,
 * verifyBootSmokeEvidence) are exported so the spec can prove each rejection with a negative
 * control without a registry, a carrier, or a model key. bootTurnRecovery and allocatePort are
 * exported for the frozen-apply gate (registry-frozen-apply.mjs), which rehearses the shipped
 * lockfile consumption and then boots through the same health/turn/recovery owner.
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanBootLog } from './supervisor/boot-smoke.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const rootDir = resolve(here, '..', '..')

/** Boot-critical payload every candidate bundle must carry, beyond the publish payload gate. */
const BOOT_REQUIRED_FILES = ['package.json', 'lib/bin.js', 'lib/index.js', 'lib/apply.js', 'cordis.patch.yml']

/**
 * Lines that mean the typert endpoint registry rejected a contribution: a second registry instance
 * or an ownership conflict withdraws every strict remote, so the plugin page renders no inventory.
 */
const TYPERT_ERROR = /typert.*(ownership|reject|conflict)|cannot register.*typert|definition-unavailable/iu

/**
 * Skip forms beyond the shared scanner's `skipping profile bundle` / `waiting for activation`:
 * a disabled row, a missing inject declaration, an entry that did not activate, and a failed import
 * all leave the filesystem complete. Mirrors images/workspace/acceptance/plugins-not-mounted.sh and
 * the base-rc1 isolated-verify experience.
 */
const EXTRA_PLUGIN_SKIP = /declares no dsh\.bundle|disabling profile plugin row|without inject|did not activate|: failed to import/iu

/**
 * Verify the candidate tarball carries a bootable payload before anything installs it.
 *
 * This is the cheap pre-publish half of the gate: a bundle missing its CLI entry, carrying an
 * unexpanded `workspace:` range npm cannot install outside the monorepo, or declaring no edition
 * is refused here rather than after a long isolated install. The full boot/turn/recovery phases
 * below prove the installed carrier; this proves the bytes are installable at all.
 *
 * @param tarballPath - packed candidate `.tgz`.
 * @param stagingDir - scratch directory the tarball is unpacked into.
 * @returns the parsed candidate manifest.
 */
export function verifyCandidateBundle(tarballPath, stagingDir) {
  const unpackedDir = join(stagingDir, 'candidate')
  mkdirSync(unpackedDir, { recursive: true })
  execFileSync('tar', ['-xzf', tarballPath, '-C', unpackedDir], { stdio: 'inherit' })
  const pkgRoot = join(unpackedDir, 'package')
  for (const rel of BOOT_REQUIRED_FILES) {
    if (!existsSync(join(pkgRoot, rel))) {
      throw new Error('registry-boot-smoke: candidate missing boot payload file ' + rel)
    }
  }
  const manifest = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'))
  for (const section of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const [name, spec] of Object.entries(manifest[section] ?? {})) {
      if (typeof spec === 'string' && spec.startsWith('workspace:')) {
        throw new Error(`registry-boot-smoke: unexpanded workspace range in ${section}.${name}: ${spec}`)
      }
    }
  }
  const editions = manifest.dshPlus?.editions
  if (editions === null || typeof editions !== 'object' || Object.keys(editions).length === 0) {
    throw new Error('registry-boot-smoke: candidate declares no dshPlus.editions to install')
  }
  // The boot entry must parse: a syntax error here is the artifact-syntax refusal the supervisor
  // reports at start, and it is cheaper to catch before the install than after the boot.
  execFileSync(process.execPath, ['--check', join(pkgRoot, 'lib/bin.js')], { stdio: 'inherit' })
  return manifest
}

/**
 * Read the boot health from one carrier log.
 *
 * @param logText - the web log of a single boot.
 * @returns `{token, typertErrors, pluginSkips, findings}`; token is null when the carrier never
 *   printed its launch token, and findings lists the matched skip/typert lines for the report.
 */
export function parseBootHealth(logText) {
  const text = String(logText ?? '')
  const tokenMatch = /token=([A-Za-z0-9_-]+)/u.exec(text)
  // The shared scanner owns the core skip forms; this gate adds the typert and base-rc1 forms.
  const skipLines = scanBootLog(text)
  const findings = skipLines.map(line => line.trim())
  let typertErrors = 0
  let pluginSkips = skipLines.length
  for (const line of text.split('\n')) {
    if (TYPERT_ERROR.test(line)) { typertErrors += 1; findings.push(line.trim()) }
    else if (EXTRA_PLUGIN_SKIP.test(line)) { pluginSkips += 1; findings.push(line.trim()) }
  }
  return { token: tokenMatch ? tokenMatch[1] : null, typertErrors, pluginSkips, findings }
}

/**
 * Whether a boot is healthy: it printed a launch token and reported no typert error and no skip.
 * @param health - {@link parseBootHealth} result.
 * @returns true when the carrier booted clean.
 */
export function bootHealthOk(health) {
  return health.token !== null && health.typertErrors === 0 && health.pluginSkips === 0
}

/**
 * Compare the session directories captured before and after a restart.
 *
 * A session that does not survive the restart is the recovery defect this gate exists to catch:
 * the carrier boots and answers, but the user's conversation is gone. Every directory present
 * before must still be present after; a vacuous comparison (no session before) proves nothing, so
 * the caller captures the list only after the turn created one.
 *
 * @param before - session directory names captured before the restart.
 * @param after - session directory names captured after the restart.
 * @returns `{ok, lost}`; lost names the sessions that disappeared.
 */
export function sessionRecoveryVerdict(before, after) {
  const afterSet = new Set(after)
  const lost = before.filter(name => !afterSet.has(name))
  return { ok: lost.length === 0, lost }
}

/**
 * Verify the evidence fields every release pre-gate shares: the file names the exact packed
 * tarball, records a clean boot, a recovery that kept every session, and a passing or explicitly
 * skipped turn. Both registry gates check these same fields; gate-specific fields stay with their
 * own verifier.
 *
 * @param evidencePath - the JSON file the gate wrote on green.
 * @param tarballPath - the packed tarball about to be published.
 * @param label - gate name used as the error prefix.
 * @returns the parsed evidence.
 */
export function verifyGateEvidence(evidencePath, tarballPath, label) {
  const evidence = JSON.parse(readFileSync(evidencePath, 'utf8'))
  const digest = createHash('sha256').update(readFileSync(tarballPath)).digest('hex')
  if (evidence.tarballSha256 !== digest) {
    throw new Error(label + ': evidence names a different tarball than the one being published')
  }
  if (evidence.bootHealthOk !== true) {
    throw new Error(label + ': evidence records a boot that was not clean')
  }
  if (evidence.recoveryOk !== true) {
    throw new Error(label + ': evidence records a session recovery that lost a session')
  }
  if (evidence.turn !== 'pass' && evidence.turn !== 'skipped') {
    throw new Error(label + ': evidence records no passing or explicitly skipped turn')
  }
  return evidence
}

/**
 * Verify a green-run evidence file authorizes publishing this exact tarball.
 *
 * publish-plus calls this before a real publication: the evidence must name the packed tarball's
 * SHA-256, record a clean boot (token, zero typert, zero skip), an ok recovery, and a turn that
 * passed or was explicitly skipped. A mismatched digest, a red boot, or a lost session refuses the
 * publish, so a stale or failed gate run cannot authorize a different bundle.
 *
 * @param evidencePath - the JSON file the gate wrote on green.
 * @param tarballPath - the packed tarball about to be published.
 * @returns the parsed evidence.
 */
export function verifyBootSmokeEvidence(evidencePath, tarballPath) {
  return verifyGateEvidence(evidencePath, tarballPath, 'registry-boot-smoke')
}

/**
 * Allocate a free loopback port by binding once and releasing, for the isolated carrier.
 * Exported so the frozen-apply gate allocates the same way without a second owner.
 * @returns {Promise<number>} the released loopback port.
 */
export function allocatePort() {
  return new Promise((resolvePromise, rejectPromise) => {
    const server = createServer()
    server.once('error', rejectPromise)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePromise(port))
    })
  })
}

/** Run one command, inheriting stdio, throwing on a non-zero exit. */
function run(command, args, options = {}) {
  execFileSync(command, args, { stdio: 'inherit', ...options })
}

/** Read the session directory names under an isolated home. */
function sessionDirs(home) {
  const root = join(home, 'sessions')
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name.startsWith('session-'))
    .map(entry => entry.name)
}

function parseArgs(argv) {
  const args = { edition: 'personal', registry: 'https://registry.npmjs.org', skipTurn: false, keep: false }
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    if (key === '--skip-turn') { args.skipTurn = true; continue }
    if (key === '--keep') { args.keep = true; continue }
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) throw new Error('registry-boot-smoke: missing value for ' + key)
    const name = key.slice(2)
    if (name === 'tarball') args.tarball = resolve(value)
    else if (name === 'registry') args.registry = value
    else if (name === 'base') args.base = value
    else if (name === 'edition') args.edition = value
    else if (name === 'home') args.home = resolve(value)
    else if (name === 'port') args.port = Number(value)
    else if (name === 'packs') args.packs = resolve(value)
    else if (name === 'turn-task') args.turnTask = resolve(value)
    else if (name === 'evidence-out') args.evidenceOut = resolve(value)
    else throw new Error('registry-boot-smoke: unknown option ' + key)
    i += 1
  }
  if (args.tarball === undefined) throw new Error('registry-boot-smoke: --tarball is required')
  return args
}

/** Start the isolated carrier and wait for its launch token; returns the child and the log path. */
/**
 * Read the authenticated carrier root status, following the launch-token exchange redirect.
 *
 * `GET /?token=<launch>` answers 303 See Other (`location: ./`, `Set-Cookie: dsh-auth-...`); the
 * authenticated root is the 200 reached after following that redirect with the cookie jar. A bare
 * request stops at the 303, so the jar and `-L` are what make a healthy carrier read 200.
 *
 * @param port - carrier loopback port.
 * @param token - launch token printed by the carrier.
 * @param authJar - cookie jar path the exchange writes its session cookie into.
 * @returns the final HTTP status code as a string.
 */
export function carrierRootCode(port, token, authJar) {
  return execFileSync('curl', ['-s', '-L', '-c', authJar, '-b', authJar, '-o', '/dev/null',
    '-w', '%{http_code}', '--max-time', '30', `http://127.0.0.1:${port}/?token=${token}`], { encoding: 'utf8' }).trim()
}

function startCarrier({ home, profile, port, logPath }) {
  const bin = join(home, 'profiles', profile, 'node_modules/@deepseek-ai/dsh/lib/bin.js')
  writeFileSync(logPath, '')
  const child = spawn(process.execPath, [bin, '--profile', profile, '--port', String(port), '--no-open'], {
    cwd: home,
    env: { ...process.env, DSH_HOME: home },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  const chunks = []
  child.stdout.on('data', chunk => { chunks.push(chunk); writeFileSync(logPath, Buffer.concat(chunks)) })
  child.stderr.on('data', chunk => { chunks.push(chunk); writeFileSync(logPath, Buffer.concat(chunks)) })
  return { child, logPath }
}

/** Poll the carrier log until it prints a launch token or the budget expires. */
async function waitToken(logPath, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (existsSync(logPath)) {
      const health = parseBootHealth(readFileSync(logPath, 'utf8'))
      if (health.token !== null) return health.token
    }
    await new Promise(r => setTimeout(r, 1000))
  }
  throw new Error('registry-boot-smoke: carrier printed no launch token within ' + timeoutMs + 'ms')
}

/**
 * Boot an installed carrier, read its health, optionally run the real turn, and prove session
 * recovery across a restart. The online registry gate and the frozen-apply gate share this one
 * owner of the 303 launch-token exchange, the typert/skip scan, and the recovery verdict, so the
 * two gates cannot drift apart on what a clean boot means. The carrier is stopped on every exit
 * path; the caller owns the home and staging directories.
 *
 * @param opts - home (DSH_HOME of the installed carrier), profile name, loopback port, stagingDir
 *   for the web log/cookie jar/turn frames, skipTurn, turnTask path, rootDir the verify-kit runs from.
 * @returns {Promise<{health: {token: string|null, typertErrors: number, pluginSkips: number, findings: string[]},
 *   turn: string, recovery: {ok: boolean, lost: string[]}, sessionsBefore: number}>} the clean-boot
 *   health, the turn verdict ('pass' or 'skipped'), and the restart recovery verdict.
 */
export async function bootTurnRecovery({ home, profile, port, stagingDir, skipTurn = false, turnTask, rootDir: root }) {
  const logPath = join(stagingDir, 'web.log')
  let child = null
  try {
    console.log('== boot carrier port=' + port)
    ;({ child } = startCarrier({ home, profile, port, logPath }))
    const token = await waitToken(logPath, 120000)
    // The launch token exchange answers 303 See Other (location ./, Set-Cookie dsh-auth), not 200:
    // follow the redirect with a cookie jar so the authenticated root reads 200. A bare request
    // without -L stops at the 303 and would misread a healthy carrier as a failure.
    const authJar = join(stagingDir, 'auth-jar.txt')
    const rootCode = carrierRootCode(port, token, authJar)
    if (rootCode !== '200') throw new Error('registry-boot-smoke: carrier root answered ' + rootCode + ', expected 200')
    const health = parseBootHealth(readFileSync(logPath, 'utf8'))
    if (!bootHealthOk(health)) {
      throw new Error('registry-boot-smoke: boot not clean typert=' + health.typertErrors + ' skip=' + health.pluginSkips
        + '\n' + health.findings.slice(0, 12).join('\n'))
    }
    console.log('  boot clean: token present, typert=0, skip=0')

    // Real turn through the shared verify kit (needs a model key and the ego carrier).
    let turn = 'skipped'
    if (!skipTurn) {
      console.log('== real turn (verify-kit ego)')
      const task = turnTask ?? join(here, 'registry-boot-smoke-turn.mjs')
      run(process.execPath, [join(here, 'verify-kit', 'run-ego.mjs'), '--task', task,
        '--url', `http://127.0.0.1:${port}`, '--token', token], {
        cwd: root,
        env: { ...process.env, VERIFY_URL: `http://127.0.0.1:${port}`, VERIFY_TOKEN: token, DSH_EVIDENCE_DIR: join(stagingDir, 'turn-frames') },
      })
      turn = 'pass'
    }

    console.log('== session recovery')
    const before = sessionDirs(home)
    await stopCarrier(child, port)
    child = null
    ;({ child } = startCarrier({ home, profile, port, logPath }))
    await waitToken(logPath, 120000)
    const after = sessionDirs(home)
    const recovery = sessionRecoveryVerdict(before, after)
    if (!recovery.ok) throw new Error('registry-boot-smoke: restart lost session(s): ' + recovery.lost.join(', '))
    console.log('  recovery ok: ' + before.length + ' session(s) survived the restart')
    return { health, turn, recovery, sessionsBefore: before.length }
  } finally {
    await stopCarrier(child, port)
  }
}

/** Stop the carrier process group and wait for the port to release. */
async function stopCarrier(child, port) {
  if (child && child.pid) {
    try { process.kill(-child.pid, 'SIGTERM') } catch { /* the group already exited */ }
    await new Promise(r => setTimeout(r, 2000))
    try { process.kill(-child.pid, 'SIGKILL') } catch { /* the group already exited */ }
  }
  for (let i = 0; i < 15; i += 1) {
    const busy = await new Promise(resolvePromise => {
      const probe = createServer()
      probe.once('error', () => resolvePromise(true))
      probe.listen(port, '127.0.0.1', () => probe.close(() => resolvePromise(false)))
    })
    if (!busy) return
    await new Promise(r => setTimeout(r, 1000))
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const stagingDir = mkdtempSync(join(tmpdir(), 'dsh-registry-boot-smoke-'))
  const home = args.home ?? mkdtempSync(join(tmpdir(), 'dsh-registry-boot-home-'))
  const port = args.port ?? await allocatePort()
  const logPath = join(stagingDir, 'web.log')
  const profile = 'plus'
  let exitCode = 0
  try {
    // Phase 1 — the bytes are installable.
    console.log('== phase 1: verify candidate bundle')
    const manifest = verifyCandidateBundle(args.tarball, stagingDir)
    const base = args.base ?? '@deepseek-ai/dsh@' + (manifest.dshPlus?.sourceBase?.version ?? 'latest')

    // Phase 2 — isolated install from the registry (production npm:alias override semantics).
    console.log('== phase 2: isolated install edition=' + args.edition + ' registry=' + args.registry)
    mkdirSync(home, { recursive: true })
    writeFileSync(join(home, '.npmrc'), 'registry=' + args.registry + '\n')
    run('npm', ['init', '-y'], { cwd: home })
    run('npm', ['install', '--registry', args.registry, '--no-audit', '--no-fund', '--ignore-scripts', base, args.tarball], { cwd: home })
    const plusBin = join(home, 'node_modules/@sparkelf/dsh-plus/lib/bin.js')
    // --packs repoints unpublished candidates (npm:alias overrides and plain version-matched
    // dependencies) at local file: tarballs INSIDE the install path, before pnpm resolves them.
    // Repointing after `dsh-plus install` would be too late: the install already failed on the
    // unpublished version. DSH_PLUS_PACKS_DIR carries the packs dir into installProfilePackages.
    run(process.execPath, [plusBin, 'install', '--edition', args.edition], {
      cwd: home,
      env: { ...process.env, DSH_HOME: home, npm_config_registry: args.registry,
        ...(args.packs !== undefined ? { DSH_PLUS_PACKS_DIR: args.packs } : {}) },
    })

    // Phases 3–5 — boot, real turn, and restart recovery through the shared gate owner.
    const { health, turn, sessionsBefore } = await bootTurnRecovery({
      home, profile, port, stagingDir, skipTurn: args.skipTurn, turnTask: args.turnTask, rootDir,
    })

    const evidence = {
      tarballSha256: createHash('sha256').update(readFileSync(args.tarball)).digest('hex'),
      edition: args.edition,
      registry: args.registry,
      bootHealthOk: true,
      typertErrors: health.typertErrors,
      pluginSkips: health.pluginSkips,
      turn,
      recoveryOk: true,
      sessionsBefore,
      timestamp: new Date().toISOString(),
    }
    if (args.evidenceOut !== undefined) {
      mkdirSync(dirname(args.evidenceOut), { recursive: true })
      writeFileSync(args.evidenceOut, JSON.stringify(evidence, null, 2) + '\n')
      console.log('== evidence written: ' + args.evidenceOut)
    }
    console.log('REGISTRY-BOOT-SMOKE-PASS edition=' + args.edition + ' turn=' + turn)
  } catch (error) {
    exitCode = 1
    console.error('REGISTRY-BOOT-SMOKE-FAIL: ' + (error instanceof Error ? error.message : String(error)))
    if (existsSync(logPath)) console.error(readFileSync(logPath, 'utf8').split('\n').slice(-20).join('\n'))
  } finally {
    if (!args.keep) {
      rmSync(stagingDir, { recursive: true, force: true })
      if (args.home === undefined) rmSync(home, { recursive: true, force: true })
    } else {
      console.log('kept home=' + home + ' staging=' + stagingDir)
    }
  }
  process.exit(exitCode)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
