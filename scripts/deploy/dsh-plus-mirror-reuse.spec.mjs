import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { computeBaseFingerprint } from './mirror-base-fingerprint.mjs'

// 治理 G②：base 不变（tag/补丁集/构建签名/ABI 同）且未给 --reuse-from/--force 时，dsh-plus-mirror
// 必须拒绝全量重建并给出 reuse 命令。守卫在 cmd_build 早期（任何删除/构建前）触发，夹具只跑拒绝路径，
// 不触网、不跑重构建。--force 与 assert_not_in_use/assert_target_is_new 的 --force 同为操作员出口。
// 每个夹具自有临时 PLUS_REPO/DSH_HOME 并在 afterEach 清理（scripts/AGENTS.md 并行执行模型）。
const mirrorScript = resolve(import.meta.dirname, 'dsh-plus-mirror')
const fingerprintHelper = resolve(import.meta.dirname, 'mirror-base-fingerprint.mjs')
const fixtures = []
afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'mirror-reuse-'))
  fixtures.push(root)
  const repo = join(root, 'repo')
  const home = join(root, 'home')
  mkdirSync(join(repo, 'scripts', 'deploy'), { recursive: true })
  mkdirSync(join(home, 'releases', 'plus'), { recursive: true })
  const env = { GIT_AUTHOR_NAME: 'spec', GIT_AUTHOR_EMAIL: 'spec@local', GIT_COMMITTER_NAME: 'spec', GIT_COMMITTER_EMAIL: 'spec@local' }
  spawnSync('git', ['init', '-q', repo], { env })
  writeFileSync(join(repo, 'README'), 'base\n')
  // The guard reads the build script hash; a stub stands in for dsh-plus-build in the fixture repo.
  writeFileSync(join(repo, 'scripts', 'deploy', 'dsh-plus-build'), '#!/usr/bin/env bash\nexit 0\n')
  copyFileSync(fingerprintHelper, join(repo, 'scripts', 'deploy', 'mirror-base-fingerprint.mjs'))
  spawnSync('git', ['-C', repo, 'add', 'README', 'scripts'], { env })
  spawnSync('git', ['-C', repo, 'commit', '-qm', 'base'], { env })
  spawnSync('git', ['-C', repo, 'tag', 'vSpec'], { env })
  const tagCommit = spawnSync('git', ['-C', repo, 'rev-parse', 'refs/tags/vSpec^{commit}'], { encoding: 'utf8' }).stdout.trim()
  const stamp = computeBaseFingerprint({ plusRepo: repo, tag: 'vSpec', tagCommit, buildScript: join(repo, 'scripts', 'deploy', 'dsh-plus-build') })
  return { root, repo, home, stamp, tagCommit }
}

function writeStamp(home, name, stamp) {
  const dir = join(home, 'releases', 'plus', name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, '.dsh-mirror-base.json'), `${JSON.stringify(stamp, null, 2)}\n`)
  return dir
}

function runBuild({ repo, home }, args) {
  return spawnSync('bash', [mirrorScript, 'build', '--tag', 'vSpec', '--into', join(home, 'releases', 'plus', 'next'), ...args], {
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, DSH_HOME: home, PLUS_REPO: repo },
  })
}

describe('dsh-plus-mirror base-unchanged reuse guard', () => {
  it('refuses a full rebuild when a prior mirror carries the identical base, and names the reuse command', () => {
    const ctx = fixture()
    const prev = writeStamp(ctx.home, 'plus-prev', ctx.stamp)
    const result = runBuild(ctx, [])
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('base unchanged')
    expect(result.stderr).toContain(`--reuse-from ${prev}`)
    // The guard fires before any removal: the target was never created.
    expect(result.stderr).not.toContain('refusing to build into a release that is in use')
  })

  it('does not refuse when the prior base differs (patch set changed)', () => {
    const ctx = fixture()
    writeStamp(ctx.home, 'plus-prev', { ...ctx.stamp, baseSignature: 'different', patchSetSha256: 'different' })
    const result = runBuild(ctx, [])
    expect(result.stderr).not.toContain('base unchanged')
    // Guard passed; the run stops later at the in-use check (fixture home has no supervisor helper).
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('refusing to build into a release that is in use')
  })

  it('skips the guard when --reuse-from is given (the reuse path verifies the source instead)', () => {
    const ctx = fixture()
    writeStamp(ctx.home, 'plus-prev', ctx.stamp)
    const result = runBuild(ctx, ['--reuse-from', join(ctx.root, 'absent-source')])
    expect(result.status).toBe(2)
    expect(result.stderr).not.toContain('base unchanged')
    expect(result.stderr).toContain('--reuse-from does not exist')
  })

  it('does not refuse when no stamped base exists yet (old builds carry no fingerprint)', () => {
    const ctx = fixture()
    const result = runBuild(ctx, [])
    expect(result.stderr).not.toContain('base unchanged')
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('refusing to build into a release that is in use')
  })
})
