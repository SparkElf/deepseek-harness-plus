/**
 * Member-side fork import: wire validation, child creation in the member's own workspace, the imported
 * fork record that carries the inherited ceiling, and workspace attachment.
 */

import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createForkImport } from '../src/host/fork-import.ts'
import type { ForkRecord } from '../src/host/fork-registry.ts'
import type { ImportForkRequest } from '../src/share-api-types.ts'

let ctx: Context | undefined

afterEach(async () => {
  await ctx?.fiber.dispose()
  ctx = undefined
})

const creator = { providerId: 'p', tenantId: 't', subjectId: 'member' }

const request = (overrides: Partial<ImportForkRequest> = {}): ImportForkRequest => ({
  events: [{ type: 'turn/end', seq: 0, time: 0, data: {} }],
  boundary: 0,
  sourceSessionId: 'session-source',
  shareId: 'share-1',
  sessionTitle: 'Source title',
  sessionMode: 'view',
  ...overrides,
})

/** A host context with the services one import reads, and spies on the side effects it owns. */
function harness(options: {
  readonly workspace?: { id: string; path: string; attachSession: (id: string) => Promise<void> } | undefined
  readonly create?: (options: unknown) => Promise<{ agent: { id: string } }>
  readonly presets?: boolean
} = {}) {
  ctx = new Context()
  const recorded: ForkRecord[] = []
  const forks = { record: vi.fn(async (record: ForkRecord) => { recorded.push(record) }) }
  const workspace = options.workspace === undefined && 'workspace' in options
    ? undefined
    : options.workspace ?? { id: 'ws-1', path: '/workspace', attachSession: vi.fn(async () => {}) }
  const create = vi.fn(options.create ?? (async (opts: unknown) => ({ agent: { id: (opts as { sessionId: string }).sessionId } })))
  if (workspace !== undefined) ctx.provide('workspaceRegistry', { list: () => [workspace] } as never)
  ctx.provide('agents', { create } as never)
  if (options.presets === true) {
    ctx.provide('agentPresets', {
      resolve: vi.fn(async () => ({ id: 'default' })),
      mount: vi.fn(async () => ({})),
    } as never)
  }
  ctx.provide('agentDefaultModel', { currentSelection: () => ({ provider: 'prov', model: 'mod' }) } as never)
  const op = createForkImport({ ctx, forks: forks as never, creator })
  return { op, forks, recorded, workspace, create }
}

describe('fork import wire validation', () => {
  it('refuses a seed that is not a valid prefix', async () => {
    const h = harness()
    for (const bad of [
      request({ events: 'not an array' as never }),
      request({ boundary: -1 }),
      request({ boundary: 1.5 }),
      request({ sourceSessionId: '' }),
      request({ shareId: '' }),
      request({ sessionMode: 'admin' as never }),
    ]) {
      await expect(h.op.importFork(bad)).rejects.toMatchObject({ code: 'liveshareShares/invalid-fork-seed' })
    }
    expect(h.create).not.toHaveBeenCalled()
    expect(h.forks.record).not.toHaveBeenCalled()
  })

  it('refuses when the host has no workspace or no agent registry', async () => {
    const noWorkspace = harness({ workspace: undefined })
    await expect(noWorkspace.op.importFork(request())).rejects.toMatchObject({ code: 'liveshareShares/fork-import-unavailable' })

    ctx = new Context()
    ctx.provide('workspaceRegistry', { list: () => [{ id: 'ws', path: '/workspace', attachSession: vi.fn() }] } as never)
    const noAgents = createForkImport({ ctx, forks: { record: vi.fn() } as never, creator })
    await expect(noAgents.importFork(request())).rejects.toMatchObject({ code: 'liveshareShares/fork-import-unavailable' })
  })
})

describe('fork import child creation', () => {
  it('records an imported child with the inherited tier, creates it seeded, and attaches the workspace', async () => {
    const h = harness({ presets: true })
    const result = await h.op.importFork(request({ sessionMode: 'write' }))
    expect(result.sessionId).toMatch(/^session-/)
    // The record carries the imported marker so the ceiling survives a restart without a Relay grant.
    expect(h.recorded).toHaveLength(1)
    expect(h.recorded[0]).toMatchObject({
      childSessionId: result.sessionId,
      shareId: 'share-1',
      sourceSessionId: 'session-source',
      boundary: 0,
      creator,
      imported: { sessionMode: 'write' },
    })
    // The child is created seeded in the member's workspace, with the source recorded as its parent.
    const createArg = h.create.mock.calls[0]![0] as {
      sessionId: string
      seed: unknown[]
      inheritedEventCount: number
      meta: { cwd: string; isSeeded: boolean; parentSession: string; agentPreset?: string }
    }
    expect(createArg.sessionId).toBe(result.sessionId)
    expect(createArg.seed).toHaveLength(1)
    expect(createArg.inheritedEventCount).toBe(1)
    expect(createArg.meta).toMatchObject({ cwd: '/workspace', isSeeded: true, parentSession: 'session-source', agentPreset: 'default' })
    expect(h.workspace!.attachSession).toHaveBeenCalledWith(result.sessionId)
  })

  it('reports a creation failure and an attachment failure as import-unavailable', async () => {
    const failing = harness({ create: async () => { throw new Error('compose failed') } })
    await expect(failing.op.importFork(request())).rejects.toMatchObject({
      code: 'liveshareShares/fork-import-unavailable',
      message: expect.stringContaining('compose failed'),
    })

    const attachFails = harness({
      workspace: { id: 'ws-1', path: '/workspace', attachSession: vi.fn(async () => { throw new Error('attach failed') }) },
    })
    await expect(attachFails.op.importFork(request())).rejects.toMatchObject({
      code: 'liveshareShares/fork-import-unavailable',
      message: expect.stringContaining('attach failed'),
    })
  })
})
