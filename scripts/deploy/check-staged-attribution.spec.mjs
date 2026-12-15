import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { classifyPaths, parseLedger } from './check-staged-attribution.mjs'

// 治理 F① 机械核对：staged 路径命中他批在途面必须拒绝（他批在途 carrier pin 误提交型违例防再发）。
// 每个 CLI 夹具自有临时 repo/台账并在 afterEach 清理，可与其它 forked worker 并行（scripts/AGENTS.md）。
const script = resolve(import.meta.dirname, 'check-staged-attribution.mjs')
const fixtures = []
afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function fixture(prefix) {
  const root = mkdtempSync(join(tmpdir(), prefix))
  fixtures.push(root)
  return root
}

const LEDGER = [
  '# 在途批路径台账（批名<TAB>前缀）',
  '',
  'personal-next-batch\tpackages/bundle/plus/',
  'personal-next-batch\tscripts/deploy/build-personal-release.sh',
  'cockpit-parallel-session\tdownstream/packages/plugins/cockpit-3d-generator/',
].join('\n')

describe('parseLedger', () => {
  it('skips comments and blank lines, dedupes identical rows', () => {
    const rows = parseLedger(`${LEDGER}\npersonal-next-batch\tpackages/bundle/plus/\n`)
    expect(rows).toEqual([
      { batch: 'personal-next-batch', prefix: 'packages/bundle/plus' },
      { batch: 'personal-next-batch', prefix: 'scripts/deploy/build-personal-release.sh' },
      { batch: 'cockpit-parallel-session', prefix: 'downstream/packages/plugins/cockpit-3d-generator' },
    ])
  })

  it('normalizes trailing slashes and backslashes to repo-relative / prefixes', () => {
    expect(parseLedger('b\tpackages\\plus\\backup\\\n')).toEqual([{ batch: 'b', prefix: 'packages/plus/backup' }])
  })

  it.each([
    ['one-column row', 'only-batch'],
    ['three-column row', 'b\tp\textra'],
    ['empty prefix', 'b\t'],
    ['empty batch', '\tpackages/'],
    ['absolute prefix', 'b\t/packages/plus'],
    ['parent escape', 'b\tpackages/../secret'],
  ])('rejects malformed ledger (%s) instead of silently passing', (_name, line) => {
    expect(() => parseLedger(line)).toThrow()
  })
})

describe('classifyPaths', () => {
  const rows = parseLedger(LEDGER)

  it('flags a foreign in-flight path and keeps own-batch and unowned paths separate', () => {
    const result = classifyPaths([
      'packages/bundle/plus/package.json',
      'downstream/packages/plugins/cockpit-3d-generator/package.json',
      'docs/architecture.md',
    ], rows, 'personal-next-batch')
    expect(result.foreign).toEqual([
      { path: 'downstream/packages/plugins/cockpit-3d-generator/package.json', batch: 'cockpit-parallel-session', prefix: 'downstream/packages/plugins/cockpit-3d-generator' },
    ])
    expect(result.own.map(hit => hit.path)).toEqual(['packages/bundle/plus/package.json'])
    expect(result.unowned).toEqual(['docs/architecture.md'])
  })

  it('matches an exact-file row only for that file, not a sibling', () => {
    const result = classifyPaths(['scripts/deploy/build-personal-release.sh', 'scripts/deploy/build-personal-release.sh.bak'], rows, 'cockpit-parallel-session')
    expect(result.foreign.map(hit => hit.path)).toEqual(['scripts/deploy/build-personal-release.sh'])
    expect(result.unowned).toEqual(['scripts/deploy/build-personal-release.sh.bak'])
  })

  it('does not match a directory prefix against a longer sibling directory name', () => {
    const result = classifyPaths(['packages/bundle/plus-extra/x.ts'], rows, 'personal-next-batch')
    expect(result.foreign).toEqual([])
    expect(result.unowned).toEqual(['packages/bundle/plus-extra/x.ts'])
  })

  it('treats every ledger hit as foreign when no integrating batch is named', () => {
    const result = classifyPaths(['packages/bundle/plus/package.json'], rows, null)
    expect(result.foreign).toHaveLength(1)
    expect(result.own).toEqual([])
  })

  it('reports a path that hits both own and foreign batches as foreign', () => {
    const overlapping = parseLedger('a\tpackages/\nb\tpackages/bundle/plus/')
    const result = classifyPaths(['packages/bundle/plus/package.json'], overlapping, 'a')
    expect(result.foreign.map(hit => hit.batch)).toEqual(['b'])
  })
})

