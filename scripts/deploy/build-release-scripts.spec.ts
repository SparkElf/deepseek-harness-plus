import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// Behavior specs for the two host release build scripts absorbed from the 2026-12-13 host hotfix.
// Each case owns its temporary DSH_HOME, repo, mirror, and PATH stub, and removes them afterward,
// so the spec passes beside the other forked workers (scripts/AGENTS.md execution model).
const deployDir = import.meta.dirname
const buildRelease = resolve(deployDir, 'build-personal-release.sh')
const plusBuild = resolve(deployDir, 'dsh-plus-build')
const dockerfile = readFileSync(resolve(deployDir, '../../images/workspace/context/Dockerfile.plus-cli-src'), 'utf8')
const applyPlus = readFileSync(resolve(deployDir, '../../images/workspace/context/apply-plus.sh'), 'utf8')
const bash = '/bin/bash'
const git = '/usr/bin/git'

const fixtures: string[] = []
afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function fixture(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  fixtures.push(root)
  return root
}

/** A git repo with an older commit O and a HEAD commit B, the plus manifest, and an upstream lock. */
function repoFixture(lockTag: string, runtimeVersion: string): { repo: string; base: string; older: string } {
  const repo = fixture('dsh-build-release-repo-')
  mkdirSync(join(repo, 'packages/bundle/plus'), { recursive: true })
  mkdirSync(join(repo, 'downstream'), { recursive: true })
  const env = { ...process.env, GIT_AUTHOR_NAME: 'spec', GIT_AUTHOR_EMAIL: 'spec@local', GIT_COMMITTER_NAME: 'spec', GIT_COMMITTER_EMAIL: 'spec@local' }
  spawnSync(git, ['init', '-q', repo], { env })
  writeFileSync(join(repo, 'README'), 'older\n')
  spawnSync(git, ['-C', repo, 'add', 'README'], { env })
  spawnSync(git, ['-C', repo, 'commit', '-qm', 'older'], { env })
  const older = commitOf(repo, 'HEAD')
  writeFileSync(join(repo, 'packages/bundle/plus/package.json'), JSON.stringify({
    name: '@sparkelf/dsh-plus',
    version: '0.2.9-alpha.280',
    dshPlus: { runtime: { version: runtimeVersion }, sourceBase: { revision: 'PLACEHOLDER' } },
  }, null, 2) + '\n')
  writeFileSync(join(repo, 'downstream/upstream.lock.json'), JSON.stringify({ tag: lockTag }, null, 2) + '\n')
  spawnSync(git, ['-C', repo, 'add', 'packages', 'downstream'], { env })
  spawnSync(git, ['-C', repo, 'commit', '-qm', 'base'], { env })
  return { repo, base: commitOf(repo, 'HEAD'), older }
}

function commitOf(repo: string, ref: string): string {
  return spawnSync(git, ['-C', repo, 'rev-parse', '--verify', `${ref}^{commit}`], { encoding: 'utf8' }).stdout.trim()
}

function tag(repo: string, name: string, ref: string): void {
  spawnSync(git, ['-C', repo, 'tag', name, ref], { encoding: 'utf8' })
}

/** Run build-personal-release.sh --dry-run and return the resolved `tag/base:` plan line. */
function dryRun(repo: string, home: string, base: string, extra: string[] = []): string {
  const release = join(home, 'releases/plus/spec-target')
  const result = spawnSync(bash, [buildRelease, '--release', release, '--repo', repo, '--base', base, '--allow-unmerged', '--dry-run', ...extra], {
    encoding: 'utf8',
    env: { ...process.env, DSH_HOME: home, CI: 'true' },
  })
  if (result.status !== 0) throw new Error(`dry-run failed (${result.status}): ${result.stdout}\n${result.stderr}`)
  const line = result.stdout.split('\n').find(entry => entry.includes('tag/base:'))
  if (line === undefined) throw new Error('no tag/base plan line: ' + result.stdout)
  return line.trim()
}

