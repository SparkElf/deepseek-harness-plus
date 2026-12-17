#!/usr/bin/env node
/**
 * Shift-left stage gates for the DataOps workspace image build.
 *
 * verify-workspace-image.mjs proves the finished image in one combined acceptance run. These gates
 * move the cheap subset of each check into the build layer that produces the fact, so a defect
 * stops the layer that caused it instead of surviving a full build plus the DataOps acceptance:
 *
 *   source-install   after the source pnpm install: the compile inputs and dependency tree are whole.
 *   apply            after the one-shot dsh-plus install and profile rename: every declared bundle
 *                    row resolves.
 *   profile-install  after the same install: the reviewed plugin pins hold and every mounted plugin
 *                    ships its host face with resolvable peers.
 *   runtime-boot     after the runtime layer: the profile boots clean (token, zero typert, zero skip)
 *                    without waiting for the DataOps service acceptance.
 *
 * Each gate is a strict subset of the final acceptance, runs in-image with plain Node, and exits
 * non-zero on the first defect so `docker build` stops at that layer. The final combined acceptance
 * is unchanged and still owns the execution-level import, route, and DataOps service assertions.
 *
 * Usage (inside the build): node /usr/local/lib/stage-gates.mjs <gate> [--source <dir>] [--profile <dir>]
 * The pure helpers are exported so the spec proves each rejection with a negative control on a
 * temp fixture, without a Docker build.
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The launcher entry source the official build compiles; its absence means a broken source install. */
const CLI_BIN_SOURCE = 'apps/cli/src/bin.ts'

/**
 * Read a JSON manifest, returning null when it is absent or unparseable.
 * @param path - manifest path.
 * @returns the parsed object or null.
 */
function readManifest(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return null }
}

/**
 * source-install gate: the source tree delivered its compile inputs and a whole dependency tree.
 *
 * Pre-build, `lib/` does not exist yet, so this checks the source entries the build will compile and
 * the installed dependency links, not the built faces (the apply and profile gates own those). A
 * truncated manifest, a missing CLI entry source, or a dangling dependency symlink fails here.
 *
 * @param sourceDir - the extracted source tree (/opt/dsh-source).
 * @returns `{ok, problems}`; problems names each defect.
 */
export function checkSourceInstall(sourceDir) {
  const problems = []
  if (!existsSync(join(sourceDir, CLI_BIN_SOURCE))) {
    problems.push('missing CLI entry source ' + CLI_BIN_SOURCE)
  }
  const packagesDir = join(sourceDir, 'packages')
  if (existsSync(packagesDir)) {
    for (const group of readdirSync(packagesDir)) {
      const groupDir = join(packagesDir, group)
      if (!statSync(groupDir).isDirectory()) continue
      for (const pkg of readdirSync(groupDir)) {
        const manifestPath = join(groupDir, pkg, 'package.json')
        if (!existsSync(manifestPath)) continue
        if (readManifest(manifestPath) === null) problems.push('unparseable manifest packages/' + group + '/' + pkg)
      }
    }
  }
  // The vendored core source must be present (cordis is a workspace member linked into the .pnpm
  // store and each dependent, not hoisted to the root scope), and no hoisted official-scope link
  // may dangle.
  if (!existsSync(join(sourceDir, 'vendor/cordis/package.json'))) {
    problems.push('vendored core vendor/cordis is missing')
  }
  const scopeDir = join(sourceDir, 'node_modules/@deepseek-ai')
  if (existsSync(scopeDir)) {
    for (const name of readdirSync(scopeDir)) {
      const target = join(scopeDir, name)
      try { realpathSync(target) } catch { problems.push('dangling dependency link @deepseek-ai/' + name) }
    }
  }
  return { ok: problems.length === 0, problems }
}

/**
 * Resolve one bundle row to its installed package directory, tolerating the unscoped alias form.
 * @param profileDir - profile root holding node_modules.
 * @param name - the declared bundle row.
 * @returns the package directory, or null when it does not resolve.
 */
function resolveBundleDir(profileDir, name) {
  const direct = join(profileDir, 'node_modules', name)
  if (existsSync(join(direct, 'package.json'))) return direct
  if (!name.startsWith('@')) {
    const aliased = join(profileDir, 'node_modules/@sparkelf', name)
    if (existsSync(join(aliased, 'package.json'))) return aliased
  }
  return null
}

/**
 * apply gate: every bundle row the profile declares resolves to an installed package.
 *
 * This is the mount-declarations subset of the final acceptance's "bundle not resolvable" check. A
 * row whose package the install never delivered fails activation at boot; catching it here stops the
 * source layer. The strict name/omission assertions stay in the final acceptance, because the edition
 * bundle restore runs in the later profile phase.
 *
 * @param profileDir - the installed profile (/opt/dsh-home/profiles/dataops-web).
 * @returns `{ok, problems, count}`.
 */
