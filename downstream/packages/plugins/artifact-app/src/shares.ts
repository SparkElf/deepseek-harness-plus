/**
 * Share links for published cockpits: records, signed tokens, usage accounting, audit.
 *
 * A share is a derived credential for one trust domain DataOps grants do not cover:
 * a signed-in Wanxiang account that holds the link but no permanent grant. DataOps
 * stays the authority for permanent READ/MANAGE — this store only answers "did the
 * owner issue a still-valid link for this cockpit". The token is self-contained and
 * HMAC-signed (cockpit id + expiry + use ceiling), while revocation and the use
 * counter live in the record, so a leaked token dies when the owner revokes it.
 *
 * Records and the signing secret are workspace-local state: a link resolves in the
 * workspace that issued it. See README「外链分享」for the routing boundary.
 *
 * @module shares
 */

import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { appendFile, mkdir, open, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** One issued share link. Times are epoch milliseconds; null means "no limit". */
export interface ShareRecord {
  id: string
  cockpitId: string
  cockpitName: string
  /** DataOps userId of the principal that created the share. */
  createdBy: string
  createdAt: number
  expiresAt: number | null
  maxUses: number | null
  usedCount: number
  revokedAt: number | null
  label: string
}

/** Signed claim carried by the token; the record remains authoritative for revocation/uses. */
export interface ShareTokenPayload {
  v: 1
  sid: string
  cid: string
  exp: number | null
  max: number | null
}

/** Why a token was refused. */
export type ShareDenyReason = 'malformed' | 'signature' | 'mismatch' | 'unknown' | 'revoked' | 'expired' | 'exhausted'

/** One audit line. `actor` is a DataOps userId when known. */
export interface ShareAuditEvent {
  at: number
  event: 'create' | 'update' | 'revoke' | 'open' | 'deny' | 'ask'
  shareId: string | null
  cockpitId: string | null
  actor: string | null
  detail: string
}

/** Token verification result. */
export type ShareVerifyResult =
  | { ok: true; payload: ShareTokenPayload }
  | { ok: false; reason: ShareDenyReason }

/** Token redemption result: verification plus the live record state. */
export type ShareRedeemResult =
  | { ok: true; payload: ShareTokenPayload; record: ShareRecord }
  | { ok: false; reason: ShareDenyReason }

/** Input for one new share; limits are resolved by the caller (route/tool). */
export interface ShareCreateInput {
  cockpitId: string
  cockpitName: string
  createdBy: string
  expiresAt: number | null
  maxUses: number | null
  label: string
}

/** Fields an owner may edit after issuance. */
export interface ShareUpdateInput {
  expiresAt?: number | null
  maxUses?: number | null
  label?: string
}

const TOKEN_PREFIX = 's1'
const SECRET_FILE = 'share-secret'
const RECORDS_FILE = 'shares.json'
const AUDIT_FILE = 'shares-audit.jsonl'

const base64url = (buffer: Buffer): string => buffer.toString('base64url')

const isFiniteNumberOrNull = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isFinite(value))

/** Narrow one parsed JSON object to a token payload; anything else is malformed. */
const readPayload = (value: unknown): ShareTokenPayload | null => {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  if (record.v !== 1) return null
  if (typeof record.sid !== 'string' || record.sid === '') return null
  if (typeof record.cid !== 'string' || record.cid === '') return null
  if (!isFiniteNumberOrNull(record.exp) || !isFiniteNumberOrNull(record.max)) return null
  return { v: 1, sid: record.sid, cid: record.cid, exp: record.exp, max: record.max }
}

/** Narrow one persisted JSON row to a share record. */
const readRecord = (value: unknown): ShareRecord | null => {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.cockpitId !== 'string') return null
  if (typeof record.cockpitName !== 'string' || typeof record.createdBy !== 'string') return null
  if (typeof record.createdAt !== 'number' || typeof record.usedCount !== 'number') return null
  if (!isFiniteNumberOrNull(record.expiresAt) || !isFiniteNumberOrNull(record.maxUses) || !isFiniteNumberOrNull(record.revokedAt)) return null
  return {
    id: record.id,
    cockpitId: record.cockpitId,
    cockpitName: record.cockpitName,
    createdBy: record.createdBy,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    maxUses: record.maxUses,
    usedCount: record.usedCount,
    revokedAt: record.revokedAt,
    label: typeof record.label === 'string' ? record.label : '',
  }
}

/**
 * Workspace-local share store.
 *
 * All mutations run through one serialized queue so concurrent opens cannot lose
 * a use-count increment, and every persist is an atomic tmp+rename. Reads load the
 * file once per instance; the secret is created on first use with owner-only mode.
 */