describe('build-personal-release.sh --tag smart resolution', () => {
  it('defaults to the upstream lock tag when it resolves to --base', () => {
    const { repo, base } = repoFixture('dsh-v0.3.0-rc.1', '0.3.0-rc.1')
    tag(repo, 'dsh-v0.3.0-rc.1', base)
    const home = fixture('dsh-build-release-home-')
    expect(dryRun(repo, home, base)).toBe(`tag/base:    dsh-v0.3.0-rc.1 (${base})`)
  })

  it('falls back to dsh-v<runtime.version> when the lock tag resolves elsewhere but the runtime tag matches --base', () => {
    const { repo, base, older } = repoFixture('dsh-v0.3.0-rc.1', '0.3.0-rc.2')
    tag(repo, 'dsh-v0.3.0-rc.1', older) // lock tag does NOT resolve to --base
    tag(repo, 'dsh-v0.3.0-rc.2', base) // derived runtime tag DOES resolve to --base
    const home = fixture('dsh-build-release-home-')
    expect(dryRun(repo, home, base)).toBe(`tag/base:    dsh-v0.3.0-rc.2 (${base})`)
  })

  it('resolves to a bare commit when neither the lock tag nor the runtime tag matches --base', () => {
    const { repo, base, older } = repoFixture('dsh-v0.3.0-rc.1', '0.3.0-rc.1')
    tag(repo, 'dsh-v0.3.0-rc.1', older) // both spellings name the same tag, pointing away from --base
    const home = fixture('dsh-build-release-home-')
    expect(dryRun(repo, home, base)).toBe(`tag/base:    <commit> (${base})`)
  })

  it('honors an explicit --tag over the lock default', () => {
    const { repo, base } = repoFixture('dsh-v0.3.0-rc.1', '0.3.0-rc.1')
    tag(repo, 'custom-base', base)
    const home = fixture('dsh-build-release-home-')
    expect(dryRun(repo, home, base, ['--tag', 'custom-base'])).toBe(`tag/base:    custom-base (${base})`)
  })
})

/** A mirror fixture carrying the post-apply artifact markers and a PATH pnpm stub that logs calls. */
function mirrorFixture(withMarkers: boolean): { mirror: string; home: string; pnpmLog: string; stubDir: string } {
  const mirror = fixture('dsh-plus-build-mirror-')
  const home = fixture('dsh-plus-build-home-')
  mkdirSync(join(mirror, 'packages'), { recursive: true })
  mkdirSync(join(mirror, 'apps/cli/lib'), { recursive: true })
  mkdirSync(join(mirror, '.dsh-build'), { recursive: true })
  writeFileSync(join(mirror, 'apps/cli/lib/bin.js'), '// stub entry\n')
  writeFileSync(join(mirror, 'package.json'), JSON.stringify({ name: 'mirror-fixture', private: true, version: '0.0.0' }, null, 2) + '\n')
  writeFileSync(join(mirror, '.dsh-build/client-build-environment.json'), JSON.stringify({ environment: { DSH_CLIENT_BUILD_PROFILE: 'official' } }, null, 2) + '\n')
  if (withMarkers) writeFileSync(join(mirror, '.dataops-official-build.json'), JSON.stringify({ sourceRevision: 'x', patchsetDigest: 'y', builtAt: 'z' }, null, 2) + '\n')
  const stubDir = fixture('dsh-plus-build-stub-')
  const pnpmLog = join(stubDir, 'pnpm-calls.log')
  writeFileSync(join(stubDir, 'pnpm'), `#!/bin/bash\necho "$@" >> "${pnpmLog}"\nexit 0\n`)
  spawnSync('/bin/chmod', ['+x', join(stubDir, 'pnpm')])
  return { mirror, home, pnpmLog, stubDir }
}

