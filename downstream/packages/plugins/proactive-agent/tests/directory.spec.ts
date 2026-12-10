/**
 * Directory lifecycle: layout, frontmatter contract, filesystem-as-state
 * (pending/handled/expired), dedupe existence, manifest, summary + cursor.
 */
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_ARCHIVE_DAYS, PROPOSAL_TYPES, ProactiveDirectory, dateOf,
  parseFrontmatter, renderFrontmatter, slugify,
} from '../src/directory.ts'

// Local-date naming is timezone-sensitive: pin the host TZ so the UTC-boundary
// assertions hold on any CI host, then restore the caller's value.
const originalTz = process.env.TZ
beforeAll(() => { process.env.TZ = 'Asia/Shanghai' })
afterAll(() => {
  if (originalTz === undefined) delete process.env.TZ
  else process.env.TZ = originalTz
})

let root: string
let directory: ProactiveDirectory

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'proactive-dir-'))
  directory = new ProactiveDirectory(join(root, 'proactive-agent'))
  await directory.ensureLayout()
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('layout', () => {
  it('creates the five proposal types + archive + reports/summary/inbox', async () => {
    const proposals = await readdir(directory.path('proposals'))
    expect(proposals.sort()).toEqual([...PROPOSAL_TYPES, 'archive'].sort())
    for (const dir of ['reports', 'summary', 'inbox']) {
      expect(await readdir(directory.path(dir))).toEqual([])
    }
  })

  it('ensureLayout is idempotent', async () => {
    await directory.ensureLayout()
    expect((await readdir(directory.path('proposals'))).length).toBe(6)
  })
})

describe('frontmatter', () => {
  it('round-trips the six fields with quoting', () => {
    const fields = { id: 'x', task: 'B1', type: 'design', thread_ref: 't"1\\', feedback: '', created_at: '2026-12-09T00:00:00.000Z' }
    const parsed = parseFrontmatter(`${renderFrontmatter(fields)}\nbody`)
    expect(parsed.fields).toEqual(fields)
    expect(parsed.body).toBe('\nbody')
  })

  it('absent block yields empty fields and the whole body', () => {
    expect(parseFrontmatter('plain')).toEqual({ fields: {}, body: 'plain' })
  })
})