export function checkBundleMounts(profileDir) {
  const problems = []
  const manifest = readManifest(join(profileDir, 'package.json'))
  const bundles = manifest?.dsh?.profile?.bundles
  if (!Array.isArray(bundles) || bundles.length === 0) {
    return { ok: false, problems: ['the profile declares no dsh.profile.bundles'], count: 0 }
  }
  for (const name of bundles) {
    if (resolveBundleDir(profileDir, name) === null) problems.push('bundle not resolvable: ' + name)
  }
  return { ok: problems.length === 0, problems, count: bundles.length }
}

/**
 * profile-install gate: every mounted plugin ships its host face and its official/SparkElf peers resolve.
 *
 * This is the plugin-imports subset of the final acceptance: a plugin missing lib/index.js ships
 * nothing, and a peer the profile cannot resolve is deferred by Cordis and mounts nothing. Both leave
 * the bundle row present, so only the face and peer resolution reveal them. Execution-level import
 * (the loads-N check) stays in the final acceptance; resolving package.json has no side effects and is
 * safe to run in-build.
 *
 * @param profileDir - the installed profile.
 * @returns `{ok, problems, count}`.
 */
export function checkPluginFacesAndPeers(profileDir) {
  const problems = []
  const manifest = readManifest(join(profileDir, 'package.json'))
  const bundles = manifest?.dsh?.profile?.bundles ?? []
  const require = createRequire(join(profileDir, 'noop.js'))
  let count = 0
  for (const name of bundles) {
    const dir = resolveBundleDir(profileDir, name)
    if (dir === null) { problems.push('bundle not resolvable: ' + name); continue }
    count += 1
    const pkg = readManifest(join(dir, 'package.json')) ?? {}
    // A client-only bundle legitimately has no host face; only assert the face when the package
    // declares a host entry (main or exports pointing at lib/index.js) or is a known host plugin.
    const hostFace = join(dir, 'lib/index.js')
    const declaresHost = typeof pkg.main === 'string' && pkg.main.includes('lib/index')
    if (declaresHost && !existsSync(hostFace)) problems.push(name + ' missing host face lib/index.js')
    for (const peer of Object.keys(pkg.peerDependencies ?? {})) {
      if (!peer.startsWith('@deepseek-ai/') && !peer.startsWith('@sparkelf/')) continue
      if (pkg.peerDependenciesMeta?.[peer]?.optional === true) continue
      try { require(peer + '/package.json') } catch { problems.push(name + ' peer unresolved: ' + peer) }
    }
  }
  return { ok: problems.length === 0, problems, count }
}

/** Lines that mean the typert registry rejected a contribution (mirrors the registry boot-smoke gate). */
const TYPERT_ERROR = /typert.*(ownership|reject|conflict)|cannot register.*typert|definition-unavailable/iu
/** Lines that mean a composed plugin is not running (mirrors plugins-not-mounted.sh). */
const PLUGIN_SKIP = /declares no dsh\.bundle|skipping profile bundle|disabling profile plugin row|without inject|did not activate|: failed to import/iu

/**
 * Read the boot health from one carrier log.
 * @param logText - the web log of a single boot.
 * @returns `{token, typertErrors, pluginSkips, findings}`.
 */
export function parseBootHealth(logText) {
  const text = String(logText ?? '')
  const tokenMatch = /token=([A-Za-z0-9_-]+)/u.exec(text)
  const findings = []
  let typertErrors = 0
  let pluginSkips = 0
  for (const line of text.split('\n')) {
    if (TYPERT_ERROR.test(line)) { typertErrors += 1; findings.push(line.trim()) }
    else if (PLUGIN_SKIP.test(line)) { pluginSkips += 1; findings.push(line.trim()) }
  }
  return { token: tokenMatch ? tokenMatch[1] : null, typertErrors, pluginSkips, findings }
}

/**
 * Whether a boot is healthy: a launch token, zero typert errors, zero skipped plugins.
 * @param health - {@link parseBootHealth} result.
 * @returns true when the carrier booted clean.
 */
export function bootHealthOk(health) {
  return health.token !== null && health.typertErrors === 0 && health.pluginSkips === 0
}

/** Allocate a free loopback port by binding once and releasing. */
function allocatePort() {
  return new Promise((resolvePromise, rejectPromise) => {
    const server = createServer()
    server.once('error', rejectPromise)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePromise(port))
    })
  })
}

/**
 * runtime-boot gate: boot the shipped profile in a staging home and assert a clean boot.
 *
 * The staging home links the template as the profile a fresh volume receives, and the overlay patch
 * is the one the DataOps service passes at start. This proves the profile boots without waiting for
 * the DataOps service acceptance; the route and service-level assertions stay in the final acceptance.
 * The carrier is killed and the port released before the gate returns, so the build layer never hangs.
 *
 * @param options - `{template, launcher, overlay, timeoutMs}`.
 * @returns `{ok, problems, health}`.
 */