function runPlusBuild(mirror: string, home: string, stubDir: string, postApply: boolean): { status: number | null; stdout: string; stderr: string } {
  const args = postApply ? ['--post-apply', mirror] : [mirror]
  const result = spawnSync(bash, [plusBuild, ...args], {
    encoding: 'utf8',
    env: { ...process.env, DSH_HOME: home, CI: 'true', DSH_HEAVY_GATED: '1', PATH: `${stubDir}:${process.env.PATH ?? ''}` },
  })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

describe('dsh-plus-build --post-apply artifact reuse', () => {
  it('skips install and build when the post-apply markers are present', () => {
    const { mirror, home, stubDir } = mirrorFixture(true)
    const result = runPlusBuild(mirror, home, stubDir, true)
    expect(result.stdout).toContain('post-apply mode: reusing build:official artifacts')
    expect(result.stdout).not.toContain('[build] install')
    expect(result.stdout).not.toContain('[build] build --profile official')
    expect(result.status).toBe(0)
  })

  it('negative control: without the markers it takes the install-and-build branch', () => {
    const { mirror, home, stubDir } = mirrorFixture(false)
    const result = runPlusBuild(mirror, home, stubDir, true)
    expect(result.stdout).not.toContain('post-apply mode')
    expect(result.stdout).toContain('[build] install')
    expect(result.stdout).toContain('[build] build --profile official')
  })
})

describe('workspace image profile-lockfile reconciliation', () => {
  const buildPersonal = readFileSync(buildRelease, 'utf8')

  it('Dockerfile no longer requires a host profile-lockfile context directory', () => {
    expect(dockerfile).not.toMatch(/^COPY profile-lockfile\//m)
    expect(dockerfile).not.toMatch(/^COPY rewrite-profile-deps\.mjs/m)
  })

  it('apply-plus.sh delegates source phase to --source-only and leaves the fetch to apply', () => {
    expect(applyPlus).toContain('if [ -f /opt/profile-lockfile/pnpm-lock.yaml ]; then')
    // apply owns the fetch after it materializes the npm patches; a premature fetch here would
    // refuse on the shipped lockfile's patchedDependencies before the patch payload exists.
    expect(applyPlus).not.toMatch(/pnpm fetch/)
    expect(applyPlus).toContain('cp "$lockdir/pnpm-lock.yaml" "$lockdir/package.json"')
    expect(applyPlus).toContain('apply_args+=(--source-only)')
    // The online fallback branch runs apply without the fetch/frozen copy.
    expect(applyPlus).toMatch(/else\s*\n\s*PNPM_CONFIG_REGISTRY/)
    // pnpm 11 reads PNPM_CONFIG_*, not npm_config_*; the frozen/offline mode travels on the CLI.
    expect(applyPlus).not.toMatch(/npm_config_frozen_lockfile/)
    expect(applyPlus).not.toMatch(/npm_config_offline/)
    expect(applyPlus).toContain('PNPM_CONFIG_STORE_DIR=/opt/pnpm-store-profile')
    // The frozen install moves the staged carrier (excluded from the shipped lockfile) to
    // .ignored; apply-plus.sh restores it idempotently so the profile keeps its launcher.
    expect(applyPlus).toContain('node_modules/.ignored/@sparkelf/dsh-plus')
    expect(applyPlus).toMatch(/mv "\$profile_dir\/node_modules\/\.ignored\/@sparkelf\/dsh-plus"/u)
  })

  it('build-personal-release.sh stages @sparkelf/dsh-plus in registry mode and leaves the fetch to apply', () => {
    expect(buildPersonal).not.toContain('--dist-source')
    expect(buildPersonal).not.toContain('.dist-plus-stage')
    expect(buildPersonal).not.toMatch(/pnpm install --no-frozen-lockfile --ignore-scripts/)
    expect(buildPersonal).toContain('"$NPM_BIN" pack "@sparkelf/dsh-plus@${DIST_VERSION}"')
    expect(buildPersonal).not.toMatch(/pnpm fetch/)
    expect(buildPersonal).toContain('cp "$LOCKDIR/pnpm-lock.yaml" "$LOCKDIR/package.json" "$P/"')
    // The frozen install moves the staged carrier to .ignored; the builder restores it so
    // check-deploy-pins still resolves node_modules/@sparkelf/dsh-plus.
    expect(buildPersonal).toContain('node_modules/.ignored/@sparkelf/dsh-plus')
    expect(buildPersonal).toMatch(/mv "\$P\/node_modules\/\.ignored\/@sparkelf\/dsh-plus"/u)
  })

  it('build-personal-release.sh applies in two phases so the profile pnpmfile enumerates the patched official roster', () => {
    const sourcePhase = buildPersonal.indexOf('apply --dsh-root "$M" --edition "$EDITION" --source-only')
    const profilePhase = buildPersonal.indexOf('apply --dsh-root "$M" --edition "$EDITION" --skip-build')
    expect(sourcePhase).toBeGreaterThan(-1)
    expect(profilePhase).toBeGreaterThan(sourcePhase)
    // No unflagged single-phase apply remains: it would write the bare-archive roster pnpmfile
    // before the source patches, and the frozen install would refuse the shipped checksum.
    expect(buildPersonal).not.toContain('apply --dsh-root "$M" --edition "$EDITION" )')
  })
})
