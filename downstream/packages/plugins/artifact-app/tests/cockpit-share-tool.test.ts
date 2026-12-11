/**
 * cockpit_share tool: create/list/update/revoke against a fake DataOps upstream.
 *
 * The tool is a thin shell over the same store and DataOps authorization the
 * management API uses; these cases pin the parameter semantics (0 = no limit on
 * update, omit = no limit on create) and the MANAGE gate.
 */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ArtifactApi } from '../src/api.ts'
import type { Config } from '../src/config.ts'
import { ShareStore } from '../src/shares.ts'
import { registerCockpitTools } from '../src/tools.ts'
import type { OpenCockpitHub } from '../src/open-hub.ts'

const BASE = 'http://dataops.test:3101'

let canManage = true
let appStatus = 'PUBLISHED'

const reply = (status: number, value: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(value),
  headers: { get: () => 'application/json; charset=utf-8' },
})

const installUpstream = (): void => {
  vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
    const path = String(input).slice(BASE.length)
    if (path === '/api/auth/me') return reply(200, { user: { id: 'owner-1' } })
    if (path === '/api/artifact-apps/app-1') {
      return reply(200, {
        id: 'app-1', name: '销售驾驶舱', status: appStatus, currentVersion: 4, publishedVersion: 3,
        canManage, updatedAt: '2026-12-01T00:00:00Z',
      })
    }
    return reply(404, { message: 'not found' })
  }))
}

interface RegisteredTool { name: string; execute: (args: unknown, exec: unknown) => Promise<unknown> }

let directory = ''
let store: ShareStore
let tool: RegisteredTool
let previousDshHome: string | undefined

const run = (args: Record<string, unknown>): Promise<Record<string, unknown>> =>
  tool.execute(args, { agent: undefined, callId: 'test', signal: undefined }) as Promise<Record<string, unknown>>

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'artifact-share-tool-'))
  previousDshHome = process.env.DSH_HOME
  process.env.DSH_HOME = directory
  canManage = true
  appStatus = 'PUBLISHED'
  installUpstream()
  store = new ShareStore(directory)
  const tools: RegisteredTool[] = []
  const ctx = {
    effect: (factory: () => unknown) => { factory(); return () => undefined },
    tools: { register: (registered: RegisteredTool) => { tools.push(registered); return () => undefined } },
    logger: { warn: () => undefined },
    approval: { request: async () => 'allowed-once' },
  }
  const api = new ArtifactApi(BASE, { resolve: async () => 'ws-jwt' }, 5000)
  const hub = { broadcastOpen: vi.fn(), broadcastUpdated: vi.fn(), size: () => 0, dispose: () => undefined } as unknown as OpenCockpitHub
  const config = { baseUrl: BASE, webBaseUrl: 'http://portal.test:9999', workspaceRoot: directory } as unknown as Config
  registerCockpitTools({ ctx: ctx as never, api, hub, config, store })
  const found = tools.find((candidate) => candidate.name === 'cockpit_share')
  if (found === undefined) throw new Error('cockpit_share not registered')
  tool = found
})

