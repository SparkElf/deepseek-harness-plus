/**
 * Fail a mirror promotion that would discard a local change no patch reproduces.
 *
 * The runtime mirror is a checkout the deployment serves, and a promotion rebuilds it with
 * \`dsh-plus apply\`: reset the tree, then reapply the declared patch set. Any uncommitted
 * change the patch set does not cover is therefore deleted by the promotion. That is not
 * hypothetical — four WSL path-translation files were lost this way when 3080 moved to
 * 0.1.6-alpha.1, and the served page showed a red failure toast and a blank icon.
 *
 * The check answers one question per uncommitted file: does some declared patch's payload
 * touch this path? A file that exists in the repository does not count — the mirror is
 * rebuilt from patch payloads, so only a patch reproduces a change into it.
 *
 * It also refuses a mirror that the running deployment is using. `dsh-plus-mirror build` begins by
 * removing its target, so aiming a rebuild at the served tree removes the service runtime and every
 * process loaded from it - including, when the command is issued from a session that tree serves,
 * the tool the command needs to repair its own mistake. Measured 2026-10-11: the rebuild took 3080
 * to 404 and left the issuing session unable to run any command for five rounds.
 *
 * Usage:
 *   tsx scripts/verify-plus-mirror-promotion.ts --mirror <path> [--patches <path>]
 */

import { execFileSync } from 'node:child_process'
import { realpathSync, existsSync, readFileSync, readdirSync, readlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const defaultPatchRoot = resolve(root, 'packages/bundle/plus/patches')

/** Paths git reports as modified, staged, or untracked, excluding build output. */
function localChanges(mirror: string): string[] {
  const output = execFileSync('git', ['status', '--porcelain'], { cwd: mirror, encoding: 'utf8' })
  const paths: string[] = []
  for (const line of output.split('\n')) {
    if (line.trim() === '') continue
    const path = line.slice(3).trim()
    if (path === '' || path.startsWith('profile/') || path.startsWith('node_modules/')) continue
    if (path.endsWith('pnpm-lock.yaml') || path.endsWith('package-lock.json')) continue
    paths.push(path)
  }
  return paths
}

/**
 * Every release directory a running process or the profile link currently names.
 *
 * A process names its own release in argv and keeps using that tree for its whole life, which makes
 * it the strongest evidence available without asking the service. The search itself is excluded:
 * this command carries the mirror path under test in its own arguments, so counting that would
 * report every mirror as in use. Measured - without the exclusion the check always refused.
 * @returns absolute release directories, one entry per distinct user.
 */
function releasesInUse(): Set<string> {
  const found = new Set<string>()
  // A release is the first two segments under releases/, because that is the tree a rebuild
  // removes. A trailing quote is stripped: systemd quotes ExecStart arguments.
  const remember = (text: string): void => {
    for (const match of text.matchAll(/\/root\/\.dsh\/releases\/([^\/\s"]+\/[^\/\s"]+)/gu)) {
      if (match[1] !== undefined) found.add(resolve('/root/.dsh/releases', match[1]))
    }
  }
  try {
    remember(readlinkSync('/root/.dsh/profiles/plus'))
  } catch {
    // No profile link means no launcher resolved one, which is not evidence of anything.
  }
  try {
    for (const line of execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' }).split('\n')) {
      if (line.includes('verify-plus-mirror-promotion')) continue
      remember(line)
    }
  } catch {
    // ps unavailable is not evidence of anything.
  }
  return found
}

function collectPatchDirectory(directory: string, paths: Set<string>): void {
  if (!existsSync(directory)) return
  for (const file of readdirSync(directory)) {
    if (!file.endsWith('.patch')) continue
    const payload = readFileSync(resolve(directory, file), 'utf8')
    // Not anchored to line start: a payload may omit the newline after its last hunk
    // header, which fuses the next 'diff --git' onto that line. Measured — one shipped
    // patch carries three file headers and only the first begins a line.
    for (const match of payload.matchAll(/diff --git a\/(\S+)/gu)) {
      if (match[1] !== undefined) paths.add(match[1])
    }
  }
}

/** Every repository path any patch payload touches. */
function patchedPaths(patchRoot: string): Set<string> {
  if (!existsSync(patchRoot)) {
    throw new Error('verify-plus-mirror-promotion: patch root does not exist: ' + patchRoot)
  }
  const paths = new Set<string>()
  // Support both flat `packages/bundle/plus/patches/*.patch` and `<distribution>/patches/*.patch`
  // as well as legacy multi-package `<root>/<pkg>/patches/*.patch` layouts.
  collectPatchDirectory(patchRoot, paths)
  collectPatchDirectory(resolve(patchRoot, 'patches'), paths)
  for (const entry of readdirSync(patchRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    collectPatchDirectory(resolve(patchRoot, entry.name, 'patches'), paths)
  }
  return paths
}

function main(): void {
  const argv = process.argv.slice(2)
  const mirrorIndex = argv.indexOf('--mirror')
  if (mirrorIndex < 0 || argv[mirrorIndex + 1] === undefined) {
    throw new Error('usage: verify-plus-mirror-promotion --mirror <path> [--patches <path>]')
  }
  const mirrorArgument = argv[mirrorIndex + 1]
  if (mirrorArgument === undefined) throw new Error('--mirror requires a path')
  const mirror = resolve(mirrorArgument)
  const patchesIndex = argv.indexOf('--patches')
  const patchesArgument = argv[patchesIndex + 1]
  if (patchesIndex >= 0 && patchesArgument === undefined) throw new Error('--patches requires a path')
  // The index is what says the option was given: without it, `argv[index + 1]` reads whatever
  // follows in the list, which is a later option for any invocation that omits `--patches`.
  const patchRoot = patchesIndex < 0 || patchesArgument === undefined ? defaultPatchRoot : resolve(patchesArgument)

  if (releasesInUse().has(mirror)) {
    console.error('verify-plus-mirror-promotion: ' + mirror + ' is the release a running deployment is using')
    console.error('')
    console.error('A promotion removes this tree and rebuilds it, which takes the service runtime and every')
    console.error('process loaded from it - including the tool that would repair the removal.')
    console.error('Build into a new directory and switch to it instead.')
    process.exitCode = 1
    return
  }

  const changes = localChanges(mirror)
  const covered = patchedPaths(patchRoot)
  const orphaned = changes.filter(path => !covered.has(path))

  if (orphaned.length > 0) {
    console.error('verify-plus-mirror-promotion: ' + String(orphaned.length) + ' local change(s) no patch reproduces:')
    for (const path of orphaned) console.error('  ' + path)
    console.error('')
    console.error('A promotion resets this mirror and reapplies the patch set, so each of these will be deleted.')
    console.error('Convert each into a patch package before promoting, or revert it.')
    process.exitCode = 1
    return
  }
  console.info('verify-plus-mirror-promotion: all ' + String(changes.length) + ' local change(s) have a patch')
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main()
