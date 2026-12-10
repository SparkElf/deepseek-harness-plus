/**
 * cockpit_grant tool output must survive the Host tool-output lossless snapshot.
 *
 * The backend answers a grant replacement with `{ success, count }`; a read returns
 * `{ ownerId, grants }`. The tool once copied `ownerId`/`grants` off the replacement response,
 * leaving two `undefined` object values that `snapshotJsonValue` rejects with ToolOutputError
 * ("value is not lossless JSON"). These cases pin the real validation logic against the tool
 * answer and the normalize helper that keeps it lossless.
 */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isJsonValue, snapshotJsonValue } from '@deepseek-ai/dsh-util-values'
import { ArtifactApi } from '../src/api.ts'
import type { Config } from '../src/config.ts'
import { losslessJson } from '../src/lossless-json.ts'
import { ShareStore } from '../src/shares.ts'
import { registerCockpitTools } from '../src/tools.ts'
import type { OpenCockpitHub } from '../src/open-hub.ts'

const BASE = 'http://dataops.test:3101'

/** The replacement response the DataOps backend actually returns (artifact-app.service replaceGrants). */
const REPLACEMENT_REPLY = { success: true, count: 2 }

const reply = (status: number, value: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(value),
  headers: { get: () => 'application/json; charset=utf-8' },
})

const installUpstream = (): void => {
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: { method?: string }) => {
    const path = String(input).slice(BASE.length)
    if (path === '/api/artifact-apps/app-1/grants' && init?.method === 'PUT') {
      return reply(200, REPLACEMENT_REPLY)
    }
    return reply(404, { message: 'not found' })
  }))
}

interface RegisteredTool { name: string; execute: (args: unknown, exec: unknown) => Promise<unknown> }

let directory = ''
let tool: RegisteredTool
let previousDshHome: string | undefined

const run = (args: Record<string, unknown>): Promise<Record<string, unknown>> =>
  tool.execute(args, { agent: undefined, callId: 'test', signal: undefined }) as Promise<Record<string, unknown>>

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'artifact-grant-tool-'))
  previousDshHome = process.env.DSH_HOME
  process.env.DSH_HOME = directory
  installUpstream()
  const store = new ShareStore(directory)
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
  const found = tools.find((candidate) => candidate.name === 'cockpit_grant')
  if (found === undefined) throw new Error('cockpit_grant not registered')
  tool = found
})

afterEach(async () => {
  vi.unstubAllGlobals()
  if (previousDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousDshHome
  await rm(directory, { recursive: true, force: true })
})

const GRANT_ARGS = {
  cockpit_id: 'app-1',
  grants: [
    { principal_type: 'USER', principal_id: 'user-1', action: 'READ' },
    { principal_type: 'ROLE', principal_id: 'role-1', action: 'MANAGE' },
  ],
}

describe('cockpit_grant tool output', () => {
  it('the old answer shape is exactly what the Host snapshot rejects', () => {
    // Reproduces the pre-fix construction: ownerId/grants copied off a { success, count } response.
    const oldAnswer = { ok: true, ownerId: undefined, grants: undefined }
    expect(snapshotJsonValue(oldAnswer)).toBeUndefined()
    expect(isJsonValue(oldAnswer)).toBe(false)
  })

  it('returns a lossless answer the Host tool-output snapshot accepts', async () => {
    const result = await run(GRANT_ARGS)
    // The real ToolOutputError boundary: snapshotToolValue throws when this is undefined.
    expect(snapshotJsonValue(result)).not.toBeUndefined()
    expect(isJsonValue(result)).toBe(true)
    expect(result.ok).toBe(true)
    expect(result.count).toBe(REPLACEMENT_REPLY.count)
  })

  it('carries no undefined object value even when the backend omits fields', async () => {
    const result = await run(GRANT_ARGS)
    for (const value of Object.values(result)) {
      expect(value).not.toBeUndefined()
    }
    expect(JSON.parse(JSON.stringify(result))).toEqual(result)
  })
})

describe('losslessJson', () => {
  it('omits undefined object values and keeps the rest', () => {
    expect(losslessJson({ ok: true, ownerId: undefined, grants: undefined })).toEqual({ ok: true })
  })

  it('drops undefined array entries so the result stays dense', () => {
    const normalized = losslessJson([1, undefined, 2]) as unknown[]
    expect(normalized).toEqual([1, 2])
    expect(isJsonValue(normalized)).toBe(true)
  })

  it('normalizes NaN and infinities to null and -0 to 0', () => {
    const normalized = losslessJson({ nan: NaN, inf: Infinity, negZero: -0 }) as Record<string, unknown>
    expect(normalized).toEqual({ nan: null, inf: null, negZero: 0 })
    expect(Object.is(normalized.negZero, -0)).toBe(false)
    expect(isJsonValue(normalized)).toBe(true)
  })

  it('renders a Date as its ISO string', () => {
    const date = new Date('2026-12-10T00:00:00.000Z')
    expect(losslessJson({ at: date })).toEqual({ at: '2026-12-10T00:00:00.000Z' })
  })

  it('preserves values that already survive a JSON round trip', () => {
    const lossless = { ok: true, count: 2, grants: [{ principalType: 'USER', principalId: 'u1', action: 'READ' }], note: null }
    expect(losslessJson(lossless)).toEqual(lossless)
    expect(isJsonValue(losslessJson(lossless))).toBe(true)
  })

  it('every normalized answer passes the real Host snapshot', () => {
    const messy = { ok: true, ownerId: undefined, list: [undefined, 'x'], nan: NaN, negZero: -0, at: new Date(0) }
    expect(snapshotJsonValue(losslessJson(messy))).not.toBeUndefined()
  })
})