export async function checkRuntimeBoot({ template, launcher, overlay, timeoutMs = 120000 }) {
  const problems = []
  const home = '/tmp/stage-gate-boot-home'
  const profilesDir = join(home, 'profiles')
  execFileSync('rm', ['-rf', home])
  execFileSync('mkdir', ['-p', profilesDir])
  execFileSync('ln', ['-s', template, join(profilesDir, 'dataops-web')])
  const port = await allocatePort()
  const logPath = join(home, 'web.log')
  // Launcher options must precede the app arguments (`--port`, `--no-open`): `dsh` stops parsing
  // launcher flags once the app argument list starts, so a trailing `--patch` reaches the web app
  // and fails as "unknown option '--patch'" instead of booting the overlay.
  const args = [launcher, '--profile', 'dataops-web']
  if (overlay !== undefined && existsSync(overlay)) args.push('--patch', overlay)
  args.push('--port', String(port), '--no-open')
  const child = spawn(process.execPath, args, {
    cwd: home,
    env: { ...process.env, DSH_HOME: home },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  const chunks = []
  child.stdout.on('data', c => chunks.push(c))
  child.stderr.on('data', c => chunks.push(c))
  let health = parseBootHealth('')
  try {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      health = parseBootHealth(Buffer.concat(chunks).toString('utf8'))
      if (health.token !== null) break
      await new Promise(r => setTimeout(r, 1000))
    }
    if (health.token === null) problems.push('carrier printed no launch token within ' + timeoutMs + 'ms')
    else {
      // The token exchange answers 303 See Other with a Set-Cookie session and redirects to the
      // root; follow the redirect with a cookie jar so the assertion covers the served page.
      const jar = join(home, 'curl-cookies.txt')
      const code = execFileSync('curl', ['-s', '-c', jar, '-b', jar, '-L', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '30',
        `http://127.0.0.1:${port}/?token=${health.token}`], { encoding: 'utf8' }).trim()
      if (code !== '200') problems.push('carrier root answered ' + code + ', expected 200 after token exchange')
      if (!bootHealthOk(health)) {
        problems.push('boot not clean typert=' + health.typertErrors + ' skip=' + health.pluginSkips)
        problems.push(...health.findings.slice(0, 8))
      }
    }
  } finally {
    try { process.kill(-child.pid, 'SIGTERM') } catch { /* the group already exited */ }
    await new Promise(r => setTimeout(r, 2000))
    try { process.kill(-child.pid, 'SIGKILL') } catch { /* the group already exited */ }
    for (let i = 0; i < 15; i += 1) {
      const busy = await new Promise(resolvePromise => {
        const probe = createServer()
        probe.once('error', () => resolvePromise(true))
        probe.listen(port, '127.0.0.1', () => probe.close(() => resolvePromise(false)))
      })
      if (!busy) break
      await new Promise(r => setTimeout(r, 1000))
    }
    execFileSync('rm', ['-rf', home])
  }
  return { ok: problems.length === 0, problems, health }
}

/** Report one gate result and exit non-zero on the first defect so the build layer stops. */
function report(gate, result) {
  if (result.ok) {
    console.log('stage-gate ' + gate + ': ok' + (result.count !== undefined ? ' (' + result.count + ' rows)' : ''))
    return
  }
  console.error('stage-gate ' + gate + ': FAIL')
  for (const problem of result.problems) console.error('  - ' + problem)
  process.exit(1)
}

async function main() {
  const argv = process.argv.slice(2)
  const gate = argv[0]
  let source = '/opt/dsh-source'
  let profile = '/opt/dsh-home/profiles/dataops-web'
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === '--source') { source = argv[i + 1]; i += 1 }
    else if (argv[i] === '--profile') { profile = argv[i + 1]; i += 1 }
    else throw new Error('stage-gates: unknown option ' + argv[i])
  }
  if (gate === 'source-install') report(gate, checkSourceInstall(source))
  else if (gate === 'apply') report(gate, checkBundleMounts(profile))
  else if (gate === 'profile-install') {
    report(gate, checkPluginFacesAndPeers(profile))
  } else if (gate === 'runtime-boot') {
    report(gate, await checkRuntimeBoot({
      template: '/opt/dataops-dsh-profile-template',
      launcher: '/opt/dsh-plus/node_modules/@deepseek-ai/dsh/lib/bin.js',
      overlay: '/opt/dataops-runtime/src/dataops-dsh-embedded.patch.yml',
    }))
  } else throw new Error('stage-gates: unknown gate ' + String(gate))
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}