export class ShareStore {
  private records: Map<string, ShareRecord> | undefined
  private secret: Promise<Buffer> | undefined
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly dir: string) {}

  /** State directory convention shared with dataops-managed. */
  static defaultDir(): string {
    return join(process.env.DSH_HOME?.trim() || '/workspace/.dataops/dsh', 'artifact-app')
  }

  /** Sign one record into a share token. Re-sign after edits so claims stay current. */
  async sign(record: ShareRecord): Promise<string> {
    const payload: ShareTokenPayload = {
      v: 1,
      sid: record.id,
      cid: record.cockpitId,
      exp: record.expiresAt,
      max: record.maxUses,
    }
    const body = base64url(Buffer.from(JSON.stringify(payload), 'utf8'))
    const key = await this.ensureSecret()
    return TOKEN_PREFIX + '.' + body + '.' + base64url(createHmac('sha256', key).update(body).digest())
  }

  /** Verify signature and self-contained expiry; does not touch the record. */
  async verify(token: string): Promise<ShareVerifyResult> {
    const parts = token.split('.')
    if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX || parts[1] === '' || parts[2] === '') {
      return { ok: false, reason: 'malformed' }
    }
    const key = await this.ensureSecret()
    const expected = createHmac('sha256', key).update(parts[1]!).digest()
    let presented: Buffer
    try { presented = Buffer.from(parts[2]!, 'base64url') } catch { return { ok: false, reason: 'malformed' } }
    if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) {
      return { ok: false, reason: 'signature' }
    }
    let payload: ShareTokenPayload | null
    try { payload = readPayload(JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as unknown) } catch { payload = null }
    if (payload === null) return { ok: false, reason: 'malformed' }
    if (payload.exp !== null && Date.now() >= payload.exp) return { ok: false, reason: 'expired' }
    return { ok: true, payload }
  }

  /**
   * Redeem one open: verify, check live record state, count the use.
   * The entry route calls this once per top-level open.
   */
  async consume(token: string): Promise<ShareRedeemResult> {
    const verified = await this.verify(token)
    if (!verified.ok) return verified
    return this.enqueue(async () => {
      const record = (await this.load()).get(verified.payload.sid)
      const denied = this.recordDeny(record, verified.payload, true)
      if (denied !== null) return { ok: false as const, reason: denied }
      const live = record!
      live.usedCount += 1
      await this.persist()
      return { ok: true as const, payload: verified.payload, record: { ...live } }
    })
  }

  /**
   * Check a token for sub-resource requests (render/gateway) without counting a use.
   * Exhaustion only denies once the counter passed the ceiling, so the final allowed
   * open can still load its iframe and data queries.
   */
  async peek(token: string): Promise<ShareRedeemResult> {
    const verified = await this.verify(token)
    if (!verified.ok) return verified
    const record = (await this.load()).get(verified.payload.sid)
    const denied = this.recordDeny(record, verified.payload, false)
    if (denied !== null) return { ok: false, reason: denied }
    return { ok: true, payload: verified.payload, record: { ...record! } }
  }

  /** Issue one share. Authorization happens in the caller (DataOps canManage). */
  async create(input: ShareCreateInput): Promise<ShareRecord> {
    return this.enqueue(async () => {
      const records = await this.load()
      const record: ShareRecord = {
        id: randomUUID(),
        cockpitId: input.cockpitId,
        cockpitName: input.cockpitName,
        createdBy: input.createdBy,
        createdAt: Date.now(),
        expiresAt: input.expiresAt,
        maxUses: input.maxUses,
        usedCount: 0,
        revokedAt: null,
        label: input.label,
      }
      records.set(record.id, record)
      await this.persist()
      return { ...record }
    })
  }

  /** List one cockpit's shares, newest first. */
  async list(cockpitId: string): Promise<ShareRecord[]> {
    const records = await this.load()
    return [...records.values()]
      .filter((record) => record.cockpitId === cockpitId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((record) => ({ ...record }))
  }

  /** Read one share by id. */
  async get(id: string): Promise<ShareRecord | undefined> {
    const record = (await this.load()).get(id)
    return record === undefined ? undefined : { ...record }
  }

  /** Edit expiry/use ceiling/label. Only the named fields change. */
  async update(id: string, patch: ShareUpdateInput): Promise<ShareRecord | undefined> {
    return this.enqueue(async () => {
      const record = (await this.load()).get(id)
      if (record === undefined) return undefined
      if (patch.expiresAt !== undefined) record.expiresAt = patch.expiresAt
      if (patch.maxUses !== undefined) record.maxUses = patch.maxUses
      if (patch.label !== undefined) record.label = patch.label
      await this.persist()
      return { ...record }
    })
  }

  /** Revoke one share; the record and its audit trail stay. */
  async revoke(id: string): Promise<ShareRecord | undefined> {
    return this.enqueue(async () => {
      const record = (await this.load()).get(id)
      if (record === undefined) return undefined
      if (record.revokedAt === null) {
        record.revokedAt = Date.now()
        await this.persist()
      }
      return { ...record }
    })
  }

  /** Append one audit line. Audit failures must not fail the operation being audited. */
  async audit(event: Omit<ShareAuditEvent, 'at'>): Promise<void> {
    const line: ShareAuditEvent = { at: Date.now(), ...event }
    try {
      await mkdir(this.dir, { recursive: true })
      await appendFile(join(this.dir, AUDIT_FILE), JSON.stringify(line) + '\n', 'utf8')
    } catch { /* audit is best-effort; the share decision already happened */ }
  }

  /** Read the most recent audit lines for one cockpit, oldest first. */
  async auditTail(cockpitId: string, limit = 50): Promise<ShareAuditEvent[]> {
    // Bounded tail read: the audit file is append-only and can grow for the life of
    // the workspace; a management read must not load all of it.
    let text: string
    try {
      const handle = await open(join(this.dir, AUDIT_FILE), 'r')
      try {
        const { size } = await handle.stat()
        const start = Math.max(0, size - 256 * 1024)
        const buffer = Buffer.alloc(size - start)
        await handle.read(buffer, 0, buffer.length, start)
        text = buffer.toString('utf8')
        if (start > 0) {
          const firstBreak = text.indexOf('\n')
          text = firstBreak === -1 ? '' : text.slice(firstBreak + 1)
        }
      } finally {
        await handle.close()
      }
    } catch { return [] }
    const events: ShareAuditEvent[] = []
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue
      try {
        const parsed = JSON.parse(line) as ShareAuditEvent
        if (parsed.cockpitId === cockpitId && typeof parsed.at === 'number') events.push(parsed)
      } catch { /* skip corrupt lines */ }
    }
    return events.slice(-Math.max(1, limit))
  }

  /** Live-state denial shared by consume/peek; `countUse` applies the use ceiling. */
  private recordDeny(record: ShareRecord | undefined, payload: ShareTokenPayload, countUse: boolean): ShareDenyReason | null {
    if (record === undefined) return 'unknown'
    if (record.cockpitId !== payload.cid) return 'mismatch'
    if (record.revokedAt !== null) return 'revoked'
    if (record.expiresAt !== null && Date.now() >= record.expiresAt) return 'expired'
    if (countUse && record.maxUses !== null && record.usedCount >= record.maxUses) return 'exhausted'
    if (!countUse && record.maxUses !== null && record.usedCount > record.maxUses) return 'exhausted'
    return null
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => undefined)
    return run
  }

  private async load(): Promise<Map<string, ShareRecord>> {
    if (this.records !== undefined) return this.records
    const records = new Map<string, ShareRecord>()
    try {
      const text = await readFile(join(this.dir, RECORDS_FILE), 'utf8')
      const parsed = JSON.parse(text) as { shares?: unknown }
      if (Array.isArray(parsed.shares)) {
        for (const row of parsed.shares) {
          const record = readRecord(row)
          if (record !== null) records.set(record.id, record)
        }
      }
    } catch { /* missing or corrupt file: start empty, never crash the host */ }
    this.records = records
    return records
  }

  private async persist(): Promise<void> {
    const records = this.records ?? new Map<string, ShareRecord>()
    await mkdir(this.dir, { recursive: true })
    const target = join(this.dir, RECORDS_FILE)
    const temporary = target + '.' + randomUUID().slice(0, 8) + '.tmp'
    await writeFile(temporary, JSON.stringify({ version: 1, shares: [...records.values()] }, null, 2), 'utf8')
    await rename(temporary, target)
  }

  private ensureSecret(): Promise<Buffer> {
    this.secret ??= (async () => {
      const path = join(this.dir, SECRET_FILE)
      try {
        const hex = (await readFile(path, 'utf8')).trim()
        if (/^[0-9a-f]{64}$/u.test(hex)) return Buffer.from(hex, 'hex')
      } catch { /* create below */ }
      const key = randomBytes(32)
      await mkdir(this.dir, { recursive: true })
      await writeFile(path, key.toString('hex') + '\n', { encoding: 'utf8', mode: 0o600 })
      return key
    })()
    return this.secret
  }
}

/** Derive the display status of one record at a point in time. */
export const shareStatus = (record: ShareRecord, now = Date.now()): 'active' | 'expired' | 'revoked' | 'exhausted' => {
  if (record.revokedAt !== null) return 'revoked'
  if (record.expiresAt !== null && now >= record.expiresAt) return 'expired'
  if (record.maxUses !== null && record.usedCount >= record.maxUses) return 'exhausted'
  return 'active'
}
