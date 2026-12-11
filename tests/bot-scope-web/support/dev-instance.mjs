/**
 * Isolated dev instance of the deployed Plus release for the bot-scope system
 * tests. Production 3080 is never touched: the instance runs the release's own
 * CLI against a fresh DSH home whose profile symlinks the deployed packages,
 * with a private knowledge root seeded with fixture documents.
 *
 * The `stale` variant swaps in the pre-deploy alpha.132 host bundle (kept in the
 * deploy backup) under the current client, reproducing the exact host/client
 * skew that showed "加载失败" on production before the unified restart.
 */
import { spawn } from 'node:child_process'
import { chmodSync, closeSync, copyFileSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const RELEASE = process.env.DSH_BOT_SCOPE_RELEASE ?? '/root/.dsh/releases/plus/plus-128'
const PROD_HOME = process.env.DSH_BOT_SCOPE_PROD_HOME ?? '/root/.dsh'
const STALE_HOST_LIB = process.env.DSH_BOT_SCOPE_STALE_LIB
  ?? '/root/.dsh/deploy-backups/bot-btn-bg-20261204-235838/lib/index.js'

/**
 * One instance's resolved layout: {home, port, baseURL, launchURL, child}.
 * `launchURL` carries the process token — a secret, never printed.
 */

/** Seed the fixture knowledge tree under the instance's private root. */
function seedKnowledge(home) {
  const actual = join(home, 'kb', 'actual')
  const files = {
    'personal/local/演示/a.md': '# 演示文档\n\nscope fixture\n',
    'personal/local/笔记.md': '# 笔记\n\npersonal note\n',
    'personal/local/秘密/hr.md': '# 秘密\n\nout of scope fixture\n',
    'personal/local/知识图谱/graph.md': 'internal graph store fixture\n',
    'global/制度.md': '# 制度\n\nglobal fixture\n',
  }
  for (const [rel, content] of Object.entries(files)) {
    const target = join(actual, rel)
    mkdirSync(join(target, '..'), { recursive: true })
    writeFileSync(target, content)
  }
}

/** Copy the production credential and model configuration into the fresh home. */
function seedHomeConfiguration(home) {
  for (const name of ['.credentials.yaml', '.env', 'credential-manager.json', 'cordis.patch.yml']) {
    const source = join(PROD_HOME, name)
    if (existsSync(source)) {
      copyFileSync(source, join(home, name))
      chmodSync(join(home, name), 0o600)
    }
  }
}

/**
 * Build the profile: a symlink farm over the deployed packages so the instance
 * runs the exact deployed bytes, with bot-agent materialized for the variant.
 * `botLibDir` materializes a repo-built bot lib (index.js/client.js/types)
 * instead of the deployed one, for suites accepting an in-repo change.
 */
function buildProfile(home, variant, botLibDir) {
  const profile = join(home, 'profiles', 'plus')
  const deployedProfile = join(RELEASE, 'profiles', 'plus')
  mkdirSync(profile, { recursive: true })
  for (const name of ['package.json', 'cordis.yml', 'cordis.patch.yml', 'pnpm-workspace.yaml', 'compatibility.json']) {
    const source = join(deployedProfile, name)
    if (existsSync(source)) copyFileSync(source, join(profile, name))
  }
  // Quiet the dev instance: the patrol guardian would spend model turns on a
  // schedule unrelated to the scope under test.
  const patchPath = join(profile, 'cordis.patch.yml')
  const patch = readFileSync(patchPath, 'utf8')
    .replace(/(id: system-patrol[\s\S]*?enabled: )true/u, '$1false')
    .replace(/(id: knowledge-base[\s\S]*?storageRoot: )"~\/kb"/u, `$1"${join(home, 'kb')}"`)
  writeFileSync(patchPath, patch)
  const modules = join(profile, 'node_modules')
  mkdirSync(modules, { recursive: true })
  const deployedModules = join(deployedProfile, 'node_modules')
  for (const entry of readdirSync(deployedModules)) {
    if (entry === '@sparkelf') continue
    symlinkSync(join(deployedModules, entry), join(modules, entry), 'dir')
  }
  const scope = join(modules, '@sparkelf')
  mkdirSync(scope, { recursive: true })
  for (const entry of readdirSync(join(deployedModules, '@sparkelf'))) {
    if (entry === 'dsh-bot-agent') continue
    symlinkSync(join(deployedModules, '@sparkelf', entry), join(scope, entry), 'dir')
  }
  const bot = join(scope, 'dsh-bot-agent')
  mkdirSync(join(bot, 'lib'), { recursive: true })
  const deployedBot = join(deployedModules, '@sparkelf', 'dsh-bot-agent')
  const libSource = botLibDir ?? join(deployedBot, 'lib')
  copyFileSync(join(deployedBot, 'package.json'), join(bot, 'package.json'))
  copyFileSync(join(libSource, 'client.js'), join(bot, 'lib', 'client.js'))
  copyFileSync(variant === 'stale' ? STALE_HOST_LIB : join(libSource, 'index.js'), join(bot, 'lib', 'index.js'))
  if (existsSync(join(libSource, 'client.js.map'))) copyFileSync(join(libSource, 'client.js.map'), join(bot, 'lib', 'client.js.map'))
  cpSync(join(libSource, 'types'), join(bot, 'lib', 'types'), { recursive: true })
}

/** Wait for the CLI's launch line and verify the root answers. */
async function waitForLaunch(home, port, child) {
  const logPath = join(home, 'web.log')
  const deadline = Date.now() + 5 * 60_000
  const prefix = `dsh web: http://127.0.0.1:${String(port)}/`
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`dev instance exited early with ${String(child.exitCode)}; see ${logPath}`)
    if (existsSync(logPath)) {
      const line = readFileSync(logPath, 'utf8').split(/\r?\n/u).find(candidate => candidate.startsWith(prefix))
      if (line !== undefined) {
        const launchURL = line.slice('dsh web: '.length).split(/\s/u, 1)[0]
        const response = await fetch(launchURL, { redirect: 'manual' })
        // undici answers an opaque redirect (status 0) for the token hop; a
        // direct 200 is the already-admitted root.
        if (response.status === 0 || response.status === 200 || response.status === 303) return launchURL
      }
    }
    await sleep(500)
  }
  throw new Error(`dev instance on ${String(port)} did not become ready; see ${logPath}`)
}

