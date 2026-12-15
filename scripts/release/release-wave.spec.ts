import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// @ts-expect-error The conductor is runtime JavaScript without declaration artifacts.
import { KB_COCKPIT, computeWaves, orchestrate, plusMemberDirectories, pool, readbackSweep, syncMirror } from './release-wave.mjs'
// @ts-expect-error The publisher is runtime JavaScript without declaration artifacts.
import { pluginDirectories } from './publish-plus.mjs'

/** The live repository root, for the plus-members coverage assertion against packages/plus. */
const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))

/** A published member and a wave plan row, mirrored from the conductor's untyped JavaScript. */
interface Member { name: string; version: string }
interface Wave { id: string; members: Member[]; commands: { args: string[] }[] }

/** Build a minimal release root: three downstream plugins (two are kb-cockpit) plus the distribution manifest. */
function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'release-wave-spec-'))
  const plugins = resolve(root, 'downstream/packages/plugins')
  const write = (base: string, name: string, version: string): void => {
    const dir = join(plugins, base)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version, scripts: { build: 'tsc' } }))
  }
  write('knowledge-base', '@sparkelf/dsh-knowledge-base', '0.6.81')
  write('cockpit-3d-generator', '@sparkelf/dsh-cockpit-3d-generator', '0.1.1')
  write('foo-plugin', '@sparkelf/dsh-foo-plugin', '0.2.0')
  // A private plugin must be excluded from every wave.
  const priv = join(plugins, 'private-plugin'); mkdirSync(priv, { recursive: true })
  writeFileSync(join(priv, 'package.json'), JSON.stringify({ name: '@sparkelf/dsh-private', version: '1.0.0', private: true, scripts: { build: 'tsc' } }))
  mkdirSync(resolve(root, 'packages/bundle/plus'), { recursive: true })
  writeFileSync(resolve(root, 'packages/bundle/plus/package.json'), JSON.stringify({ name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.279' }))
  // Plus members carry no build script; a private member must be excluded.
  const members = resolve(root, 'packages/plus')
  const writeMember = (base: string, name: string, version: string, priv = false): void => {
    const dir = join(members, base)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version, ...(priv ? { private: true } : {}) }))
  }
  writeMember('mcp-server', '@sparkelf/dsh-mcp-server', '0.2.9-alpha.280')
  writeMember('omitted', '@sparkelf/dsh-omitted', '0.2.9-alpha.280')
  writeMember('private-member', '@sparkelf/dsh-private-member', '1.0.0', true)
  return root
}

const roots: string[] = []
const states: string[] = []
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
  for (const path of states.splice(0)) rmSync(path, { force: true })
})
function track(root: string): string { roots.push(root); return root }
function statePath(root: string): string { const p = join(root, '.release-wave-state.json'); states.push(p); return p }

/** A command runner that records calls and succeeds, optionally failing one matching substring. */
function mockRun(failSubstring?: string) {
  const calls: string[][] = []
  const run = (command: string, args: string[]) => {
    calls.push([command, ...args])
    const joined = args.join(' ')
    if (failSubstring !== undefined && joined.includes(failSubstring)) return { status: 1, stdout: '', stderr: 'boom' }
    return { status: 0, stdout: '', stderr: '' }
  }
  return { run, calls }
}

/** A command runner whose matching member fails with npm's E409 already-published conflict. */
function e409Run(match: string, variant: 'published' | 'staged' = 'published') {
  const run = (_command: string, args: string[]) => {
    if (args.join(' ').includes(match)) {
      return {
        status: 1,
        stdout: '',
        stderr: 'npm error code E409\nnpm error 409 Conflict - PUT https://registry.npmjs.org/x - Cannot publish over previously ' + variant + ' version "1.0.0".\n',
      }
    }
    return { status: 0, stdout: '', stderr: '' }
  }
  return { run }
}

/** A readback attempt where every member is served and latest resolves it. */
function servedAttempt(members: Member[]) {
  return (_command: string, args: string[]) => {
    const name = args[1]
    const member = members.find(m => m.name === name)
    if (args.includes('versions')) return { status: 0, stdout: JSON.stringify(member ? [member.version] : []) }
    return { status: 0, stdout: member ? member.version : '' }
  }
}