describe('proposals', () => {
  const now = new Date('2026-12-09T12:00:00Z')

  it('writes <date>-<task>-<slug>.md with the six-field frontmatter and empty feedback', async () => {
    const proposal = await directory.writeProposal({ task: 'B1', type: 'design', threadRef: 'thread-1', slug: 'My Draft!', body: '# 草案\nsource_refs: a, b', now })
    expect(proposal.frontmatter).toEqual({
      id: '2026-12-09-B1-my-draft',
      task: 'B1',
      type: 'design',
      thread_ref: 'thread-1',
      feedback: '',
      created_at: now.toISOString(),
    })
    expect(proposal.relPath).toBe('proposals/design/2026-12-09-B1-my-draft.md')
    const source = await readFile(directory.path(proposal.relPath), 'utf8')
    expect(source).toContain('feedback: ""')
    expect(source).toContain('source_refs: a, b')
  })

  it('rejects unknown types and unsafe segments', async () => {
    await expect(directory.writeProposal({ task: 'B1', type: 'nope' as never, threadRef: '', slug: 'x', body: '' })).rejects.toThrow('unknown proposal type')
    await expect(directory.writeProposal({ task: '../escape', type: 'design', threadRef: '', slug: 'x', body: '' })).rejects.toThrow('invalid task')
  })

  it('dedupe existence: active = feedback empty in a type directory', async () => {
    expect(await directory.hasActiveProposal({ task: 'B1' })).toBe(false)
    const proposal = await directory.writeProposal({ task: 'B1', type: 'design', threadRef: 'thread-1', slug: 'draft', body: '', now })
    expect(await directory.hasActiveProposal({ task: 'B1' })).toBe(true)
    expect(await directory.hasActiveProposal({ task: 'B1', threadRef: 'thread-1' })).toBe(true)
    expect(await directory.hasActiveProposal({ task: 'B1', threadRef: 'other' })).toBe(false)
    expect(await directory.hasActiveProposal({ task: 'A1' })).toBe(false)
    await directory.applyFeedback(proposal.frontmatter.id, 'adopted')
    expect(await directory.hasActiveProposal({ task: 'B1' })).toBe(false)
  })

  it('feedback moves the file to archive/ and keeps the value', async () => {
    const proposal = await directory.writeProposal({ task: 'A1', type: 'skill', threadRef: 't', slug: 'rule', body: 'body', now })
    const archived = await directory.applyFeedback(proposal.frontmatter.id, 'ignored')
    expect(archived?.relPath).toBe(`proposals/archive/${proposal.frontmatter.id}.md`)
    expect(archived?.frontmatter.feedback).toBe('ignored')
    const archiveFiles = await readdir(directory.path('proposals', 'archive'))
    expect(archiveFiles).toEqual([`${proposal.frontmatter.id}.md`])
    expect(await readdir(directory.path('proposals', 'skill'))).toEqual([])
    expect(await directory.applyFeedback('missing-id', 'adopted')).toBeUndefined()
    await expect(directory.applyFeedback(proposal.frontmatter.id, '')).rejects.toThrow('non-empty')
  })

  it('expires pending proposals older than 90 days, keeps fresh and handled ones', async () => {
    const old = new Date('2026-08-01T00:00:00Z')
    const fresh = new Date('2026-12-01T00:00:00Z')
    const expired = await directory.writeProposal({ task: 'B1', type: 'misc', threadRef: 't', slug: 'old', body: '', now: old })
    await directory.writeProposal({ task: 'B1', type: 'misc', threadRef: 't', slug: 'fresh', body: '', now: fresh })
    const handled = await directory.writeProposal({ task: 'B1', type: 'misc', threadRef: 't', slug: 'handled', body: '', now: old })
    await directory.applyFeedback(handled.frontmatter.id, 'adopted')
    const now = new Date('2026-12-09T00:00:00Z')
    const moved = await directory.archiveExpired(now, DEFAULT_ARCHIVE_DAYS)
    expect(moved).toEqual([expired.frontmatter.id])
    expect(await readdir(directory.path('proposals', 'archive'))).toEqual(
      expect.arrayContaining([`${expired.frontmatter.id}.md`, `${handled.frontmatter.id}.md`]),
    )
    expect((await directory.activeProposals()).map(p => p.frontmatter.id)).toEqual(['2026-12-01-B1-fresh'])
  })

  it('regenerates the manifest with only pending proposals', async () => {
    const a = await directory.writeProposal({ task: 'B1', type: 'design', threadRef: 't1', slug: 'a', body: '', now })
    await directory.writeProposal({ task: 'A2', type: 'fix', threadRef: 't2', slug: 'b', body: '', now })
    await directory.applyFeedback(a.frontmatter.id, 'adopted')
    const index = await readFile(directory.path('proposals', 'index.md'), 'utf8')
    expect(index).toContain('2026-12-09-A2-b')
    expect(index).not.toContain('2026-12-09-B1-a')
    expect(index).toContain('[2026-12-09-A2-b](fix/2026-12-09-A2-b.md)')
  })
})

