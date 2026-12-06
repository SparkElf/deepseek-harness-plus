/**
 * Boot smoke for a release mirror: cold-start it in an isolated home and refuse a boot
 * that skips a profile bundle or leaves a module waiting for activation.
 *
 * Why this exists
 * ---------------
 * A bundle row that does not resolve under its installed directory name is skipped by the
 * loader, which prints `skipping profile bundle "<name>": <reason>` to stderr and continues.
 * The service still listens and answers HTTP 200, so every materialisation and import check
 * passes while the capability is silently absent. Measured on plus-133: `@sparkelf/dsh-better-sidebar`
 * (installed under the alias directory `dsh-better-sidebar`) and a brand-official row with no
 * `dsh.bundle` were both skipped at boot. Sampling a real cold boot is what surfaces them before
 * a switch stops the serving release.
 *
 * The boot runs against a throwaway DSH_HOME with the target profile linked in, on an ephemeral
 * port, so it never touches the serving home or port. The scanner is a pure function so its
 * detection boundary is unit-tested without a boot.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, symlinkSync, rmSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The boot-log lines that mean a declared capability did not mount. */
const DEFECT_PATTERN = /skipping profile bundle|waiting for activation/u

/**
 * Return the boot-log lines that report a skipped bundle or a module waiting for activation.
 * @param text - captured boot output (stdout and stderr).
 * @returns the matching lines, empty when the boot mounted everything it declared.
 */
export function scanBootLog(text) {
  return String(text).split('\n').filter(line => DEFECT_PATTERN.test(line))
}

/** Reserve an ephemeral TCP port and release it before the boot binds it. */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

/** Whether something accepts a TCP connection on the port. */
function portOpen(port) {
  return new Promise(resolve => {
    const probe = connect({ host: '127.0.0.1', port })
    const settle = open => { probe.destroy(); resolve(open) }
    probe.once('connect', () => settle(true))
    probe.once('error', () => settle(false))
  })
}

/**
 * Cold-start the mirror's CLI in an isolated home and capture its boot output.
 * @param mirror - release tree whose apps/cli/lib/bin.js boots.
 * @param profileDirectory - the mirror's installed profile, linked into the throwaway home.
 * @param ceilingMs - wall-clock budget for the boot to listen before it is sampled and stopped.
 * @returns the captured boot output.
 */
export async function sampleBoot(mirror, profileDirectory, ceilingMs = 45_000) {
  const home = mkdtempSync(join(tmpdir(), 'check-target-boot-'))
  const port = await freePort()
  let child
  try {
    mkdirSync(join(home, 'profiles'), { recursive: true })
    symlinkSync(profileDirectory, join(home, 'profiles', 'plus'), 'dir')
    const chunks = []
    child = spawn(process.execPath, [
      join(mirror, 'apps', 'cli', 'lib', 'bin.js'),
      '--profile', 'plus', '--port', String(port), '--no-open',
    ], {
      env: { ...process.env, DSH_HOME: home },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    })
    child.stdout.on('data', chunk => chunks.push(chunk))
    child.stderr.on('data', chunk => chunks.push(chunk))
    const exited = new Promise(resolve => child.once('exit', resolve))
    const deadline = Date.now() + ceilingMs
    // The skip report prints during profile load, before the web server listens; sampling
    // once it listens (or the budget ends, or it exits) captures it either way.
    while (Date.now() < deadline) {
      if (await portOpen(port)) break
      if (child.exitCode !== null || child.signalCode !== null) break
      await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 250))])
    }
    return Buffer.concat(chunks).toString('utf8')
  } finally {
    if (child !== undefined && child.exitCode === null && child.signalCode === null) {
      try {
        if (process.platform === 'win32') child.kill()
        else process.kill(-child.pid, 'SIGTERM')
      } catch { /* already gone */ }
    }
    rmSync(home, { recursive: true, force: true })
  }
}
