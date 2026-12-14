import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * The built executable, not the TypeScript source.
 *
 * A child process launched from outside the repository cannot resolve the \`tsx\`
 * loader that a source launch needs, and a published command never runs from a
 * checkout to begin with. The built file is what an installation actually runs, so
 * that is what these assertions exercise.
 */
const bin = fileURLToPath(new URL('../lib/bin.js', import.meta.url))
const built = existsSync(bin)

/**
 * Run the built command from one working directory.
 *
 * The working directory is the variable under test: a command installed with
 * \`npm install -g\` must work from anywhere, and the failure it once produced named
 * the working directory rather than the installation.
 * @param cwd - directory to run the command from.
 * @param args - argv after the executable and script name.
 * @returns captured stdout, stderr, and exit status.
 */
function runFrom(cwd: string, args: readonly string[]): { stdout: string; stderr: string; status: number | null } {
  const result = spawnSync(process.execPath, [bin, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
  })
  return { stdout: result.stdout ?? '', stderr: result.stderr ?? '', status: result.status }
}

describe.skipIf(!built)('standalone command location independence', () => {
  it('does not read the installation from the working directory', () => {
    // The command resolves @sparkelf/dsh-plus from its own file. When it read
    // process.cwd() instead, every directory but the install root reported that the
    // distribution was "not installed in <cwd>".
    for (const cwd of ['/', '/tmp', fileURLToPath(new URL('../../../..', import.meta.url))]) {
      const result = runFrom(cwd, ['status'])
      expect(result.stderr).not.toContain('run this command from the directory that installed it')
      expect(result.stderr).not.toContain('is not installed in ' + cwd)
    }
  })

  it('reports the distribution from a directory outside the repository', () => {
    // \`status\` answers whether the server runs, which requires resolving the
    // distribution first; reaching that answer proves the resolution succeeded.
    const result = runFrom('/', ['status'])
    expect(result.stdout + result.stderr).toMatch(/Plus is (not running|already running)/u)
  })
})

describe.skipIf(!built)('unattended capability selection', () => {
  it('rejects a capability the release does not offer', () => {
    // A stated selection is the only way an unattended install chooses capabilities, so
    // a name this release does not offer has to fail rather than enable nothing: the
    // deployment would otherwise start without a capability its caller believes it asked for.
    const result = runFrom('/', ['start', '--capabilities', 'not-a-capability', '--no-open'])
    expect(result.status).not.toBe(0)
    expect(result.stdout + result.stderr).toContain('unknown capability')
  })

  it('materializes the intranet-team edition without installing it (--dry-run)', () => {
    // A deployment states the edition and the image snapshots the files; the dependency
    // install belongs to the image build, not to this assertion. Writing the profile proves
    // the edition projected and the flags parsed, and it keeps the test off the network.
    const home = mkdtempSync(join(tmpdir(), 'dsh-plus-dry-run-'))
    try {
      const result = spawnSync(process.execPath, [bin, 'install', '--edition', 'intranet-team', '--dry-run'], {
        cwd: '/',
        encoding: 'utf8',
        timeout: 60_000,
        env: { ...process.env, DSH_HOME: home },
      })
      expect(result.status).toBe(0)
      const profile = JSON.parse(readFileSync(join(home, 'profiles', 'dataops-web', 'package.json'), 'utf8')) as {
        dependencies: Record<string, string>
        dsh: { profile: { bundles: string[] } }
      }
      expect(profile.dsh.profile.bundles.length).toBeGreaterThan(20)
      expect(Object.keys(profile.dependencies).filter(name => name.startsWith('@deepseek-ai/'))).toEqual([])
      expect(profile.dependencies['@sparkelf/dsh-plus']).toBeDefined()
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('rejects a nonexistent --dsh-root on install and advertises source apply in help', () => {
    const help = runFrom('/', ['install', '--help'])
    expect(help.status).toBe(0)
    expect(help.stdout).toContain('--dsh-root')
    expect(help.stdout).toContain('--edition')

    const missing = runFrom('/', ['install', '--dsh-root', '/tmp/dsh-plus-definitely-missing-checkout'])
    expect(missing.status).not.toBe(0)
    expect(missing.stdout + missing.stderr).toContain('dsh-root does not exist')
  })

  it('prints minimal inspect metadata without republish redirects', () => {
    const result = runFrom('/', ['inspect'])
    expect(result.status).toBe(0)
    const parsed = JSON.parse(result.stdout) as Record<string, unknown>
    expect(parsed.redirects).toBeUndefined()
    expect(parsed.redirectPatch).toBeUndefined()
    expect(typeof parsed.runtime).toBe('string')
  })
})