describe('computeWaves', () => {
  it('partitions downstream plugins disjointly: plus-line excludes kb-cockpit', () => {
    const root = track(fixtureRoot())
    const plan: Wave[] = computeWaves({ waves: ['plus-line', 'kb-cockpit', 'plus'], stateDir: root, root })
    const plusLine = plan.find((w: Wave) => w.id === 'plus-line')!
    const kbCockpit = plan.find((w: Wave) => w.id === 'kb-cockpit')!
    expect(plusLine.members.map((m: Member) => m.name)).toEqual(['@sparkelf/dsh-foo-plugin'])
    expect(kbCockpit.members.map((m: Member) => m.name).sort()).toEqual(['@sparkelf/dsh-cockpit-3d-generator', '@sparkelf/dsh-knowledge-base'])
    const overlap = plusLine.members.filter((m: Member) => kbCockpit.members.some((k: Member) => k.name === m.name))
    expect(overlap).toEqual([])
  })
  it('publishes plus without --with-plugins (plugins are their own waves)', () => {
    const root = track(fixtureRoot())
    const plan: Wave[] = computeWaves({ waves: ['plus'], stateDir: root, root })
    const plus = plan.find((w: Wave) => w.id === 'plus')!
    expect(plus.commands[0]!.args.join(' ')).not.toContain('--with-plugins')
    expect(plus.members).toEqual([{ name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.279' }])
  })
  it('forwards the frozen-apply evidence path to publish-plus for the plus wave', () => {
    const root = track(fixtureRoot())
    const plan: Wave[] = computeWaves({
      waves: ['plus'], stateDir: root, root,
      frozenApplyEvidence: '/evidence/frozen.json',
    })
    const joined = plan.find((w: Wave) => w.id === 'plus')!.commands[0]!.args.join(' ')
    expect(joined).toContain('--frozen-apply-evidence /evidence/frozen.json')
    expect(joined).not.toContain('--boot-smoke-evidence')
  })
  it('rejects the retired republish wave so a stale invocation cannot revive it (negative control)', () => {
    const root = track(fixtureRoot())
    expect(() => computeWaves({ waves: ['republish', 'plus-line'], stateDir: root, root })).toThrow(/republish wave is retired/u)
  })
  it('excludes private and non-sparkelf plugins', () => {
    const root = track(fixtureRoot())
    expect(pluginDirectories(root).map((p: Member) => p.name)).not.toContain('@sparkelf/dsh-private')
  })
  it('derives the plus-members wave from packages/plus non-private @sparkelf, no build script required', () => {
    const root = track(fixtureRoot())
    const plan: Wave[] = computeWaves({ waves: ['plus-members'], stateDir: root, root })
    const wave = plan.find((w: Wave) => w.id === 'plus-members')!
    expect(wave.members.map((m: Member) => m.name).sort()).toEqual(['@sparkelf/dsh-mcp-server', '@sparkelf/dsh-omitted'])
    expect(wave.commands.every(c => c.args.join(' ').includes('publish-package.mjs'))).toBe(true)
  })
  it('plus-members is disjoint from plus-line and kb-cockpit', () => {
    const root = track(fixtureRoot())
    const plan: Wave[] = computeWaves({ waves: ['plus-line', 'kb-cockpit', 'plus-members'], stateDir: root, root })
    const names = (id: string): string[] => plan.find((w: Wave) => w.id === id)!.members.map((m: Member) => m.name)
    const members = names('plus-members')
    expect(members.filter(n => names('plus-line').includes(n) || names('kb-cockpit').includes(n))).toEqual([])
  })
  it('excludes private plus members', () => {
    const root = track(fixtureRoot())
    expect(plusMemberDirectories(root).map((p: Member) => p.name)).not.toContain('@sparkelf/dsh-private-member')
  })
  it('covers the nine packages/plus members on the live repository', () => {
    const plan: Wave[] = computeWaves({ waves: ['plus-members'], root: repoRoot })
    const names = plan.find((w: Wave) => w.id === 'plus-members')!.members.map((m: Member) => m.name)
    const expected = [
      '@sparkelf/dsh-plugin-backup', '@sparkelf/dsh-bot-agent', '@sparkelf/dsh-plugin-mcp-credentials',
      '@sparkelf/dsh-mcp-server', '@sparkelf/dsh-omitted', '@sparkelf/dsh-proactive-toggle',
      '@sparkelf/dsh-client-ui-skill-center', '@sparkelf/dsh-web-runtime-compat', '@sparkelf/dsh-web-search-mixed',
    ]
    for (const n of expected) expect(names).toContain(n)
  })
})

describe('orchestrate', () => {
  it('happy path: publishes all waves, one readback, one sync, state complete', async () => {
    const root = track(fixtureRoot())
    const state = statePath(root)
    const { run, calls } = mockRun()
    const members: Member[] = [
      { name: '@sparkelf/dsh-foo-plugin', version: '0.2.0' },
      { name: '@sparkelf/dsh-knowledge-base', version: '0.6.81' },
      { name: '@sparkelf/dsh-cockpit-3d-generator', version: '0.1.1' },
      { name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.279' },
    ]
    let syncCalls = 0
    const result = await orchestrate({
      source: '/mirror', waves: ['plus-line', 'kb-cockpit', 'plus'], state, root, run, concurrency: 2,
      readbackOpts: { attempt: servedAttempt(members), sleep: async () => {}, timeout: 1000, poll: 1 },
      syncOpts: { fetch: async () => { syncCalls += 1; return { ok: true, status: 200 } } },
      log: () => {},
    })
    expect(result.status).toBe('complete')
    expect(calls.some(c => c.join(' ').includes('publish-plus.mjs'))).toBe(true)
    expect(syncCalls).toBe(4) // one PUT per unique name: foo, knowledge-base, cockpit, plus
    const saved = JSON.parse(readFileSync(state, 'utf8'))
    expect(saved.status).toBe('complete')
  })
  it('failure: a failing wave writes the marker, blocks plus, skips readback and sync', async () => {
    const root = track(fixtureRoot())
    const state = statePath(root)
    const { run } = mockRun('foo-plugin')
    let readbackCalled = false
    let syncCalled = false
    const result = await orchestrate({
      source: '/mirror', waves: ['plus-line', 'kb-cockpit', 'plus'], state, root, run, concurrency: 2,
      readbackOpts: { attempt: () => { readbackCalled = true; return { status: 0, stdout: '[]' } }, sleep: async () => {}, timeout: 1, poll: 1 },
      syncOpts: { fetch: async () => { syncCalled = true; return { ok: true, status: 200 } } },
      log: () => {},
    })
    expect(result.status).toBe('failed')
    expect(readbackCalled).toBe(false)
    expect(syncCalled).toBe(false)
    const saved = JSON.parse(readFileSync(state, 'utf8'))
    expect(saved.status).toBe('failed')
    expect(saved.waves['plus-line'].status).toBe('failed')
    expect(saved.waves.plus.status).toBe('blocked')
  })
  it('resume: a wave already published is skipped', async () => {
    const root = track(fixtureRoot())
    const state = statePath(root)
    writeFileSync(state, JSON.stringify({ status: 'failed', waves: { 'kb-cockpit': { status: 'published' } }, members: {} }))
    const { run, calls } = mockRun()
    const members: Member[] = [{ name: '@sparkelf/dsh-foo-plugin', version: '0.2.0' }, { name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.279' }]
    await orchestrate({
      waves: ['plus-line', 'kb-cockpit', 'plus'], state, root, run, concurrency: 2,
      readbackOpts: { attempt: servedAttempt(members), sleep: async () => {}, timeout: 1000, poll: 1 },
      syncOpts: { fetch: async () => ({ ok: true, status: 200 }) }, log: () => {},
    })
    expect(calls.some(c => c.join(' ').includes('knowledge-base'))).toBe(false)
    expect(calls.some(c => c.join(' ').includes('foo-plugin'))).toBe(true)
  })
  it('E409 resume: an already-published plugin is skipped, readback and sync still run', async () => {
    const root = track(fixtureRoot())
    const state = statePath(root)
    const { run } = e409Run('foo-plugin')
    const members: Member[] = [
      { name: '@sparkelf/dsh-foo-plugin', version: '0.2.0' },
      { name: '@sparkelf/dsh-knowledge-base', version: '0.6.81' },
      { name: '@sparkelf/dsh-cockpit-3d-generator', version: '0.1.1' },
      { name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.279' },
    ]
    let syncCalls = 0
    const tagSyncs: { names: string[] }[] = []
    const result = await orchestrate({
      waves: ['plus-line', 'kb-cockpit', 'plus'], state, root, run, concurrency: 2,
      readbackOpts: { attempt: servedAttempt(members), sleep: async () => {}, timeout: 1000, poll: 1 },
      syncOpts: { fetch: async () => { syncCalls += 1; return { ok: true, status: 200 } } },
      syncTags: async (opts: { names: string[] }) => { tagSyncs.push(opts); return { moves: [], applied: 0, missing: [] } },
      log: () => {},
    })
    expect(result.status).toBe('complete')
    expect(syncCalls).toBe(4)
    expect(tagSyncs).toHaveLength(1)
    const saved = JSON.parse(readFileSync(state, 'utf8'))
    expect(saved.waves['plus-line'].status).toBe('published')
    expect(saved.members['@sparkelf/dsh-foo-plugin@0.2.0'].status).toBe('published')
  })
  it('E409 on the plus distribution still completes and syncs latest tags', async () => {
    const root = track(fixtureRoot())
    const state = statePath(root)
    const { run } = e409Run('publish-plus.mjs')
    const members: Member[] = [{ name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.279' }]
    const tagSyncs: { names: string[] }[] = []
    let syncCalls = 0
    const result = await orchestrate({
      waves: ['plus'], state, root, run,
      readbackOpts: { attempt: servedAttempt(members), sleep: async () => {}, timeout: 1000, poll: 1 },
      syncOpts: { fetch: async () => { syncCalls += 1; return { ok: true, status: 200 } } },
      syncTags: async (opts: { names: string[] }) => { tagSyncs.push(opts); return { moves: [], applied: 0, missing: [] } },
      log: () => {},
    })
    expect(result.status).toBe('complete')
    expect(syncCalls).toBe(1)
    expect(tagSyncs).toHaveLength(1)
  })
  it('E409 staged variant is also an already-published skip', async () => {
    const root = track(fixtureRoot())
    const state = statePath(root)
    const { run } = e409Run('foo-plugin', 'staged')
    const members: Member[] = [
      { name: '@sparkelf/dsh-foo-plugin', version: '0.2.0' },
      { name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.279' },
    ]
    const result = await orchestrate({
      waves: ['plus-line', 'plus'], state, root, run, concurrency: 2,
      readbackOpts: { attempt: servedAttempt(members), sleep: async () => {}, timeout: 1000, poll: 1 },
      syncOpts: { fetch: async () => ({ ok: true, status: 200 }) },
      syncTags: async () => ({ moves: [], applied: 0, missing: [] }),
      log: () => {},
    })
    expect(result.status).toBe('complete')
  })
  it('a non-E409 conflict still fails the wave (negative control)', async () => {
    const root = track(fixtureRoot())
    const state = statePath(root)
    const run = (_command: string, args: string[]) => args.join(' ').includes('foo-plugin')
      ? { status: 1, stdout: '', stderr: 'npm error 409 Conflict - PUT https://registry.npmjs.org/x - some other conflict' }
      : { status: 0, stdout: '', stderr: '' }
    let syncCalled = false
    const result = await orchestrate({
      waves: ['plus-line', 'plus'], state, root, run, concurrency: 2,
      readbackOpts: { attempt: () => ({ status: 0, stdout: '[]' }), sleep: async () => {}, timeout: 1, poll: 1 },
      syncOpts: { fetch: async () => { syncCalled = true; return { ok: true, status: 200 } } },
      syncTags: async () => { throw new Error('syncTags must not run on a failed wave') },
      log: () => {},
    })
    expect(result.status).toBe('failed')
    expect(syncCalled).toBe(false)
    const saved = JSON.parse(readFileSync(state, 'utf8'))
    expect(saved.waves['plus-line'].status).toBe('failed')
    expect(saved.waves.plus.status).toBe('blocked')
  })
  it('readback failure: pending member stops before sync', async () => {
    const root = track(fixtureRoot())
    const state = statePath(root)
    const { run } = mockRun()
    let syncCalled = false
    const result = await orchestrate({
      waves: ['plus'], state, root, run,
      readbackOpts: { attempt: () => ({ status: 1, stdout: '' }), sleep: async () => {}, timeout: 1, poll: 1 },
      syncOpts: { fetch: async () => { syncCalled = true; return { ok: true, status: 200 } } }, log: () => {},
    })
    expect(result.status).toBe('readback-failed')
    expect(syncCalled).toBe(false)
  })
  it('dry run publishes nothing', async () => {
    const root = track(fixtureRoot())
    const state = statePath(root)
    const { run, calls } = mockRun()
    const result = await orchestrate({ source: '/mirror', waves: ['plus-line', 'plus'], state, root, run, dryRun: true, log: () => {} })
    expect(result.status).toBe('dry-run')
    expect(calls).toEqual([])
    expect(existsSync(state)).toBe(false)
  })
  it('default waves include plus-members alongside plus-line/kb-cockpit/plus', async () => {
    const root = track(fixtureRoot())
    const state = statePath(root)
    const result = await orchestrate({ root, state, dryRun: true, log: () => {} })
    const ids = result.plan.map((w: Wave) => w.id)
    expect(ids).toContain('plus-members')
    expect(ids).toContain('plus-line')
    expect(ids).toContain('kb-cockpit')
    expect(ids[ids.length - 1]).toBe('plus')
  })
})

describe('helpers', () => {
  it('pool bounds concurrency and collects every outcome', async () => {
    let active = 0
    let peak = 0
    const results: { ok: boolean }[] = await pool(Array.from({ length: 6 }, (_, i) => async () => {
      active += 1; peak = Math.max(peak, active)
      await new Promise(r => setTimeout(r, 5))
      active -= 1
      if (i === 3) throw new Error('item 3')
      return i
    }), 2)
    expect(peak).toBeLessThanOrEqual(2)
    expect(results.filter(r => r.ok)).toHaveLength(5)
    expect(results.filter(r => !r.ok)).toHaveLength(1)
  })
  it('readbackSweep reports pending and stale tags', async () => {
    const members: Member[] = [{ name: '@sparkelf/a', version: '1.0.0' }, { name: '@sparkelf/b', version: '2.0.0' }]
    const attempt = (_command: string, args: string[]) => {
      if (args.includes('versions')) return { status: 0, stdout: JSON.stringify(args[1] === '@sparkelf/a' ? ['1.0.0'] : []) }
      return { status: 0, stdout: args[1] === '@sparkelf/a' ? '0.9.0' : '' }
    }
    const result = await readbackSweep(members, 'https://registry.npmjs.org', { attempt, sleep: async () => {}, timeout: 1, poll: 1 })
    expect(result.pending).toEqual([{ name: '@sparkelf/b', version: '2.0.0' }])
    expect(result.staleTags).toEqual([{ name: '@sparkelf/a', version: '1.0.0', latest: '0.9.0' }])
  })
  it('syncMirror PUTs the sync endpoint once per name', async () => {
    const urls: string[] = []
    const results: { ok: boolean }[] = await syncMirror(['@sparkelf/a', '@sparkelf/b'], { fetch: async (url: string, init: { method: string }) => { urls.push(url); expect(init.method).toBe('PUT'); return { ok: true, status: 200 } } })
    expect(urls).toHaveLength(2)
    expect(urls[0]).toContain('/-/package/%40sparkelf%2Fa/syncs')
    expect(results.every(r => r.ok)).toBe(true)
  })
  it('KB_COCKPIT names the two plugins that form their own wave', () => {
    expect(KB_COCKPIT).toEqual(['knowledge-base', 'cockpit-3d-generator'])
  })
})