describe('check-staged-attribution CLI', () => {
  function run(args, env) {
    return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, ...env } })
  }

  function gitRepo() {
    const repo = fixture('staged-attr-repo-')
    const env = { GIT_AUTHOR_NAME: 'spec', GIT_AUTHOR_EMAIL: 'spec@local', GIT_COMMITTER_NAME: 'spec', GIT_COMMITTER_EMAIL: 'spec@local' }
    spawnSync('git', ['init', '-q', repo], { env })
    spawnSync('git', ['-C', repo, 'commit', '-q', '--allow-empty', '-m', 'base'], { env })
    return repo
  }

  function ledgerFile(text) {
    const root = fixture('staged-attr-ledger-')
    const file = join(root, 'inflight-paths.tsv')
    writeFileSync(file, text)
    return file
  }

  it('rejects a staged foreign in-flight path with exit 1 and names the owning batch', () => {
    const repo = gitRepo()
    mkdirSync(join(repo, 'downstream/packages/plugins/cockpit-3d-generator'), { recursive: true })
    writeFileSync(join(repo, 'downstream/packages/plugins/cockpit-3d-generator/package.json'), '{}\n')
    spawnSync('git', ['-C', repo, 'add', 'downstream/packages/plugins/cockpit-3d-generator/package.json'])
    const result = run(['--batch', 'personal-next-batch', '--repo', repo, '--ledger', ledgerFile(LEDGER)])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('cockpit-parallel-session')
    expect(result.stderr).toContain('不碰不提交')
  })

  it('passes a staged own-batch path with exit 0', () => {
    const repo = gitRepo()
    mkdirSync(join(repo, 'packages/bundle/plus'), { recursive: true })
    writeFileSync(join(repo, 'packages/bundle/plus/package.json'), '{}\n')
    spawnSync('git', ['-C', repo, 'add', 'packages/bundle/plus/package.json'])
    const result = run(['--batch', 'personal-next-batch', '--repo', repo, '--ledger', ledgerFile(LEDGER)])
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('PASS')
  })

  it('refuses to run a vacuous check when the ledger has no ownership rows (exit 2)', () => {
    const repo = gitRepo()
    const result = run(['--batch', 'b', '--repo', repo, '--ledger', ledgerFile('# only comments\n')])
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('台账无归属行')
  })

  it('fails loud when the ledger is missing (exit 2)', () => {
    const repo = gitRepo()
    const result = run(['--batch', 'b', '--repo', repo, '--ledger', join(repo, 'absent.tsv')])
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('台账不可读')
  })

  it('checks a PR changed-files list via --files-from and rejects a foreign path', () => {
    const root = fixture('staged-attr-files-')
    const list = join(root, 'changed-files.txt')
    writeFileSync(list, 'docs/architecture.md\ndownstream/packages/plugins/cockpit-3d-generator/package.json\n')
    const result = run(['--batch', 'personal-next-batch', '--files-from', list, '--ledger', ledgerFile(LEDGER), '--json'])
    expect(result.status).toBe(1)
    const report = JSON.parse(result.stdout)
    expect(report.ok).toBe(false)
    expect(report.foreign[0].batch).toBe('cockpit-parallel-session')
    expect(report.unowned).toEqual(['docs/architecture.md'])
  })
})