describe('summary and cursor', () => {
  const now = new Date('2026-12-09T03:00:00Z')

  it('writes one summary per run with received/did/artifacts-by-thread/tokens/delivery', async () => {
    const relPath = await directory.writeSummary({
      task: 'B1',
      received: 'schedule 唤醒',
      did: '起草 A/B 方案',
      artifacts: [{ thread: 'thread-1', links: [{ label: '草案', relPath: 'proposals/design/2026-12-09-B1-x.md' }] }],
      tokens: 1234,
      delivery: 'delivered',
      now,
    })
    expect(relPath).toMatch(/^summary\/2026-12-09-B1-\d{6}\.md$/)
    const source = await readFile(directory.path(relPath), 'utf8')
    expect(source).toContain('## 收到\nschedule 唤醒')
    expect(source).toContain('## 做了\n起草 A/B 方案')
    expect(source).toContain('### thread: thread-1')
    expect(source).toContain('[草案](../proposals/design/2026-12-09-B1-x.md)')
    expect(source).toContain('## tokens\n1234')
    expect(source).toContain('## 交付状态\ndelivered')
    const index = await readFile(directory.path('summary', 'index.md'), 'utf8')
    expect(index).toContain('| B1 | ok | delivered |')
  })

  it('cursor round-trips through summary/index.md frontmatter', async () => {
    expect(await directory.readCursor()).toBeUndefined()
    await directory.writeCursor('2026-12-09T02:30:00.000Z')
    expect(await directory.readCursor()).toBe('2026-12-09T02:30:00.000Z')
    await directory.writeSummary({ task: 'heartbeat', received: 'r', did: 'd', delivery: 'n/a', now })
    expect(await directory.readCursor()).toBe('2026-12-09T02:30:00.000Z')
    await directory.writeCursor('2026-12-09T03:00:00.000Z')
    expect(await directory.readCursor()).toBe('2026-12-09T03:00:00.000Z')
  })

  it('lists summaries sorted by created_at for retry ledgers', async () => {
    await directory.writeSummary({ task: 'worker-web-research', received: 'r', did: 'd', delivery: 'n/a', outcome: 'failed', now: new Date('2026-12-09T01:00:00Z') })
    await directory.writeSummary({ task: 'worker-web-research', received: 'r', did: 'd', delivery: 'n/a', outcome: 'failed', now: new Date('2026-12-09T02:00:00Z') })
    await directory.writeSummary({ task: 'worker-web-research', received: 'r', did: 'd', delivery: 'n/a', outcome: 'ok', now: new Date('2026-12-09T03:00:00Z') })
    const records = await directory.listSummaries()
    expect(records.map(record => record.meta.outcome)).toEqual(['failed', 'failed', 'ok'])
  })

  it('names a local 00:0x summary for the local day while UTC is still the previous day', async () => {
    const relPath = await directory.writeSummary({ task: 'heartbeat', received: 'r', did: 'd', delivery: 'n/a', now: new Date('2026-12-09T16:05:00Z') })
    expect(relPath).toMatch(/^summary\/2026-12-10-heartbeat-\d{6}\.md$/u)
    const source = await readFile(directory.path(relPath), 'utf8')
    expect(source).toContain('# summary 2026-12-10 heartbeat')
  })
})

describe('reports and inbox', () => {
  it('reports carry no decision semantics', async () => {
    const relPath = await directory.writeReport({ task: '13', slug: 'survey', title: '调研', body: '内容', now: new Date('2026-12-09T00:00:00Z') })
    expect(relPath).toBe('reports/2026-12-09-13-survey.md')
    const source = await readFile(directory.path(relPath), 'utf8')
    expect(source).not.toContain('feedback')
  })

  it('inbox snapshots are marked untrusted', async () => {
    const relPath = await directory.writeInbox({ source: 'webhook', slug: 'deploy', content: '外部内容', now: new Date('2026-12-09T00:00:00Z') })
    expect(relPath).toBe('inbox/2026-12-09-webhook-deploy.md')
    expect(await readFile(directory.path(relPath), 'utf8')).toContain('不可信外部输入快照')
  })
})

describe('helpers', () => {
  it('slugify normalizes to kebab-case with a fallback', () => {
    expect(slugify('Hello World!')).toBe('hello-world')
    expect(slugify('中文')).toBe('item')
  })

  it('dateOf uses the host-local calendar date, not the UTC date', () => {
    // 16:05Z = 00:05 the next day in Asia/Shanghai; 15:59Z = 23:59 the same day.
    expect(dateOf(new Date('2026-12-09T16:05:00Z'))).toBe('2026-12-10')
    expect(dateOf(new Date('2026-12-09T15:59:00Z'))).toBe('2026-12-09')
  })
})