afterEach(async () => {
  vi.unstubAllGlobals()
  if (previousDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousDshHome
  await rm(directory, { recursive: true, force: true })
})

describe('cockpit_share', () => {
  it('creates a share with an absolute portal URL', async () => {
    const result = await run({ cockpit_id: 'app-1', action: 'create', expires_in_seconds: 86_400, max_uses: 5, label: '周会' })
    expect(result.ok).toBe(true)
    const share = result.share as { id: string; status: string; maxUses: number }
    expect(share.status).toBe('active')
    expect(share.maxUses).toBe(5)
    expect(String(result.url)).toBe('http://portal.test:9999/dsh-artifact-app/share/' + String(result.token))
    expect((await store.list('app-1'))).toHaveLength(1)
  })

  it('returns a relative path when webBaseUrl is unset', async () => {
    const tools: RegisteredTool[] = []
    const ctx = {
      effect: (factory: () => unknown) => { factory(); return () => undefined },
      tools: { register: (registered: RegisteredTool) => { tools.push(registered); return () => undefined } },
      logger: { warn: () => undefined },
      approval: { request: async () => 'allowed-once' },
    }
    const api = new ArtifactApi(BASE, { resolve: async () => 'ws-jwt' }, 5000)
    const hub = { broadcastOpen: vi.fn(), broadcastUpdated: vi.fn(), size: () => 0, dispose: () => undefined } as unknown as OpenCockpitHub
    registerCockpitTools({
      ctx: ctx as never,
      api,
      hub,
      config: { baseUrl: BASE, webBaseUrl: '', workspaceRoot: directory } as unknown as Config,
      store,
    })
    const bare = tools.find((candidate) => candidate.name === 'cockpit_share')!
    const result = await bare.execute({ cockpit_id: 'app-1', action: 'create' }, {}) as Record<string, unknown>
    expect(result.url).toBeNull()
    expect(result.path).toBe('/dsh-artifact-app/share/' + String(result.token))
    expect(String(result.hint)).toContain('webBaseUrl')
  })

  it('lists shares with status and audit', async () => {
    await run({ cockpit_id: 'app-1', action: 'create' })
    const result = await run({ cockpit_id: 'app-1', action: 'list' })
    expect(result.total).toBe(1)
    expect(Array.isArray(result.audit)).toBe(true)
  })

  it('updates limits with 0 meaning unlimited and omit meaning unchanged', async () => {
    const created = await run({ cockpit_id: 'app-1', action: 'create', expires_in_seconds: 86_400, max_uses: 5 })
    const share = created.share as { id: string }
    const updated = await run({ cockpit_id: 'app-1', action: 'update', share_id: share.id, expires_in_seconds: 0, max_uses: 0 })
    const updatedShare = updated.share as { expiresAt: null; maxUses: null }
    expect(updatedShare.expiresAt).toBeNull()
    expect(updatedShare.maxUses).toBeNull()
    const kept = await run({ cockpit_id: 'app-1', action: 'update', share_id: share.id, label: '新备注' })
    const keptShare = kept.share as { expiresAt: null; maxUses: null; label: string }
    expect(keptShare.expiresAt).toBeNull()
    expect(keptShare.label).toBe('新备注')
  })

  it('revokes a share and refuses further updates to limits of another cockpit', async () => {
    const created = await run({ cockpit_id: 'app-1', action: 'create' })
    const share = created.share as { id: string }
    const revoked = await run({ cockpit_id: 'app-1', action: 'revoke', share_id: share.id })
    expect(revoked.ok).toBe(true)
    expect((await store.get(share.id))!.revokedAt).toBeTypeOf('number')
    await expect(run({ cockpit_id: 'app-1', action: 'revoke', share_id: 'missing' })).rejects.toThrow('分享不存在')
    await expect(run({ cockpit_id: 'app-1', action: 'update', share_id: share.id })).rejects.toThrow('至少需要一个')
  })

  it('enforces the DataOps MANAGE gate and published status', async () => {
    canManage = false
    await expect(run({ cockpit_id: 'app-1', action: 'create' })).rejects.toThrow('MANAGE')
    canManage = true
    appStatus = 'DRAFT'
    await expect(run({ cockpit_id: 'app-1', action: 'create' })).rejects.toThrow('已发布')
  })

  it('validates limits and required ids', async () => {
    await expect(run({ cockpit_id: 'app-1', action: 'create', max_uses: 0 })).rejects.toThrow('max_uses')
    await expect(run({ cockpit_id: 'app-1', action: 'create', expires_in_seconds: -5 })).rejects.toThrow('expires_in_seconds')
    await expect(run({ cockpit_id: 'app-1', action: 'revoke' })).rejects.toThrow('share_id')
    await expect(run({ cockpit_id: 'app-1', action: 'bogus' })).rejects.toThrow('action')
  })
})
