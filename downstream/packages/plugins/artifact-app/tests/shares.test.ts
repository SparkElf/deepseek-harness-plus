/**
 * Share store: token signing, redemption limits, persistence and audit.
 *
 * The store is the plugin-side authority for *temporary* READ only; permanent
 * authorization stays with DataOps. These cases pin the derived-credential
 * contract: tamper-evidence, expiry, revocation, use ceilings and crash-safe state.
 */

import { createHmac } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ShareStore, shareStatus, type ShareRecord } from '../src/shares.ts'

let directory = ''
let store: ShareStore

const input = (overrides: Partial<Parameters<ShareStore['create']>[0]> = {}) => ({
  cockpitId: 'app-1',
  cockpitName: '销售驾驶舱',
  createdBy: 'owner-1',
  expiresAt: null,
  maxUses: null,
  label: '',
  ...overrides,
})

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'artifact-shares-'))
  store = new ShareStore(directory)
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

describe('ShareStore tokens', () => {
  it('signs a verifiable token bound to the cockpit and limits', async () => {
    const record = await store.create(input({ expiresAt: Date.now() + 60_000, maxUses: 5 }))
    const token = await store.sign(record)
    expect(token.startsWith('s1.')).toBe(true)
    const verified = await store.verify(token)
    expect(verified).toEqual({ ok: true, payload: { v: 1, sid: record.id, cid: 'app-1', exp: record.expiresAt, max: 5 } })
  })

  it('refuses a tampered payload', async () => {
    const record = await store.create(input())
    const token = await store.sign(record)
    const [prefix, body, signature] = token.split('.')
    const forged = JSON.parse(Buffer.from(body!, 'base64url').toString('utf8')) as Record<string, unknown>
    forged.cid = 'app-other'
    const forgedBody = Buffer.from(JSON.stringify(forged), 'utf8').toString('base64url')
    const result = await store.verify(prefix + '.' + forgedBody + '.' + signature)
    expect(result).toEqual({ ok: false, reason: 'signature' })
  })

  it('refuses a tampered signature and malformed tokens', async () => {
    const record = await store.create(input())
    const token = await store.sign(record)
    const parts = token.split('.')
    const flipped = Buffer.from(parts[2]!, 'base64url')
    flipped[0] ^= 0xff
    expect(await store.verify(parts[0] + '.' + parts[1] + '.' + flipped.toString('base64url'))).toEqual({ ok: false, reason: 'signature' })
    expect(await store.verify('garbage')).toEqual({ ok: false, reason: 'malformed' })
    expect(await store.verify('s2.aaaa.bbbb')).toEqual({ ok: false, reason: 'malformed' })
    expect(await store.verify('s1..bbbb')).toEqual({ ok: false, reason: 'malformed' })
  })

  it('refuses a payload whose cockpit does not match the record', async () => {
    const record = await store.create(input())
    await store.sign(record)
    const secret = Buffer.from((await readFile(join(directory, 'share-secret'), 'utf8')).trim(), 'hex')
    const payload = Buffer.from(JSON.stringify({ v: 1, sid: record.id, cid: 'app-other', exp: null, max: null }), 'utf8').toString('base64url')
    const signature = createHmac('sha256', secret).update(payload).digest('base64url')
    expect(await store.consume('s1.' + payload + '.' + signature)).toEqual({ ok: false, reason: 'mismatch' })
  })

  it('expires by the signed claim and by the live record', async () => {
    const record = await store.create(input({ expiresAt: Date.now() - 1000 }))
    const token = await store.sign(record)
    expect(await store.verify(token)).toEqual({ ok: false, reason: 'expired' })
    const live = await store.create(input())
    const liveToken = await store.sign(live)
    await store.update(live.id, { expiresAt: Date.now() - 1000 })
    expect(await store.consume(liveToken)).toEqual({ ok: false, reason: 'expired' })
  })
})