/**
 * Create and launch one isolated instance.
 * @param options - cache root, port, host variant, and optional repo-built bot lib.
 * @returns the running instance handle.
 */
export async function startDevInstance({ stateRoot, port, variant = 'current', botLibDir }) {
  const home = join(stateRoot, `home-${variant}`)
  if (existsSync(home)) rmSync(home, { recursive: true, force: true })
  mkdirSync(home, { recursive: true })
  seedHomeConfiguration(home)
  seedKnowledge(home)
  buildProfile(home, variant, botLibDir)
  const log = join(home, 'web.log')
  writeFileSync(log, '')
  const fd = openSync(log, 'a')
  const child = spawn(process.execPath, [
    join(RELEASE, 'apps', 'cli', 'lib', 'bin.js'),
    '--profile', 'plus', '--port', String(port), '--no-open',
    '--public-url', `http://127.0.0.1:${String(port)}/`,
    '--trusted-host', `127.0.0.1:${String(port)}`,
  ], {
    cwd: RELEASE,
    env: { ...process.env, DSH_HOME: home },
    detached: true,
    stdio: ['ignore', fd, fd],
  })
  child.unref()
  closeSync(fd)
  const launchURL = await waitForLaunch(home, port, child)
  return { home, port, baseURL: `http://127.0.0.1:${String(port)}`, launchURL, child }
}

/** Stop one instance's process group. */
export function stopDevInstance(instance) {
  try { process.kill(-instance.child.pid, 'SIGTERM') } catch (error) {
    if (error?.code !== 'ESRCH') throw error
  }
}