describe('ShareStore redemption', () => {
  it('counts opens up to the ceiling and keeps the final open renderable', async () => {
    const record = await store.create(input({ maxUses: 2 }))
    const token = await store.sign(record)
    expect((await store.consume(token)).ok).toBe(true)
    expect((await store.consume(token)).ok).toBe(true)
    expect(await store.consume(token)).toEqual({ ok: false, reason: 'exhausted' })
    // peek serves the iframe/data of the final allowed open without counting.
    expect((await store.peek(token)).ok).toBe(true)
    expect((await store.get(record.id))!.usedCount).toBe(2)
  })

  it('peek does not count a use', async () => {
    const record = await store.create(input({ maxUses: 1 }))
    const token = await store.sign(record)
    expect((await store.peek(token)).ok).toBe(true)
    expect((await store.get(record.id))!.usedCount).toBe(0)
    expect((await store.consume(token)).ok).toBe(true)
    expect((await store.peek(token)).ok).toBe(true)
  })

  it('revocation kills consume and peek but keeps the record', async () => {
    const record = await store.create(input())
    const token = await store.sign(record)
    await store.revoke(record.id)
    expect(await store.consume(token)).toEqual({ ok: false, reason: 'revoked' })
    expect(await store.peek(token)).toEqual({ ok: false, reason: 'revoked' })
    const kept = await store.get(record.id)
    expect(kept?.revokedAt).toBeTypeOf('number')
    expect(shareStatus(kept!)).toBe('revoked')
  })

  it('unknown share ids are refused', async () => {
    const record = await store.create(input())
    await store.sign(record)
    const secret = Buffer.from((await readFile(join(directory, 'share-secret'), 'utf8')).trim(), 'hex')
    const payload = Buffer.from(JSON.stringify({ v: 1, sid: 'missing', cid: 'app-1', exp: null, max: null }), 'utf8').toString('base64url')
    const signature = createHmac('sha256', secret).update(payload).digest('base64url')
    expect(await store.consume('s1.' + payload + '.' + signature)).toEqual({ ok: false, reason: 'unknown' })
  })

  it('serializes concurrent opens without losing counts', async () => {
    const record = await store.create(input({ maxUses: 10 }))
    const token = await store.sign(record)
    const results = await Promise.all(Array.from({ length: 6 }, () => store.consume(token)))
    expect(results.filter((result) => result.ok)).toHaveLength(6)
    expect((await store.get(record.id))!.usedCount).toBe(6)
  })
})

describe('ShareStore persistence and audit', () => {
  it('reloads records and the secret in a fresh instance', async () => {
    const record = await store.create(input({ maxUses: 3 }))
    const token = await store.sign(record)
    await store.consume(token)
    const reopened = new ShareStore(directory)
    expect((await reopened.get(record.id))!.usedCount).toBe(1)
    expect((await reopened.verify(token)).ok).toBe(true)
    expect((await reopened.consume(token)).ok).toBe(true)
  })

  it('updates only the named fields and re-signs current claims', async () => {
    const record = await store.create(input({ label: '旧备注' }))
    const expiresAt = Date.now() + 3_600_000
    const updated = await store.update(record.id, { expiresAt, maxUses: 9 })
    expect(updated).toMatchObject({ expiresAt, maxUses: 9, label: '旧备注', usedCount: 0 })
    const token = await store.sign(updated!)
    const verified = await store.verify(token)
    expect(verified.ok && verified.payload.exp).toBe(expiresAt)
    expect(verified.ok && verified.payload.max).toBe(9)
  })

  it('appends audit lines and tails them per cockpit', async () => {
    const record = await store.create(input())
    await store.audit({ event: 'create', shareId: record.id, cockpitId: 'app-1', actor: 'owner-1', detail: '生成外链' })
    await store.audit({ event: 'open', shareId: record.id, cockpitId: 'app-1', actor: 'viewer-1', detail: 'via=share' })
    await store.audit({ event: 'open', shareId: null, cockpitId: 'app-2', actor: null, detail: 'via=grant' })
    const tail = await store.auditTail('app-1', 10)
    expect(tail.map((event) => event.event)).toEqual(['create', 'open'])
    expect(tail[1]!.actor).toBe('viewer-1')
    expect(await store.auditTail('app-none')).toEqual([])
  })

  it('derives display status from the live record', () => {
    const base: ShareRecord = {
      id: 's', cockpitId: 'app-1', cockpitName: 'n', createdBy: 'o', createdAt: 0,
      expiresAt: null, maxUses: null, usedCount: 0, revokedAt: null, label: '',
    }
    const now = Date.now()
    expect(shareStatus(base, now)).toBe('active')
    expect(shareStatus({ ...base, expiresAt: now - 1 }, now)).toBe('expired')
    expect(shareStatus({ ...base, maxUses: 1, usedCount: 1 }, now)).toBe('exhausted')
    expect(shareStatus({ ...base, revokedAt: now }, now)).toBe('revoked')
  })
})
