/**
 * session.export host path: the GET download endpoint streams a ZIP whose
 * files are the sessions' logical logs serialized as canonical JSONL (root +
 * optional descendants) read through persistence read handles, and the
 * degenerate compositions fail loudly (missing services → 500, missing root →
 * 404, missing descendant → errored stream).
 */

import { SESSION_FORMAT_VERSION, SessionSeq } from '@deepseek-ai/dsh-session'
import { randomBytes } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { unzipSync, strFromU8 } from 'fflate'
import { AttachmentError } from '@deepseek-ai/dsh-attachment'
import type { FileAttachmentRef, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { AttachmentId } from '@deepseek-ai/dsh-attachment'
import { createAssistantMessage, createToolResultMessage, createUserMessage, type ContentBlock, type ToolCallId } from '@deepseek-ai/dsh-llm'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionEvent, SessionHeader, SessionId, ToolResultMessage, UserMessage } from '@deepseek-ai/dsh-session'
import type { SessionLineageNode } from '@deepseek-ai/dsh-session-query'
import { SessionPersistenceNotFoundError } from '@deepseek-ai/dsh-session-persistence'
import type { SessionAccess, SessionHandle } from '@deepseek-ai/dsh-session-persistence'
import { ConnectionAuthentication, HostConnectionService } from '@deepseek-ai/dsh-client-connection'
import * as SessionLogExport from '../src/index.ts'

declare module '@deepseek-ai/dsh-llm/types' {
  interface ContentBlockMap {
    'plugin:vendor': { type: 'plugin:vendor'; data: { content: readonly unknown[] }; content: readonly unknown[] }
  }
}

const sid = (id: string): SessionId => id as SessionId
const exportLogName = SessionLogExport.SESSION_LOG_FILENAME
const subagentLogName = (id: string): string => `subagents/${id}/${exportLogName}`
const generationLogName = (version: number): string => version === 0
  ? 'session.jsonl'
  : `session.v${version}.jsonl`

function header(id: string, parentSession?: SessionId): SessionHeader {
  return {
    version: SESSION_FORMAT_VERSION,
    id: sid(id),
    createdAt: 1000,
    isSeeded: false,
    cwd: '/proj',
    ...parentSession === undefined ? {} : { parentSession },
    delegationDepth: parentSession === undefined ? 0 : 1,
  }
}

/** One stored logical session log served by the fake persistence backend. */
interface StoredLog {
  readonly header: SessionHeader
  readonly events: readonly SessionEvent[]
}

const turnStart: SessionEvent = { type: 'turn/start', seq: SessionSeq(0), time: 2000, data: { turn: 1 } }

function log(id: string, parentSession?: SessionId, events: readonly SessionEvent[] = [turnStart]): StoredLog {
  return { header: header(id, parentSession), events }
}

/** The expected zip text for one stored log: the canonical JSONL serialization. */
function logText(stored: StoredLog): string {
  return SessionLogExport.serializeSessionLog(stored.header, stored.events)
}

function node(id: string, ...descendants: SessionLineageNode[]): SessionLineageNode {
  return { session: { header: { ...header(id, sid('session-root')), origin: 'subagent' }, live: false, persisted: true }, descendants }
}

/** One durable image object served by the fake attachment store. */
function storedImage(id: string, mediaType: ImageAttachmentRef['mediaType'] = 'image/png') {
  return {
    ref: { attachmentId: sid(id), mediaType, bytes: 4, width: 2, height: 2 } as unknown as ImageAttachmentRef,
    data: new Uint8Array([1, 2, 3, 4]),
  }
}

/** A user/message event carrying one image reference. */
function imageEvent(id: string, mediaType: ImageAttachmentRef['mediaType'] = 'image/png'): SessionEvent {
  return {
    type: 'user/message', seq: SessionSeq(1), time: 1000,
    data: { content: [{ type: 'image', attachment: { attachmentId: id, mediaType, bytes: 4, width: 2, height: 2 } }] },
  } as unknown as SessionEvent
}

/** A read handle over one stored log; only what readSessionLogText touches. */
function readHandle(stored: StoredLog): SessionHandle {
  return {
    id: stored.header.id,
    header: stored.header,
    access: 'read',
    inheritedEventCount: 0,
    read: async () => ({ eventState: 'detached', events: structuredClone(stored.events) }),
    close: async () => {},
  } as unknown as SessionHandle
}

/** A user/message event carrying one generic-file reference. */
function fileEvent(id: string, name = 'notes.txt', bytes = 5, seq = SessionSeq(1)): SessionEvent {
  return {
    type: 'user/message', seq, time: 1000,
    data: { content: [{ type: 'file', attachment: { attachmentId: id, name, bytes } }] },
  } as unknown as SessionEvent
}

async function buildApi(
  logs: Record<string, StoredLog>,
  descendants: SessionLineageNode[] = [],
  services: {
    query?: boolean
    persistence?: boolean | 'throw'
    attachments?: boolean | ((ref: ImageAttachmentRef, signal?: AbortSignal) => Promise<ReturnType<typeof storedImage>>)
    readFileStream?: (ref: FileAttachmentRef, signal?: AbortSignal) => AsyncIterable<Uint8Array>
    sessions?: {
      get(id: SessionId): { readonly id: SessionId } | undefined
      flush(session: { readonly id: SessionId }): Promise<boolean>
    }
    schedule?: { catalog: () => Promise<readonly unknown[]> }
    open?: (id: SessionId, access: SessionAccess, options?: { signal?: AbortSignal }) => Promise<SessionHandle>
    traceSession?: (id: SessionId, signal?: AbortSignal) => Promise<{
      target: { header: SessionHeader; live: boolean; persisted: boolean }
      ancestors: readonly SessionLineageNode[]
      complete: boolean
      root: { header: SessionHeader; live: boolean; persisted: boolean }
      descendants: readonly SessionLineageNode[]
    }>
    compressionLevel?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
  } = {},
) {
  const ctx = new Context()
  ctx.provide('commands', { register: () => () => {} } as never)
  const query = services.query ?? true
  const persistence = services.persistence ?? true
  if (query) {
    ctx.provide('sessionQuery', {
      traceSession: services.traceSession ?? (async () => ({
        target: { header: header('session-root'), live: false, persisted: true },
        ancestors: [],
        complete: true,
        root: { header: header('session-root'), live: false, persisted: true },
        descendants,
      })),
    } as never)
  }
  if (persistence) {
    ctx.provide('sessionPersistence', {
      stat: async (id: SessionId) => {
        // A custom `open` owns the scenario: absence must reach it, not stop here.
        if (services.open !== undefined || persistence === 'throw') return { header: header(String(id)) }
        const stored = logs[id]
        return stored === undefined ? undefined : { header: stored.header }
      },
      open: services.open ?? (async (id: SessionId) => {
        if (persistence === 'throw') throw new Error('/host/private/session.jsonl')
        const stored = logs[id]
        if (stored === undefined) throw new SessionPersistenceNotFoundError(id)
        return readHandle(stored)
      }),
    } as never)
  }
  if (services.attachments !== false) {
    const readImage = typeof services.attachments === 'function'
      ? services.attachments
      : async (ref: ImageAttachmentRef) => storedImage(String(ref.attachmentId), ref.mediaType)
    ctx.provide('attachments', {
      imageLimits: {} as never,
      validateImage: async () => {},
      saveImage: async () => { throw new Error('export never saves images') },
      readImage,
      readFileStream: services.readFileStream ?? (async function* () {
        throw new Error('fixture has no files')
      }),
    } as never)
  }
  if (services.sessions !== undefined) ctx.provide('sessions', services.sessions as never)
  if (services.schedule !== undefined) ctx.provide('schedule', services.schedule as never)
  new ConnectionAuthentication(ctx)
  const connection = new HostConnectionService(ctx, [])
  const fiber = ctx.plugin(SessionLogExport, {
    ...services.compressionLevel === undefined
      ? {}
      : { compressionLevel: services.compressionLevel },
  })
  await fiber.await()
  const handler = connection.createSharedFetchHandler('/api')
  return {
    fetch: { fetch: (request: Request) => handler.fetch(request, connection.browserPeer) },
    downloads: {
      sessionLog: (
        request: { sessionId: SessionId; includeDescendants: boolean },
        signal: AbortSignal,
      ): Promise<Response> => {
        const url = new URL(`http://host${SessionLogExport.SESSION_LOG_EXPORT_PATH}`)
        url.searchParams.set('sessionId', request.sessionId)
        url.searchParams.set('includeDescendants', String(request.includeDescendants))
        return handler.fetch(new Request(url, { signal }), connection.browserPeer)
      },
    },
  }
}

function toFetchHandler(api: Awaited<ReturnType<typeof buildApi>>): { fetch(request: Request): Promise<Response> } {
  return api.fetch
}

async function responseBytes(response: Response): Promise<Uint8Array> {
  return new Uint8Array(await response.arrayBuffer())
}

/** Minimal ready services for the direct streamSessionLogZip chunking tests. */
function directReady(): SessionLogExport.SessionLogExportReady {
  return {
    sessionQuery: { traceSession: async () => { throw new Error('unused') } } as never,
    sessionPersistence: { open: async () => { throw new Error('unused') } } as never,
    attachments: { readImage: async () => { throw new Error('no media') } } as never,
    sessions: undefined,
    schedule: undefined,
  }
}

/** Consume one directly built zip stream into its unpacked files. */
async function directZipFiles(rootContent: string): Promise<Record<string, Uint8Array>> {
  const stream = SessionLogExport.streamSessionLogZip(
    directReady(), rootContent, sid('session-root'), false, 6, new AbortController().signal,
  )
  return unzipSync(new Uint8Array(await new Response(stream).arrayBuffer()))
}

describe('session export compression config', () => {
  it('defaults to level 6 and rejects values outside the integer 0-9 range', () => {
    expect(SessionLogExport.Config({})).toEqual({
      compressionLevel: 6,
    })
    expect(SessionLogExport.Config({ compressionLevel: 0 }))
      .toEqual({ compressionLevel: 0 })
    expect(SessionLogExport.Config({ compressionLevel: 9 }))
      .toEqual({ compressionLevel: 9 })
    for (const value of [-1, 10, 1.5]) {
      expect(() => SessionLogExport.Config({ compressionLevel: value } as never)).toThrow()
    }
  })
})

describe('serializeSessionLog', () => {
  it('uses the canonical current-generation export filename', () => {
    expect(SessionLogExport.SESSION_LOG_FILENAME).toBe(generationLogName(SESSION_FORMAT_VERSION))
  })

  it('writes the physical header line, one line per event, and a trailing newline', () => {
    const stored = log('session-root')
    expect(logText(stored)).toBe(
      `${JSON.stringify({
        type: 'session', version: SESSION_FORMAT_VERSION, id: sid('session-root'), createdAt: 1000,
        cwd: '/proj', isSeeded: false, delegationDepth: 0,
      })}\n${JSON.stringify(turnStart)}\n`,
    )
  })

  it('serializes v2 lineage through the tagged marker and defaults delegationDepth to 0', () => {
    const seeded: SessionHeader = {
      version: SESSION_FORMAT_VERSION,
      id: sid('seeded'),
      createdAt: 1000,
      isSeeded: true,
      parentSession: sid('parent'),
      origin: 'subagent',
      agentPreset: 'minimal',
    }
    const events: SessionEvent[] = [
      { type: 'turn/start', seq: SessionSeq(0), time: 1, data: { turn: 1 } },
      { type: 'turn/end', seq: SessionSeq(1), time: 2, data: { turn: 1, reason: { kind: 'completed' } } },
      { type: 'session/end-seed', seq: SessionSeq(2), time: 2, data: { inherited: true } },
    ]
    expect(SessionLogExport.serializeSessionLog(seeded, events)).toBe(`${JSON.stringify({
      type: 'session',
      version: SESSION_FORMAT_VERSION,
      id: sid('seeded'),
      createdAt: 1000,
      parentSession: sid('parent'),
      isSeeded: true,
      origin: 'subagent',
      delegationDepth: 0,
      agentPreset: 'minimal',
    })}\n${events.map(event => JSON.stringify(event)).join('\n')}\n`)
  })
})

describe('readSessionLogText', () => {
  it('reads without a signal and maps only open not-found to undefined', async () => {
    const stored = log('session-root')
    const persistence = {
      open: async (id: SessionId) => {
        if (id !== stored.header.id) throw new SessionPersistenceNotFoundError(id)
        return readHandle(stored)
      },
    } as never
    await expect(SessionLogExport.readSessionLogText(persistence, sid('session-root')))
      .resolves.toBe(logText(stored))
    await expect(SessionLogExport.readSessionLogText(persistence, sid('absent')))
      .resolves.toBeUndefined()
  })

  it('propagates a non-not-found open failure', async () => {
    const persistence = {
      open: async () => { throw new Error('EACCES: permission denied') },
    } as never
    await expect(SessionLogExport.readSessionLogText(persistence, sid('session-root')))
      .rejects.toThrow('EACCES: permission denied')
  })
})

describe('session.export download endpoint', () => {
  it('streams a ZIP with the root log serialized as canonical JSONL', async () => {
    const stored = log('session-root')
    const api = await buildApi({ 'session-root': stored })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/zip')
    expect(response.headers.get('content-disposition')).toContain('dsh-session-session-root.zip')
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files)).toEqual([exportLogName])
    expect(strFromU8(files[exportLogName] as Uint8Array)).toBe(logText(stored))
  })

  it('preflights root preparation through HEAD without streaming a body', async () => {
    const open = vi.fn(async () => readHandle(log('session-root')))
    const api = await buildApi({}, [], { open })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root', { method: 'HEAD' }),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/zip')
    expect(response.headers.get('content-disposition')).toContain('dsh-session-session-root.zip')
    expect(response.body).toBeNull()
    expect(open).toHaveBeenCalledOnce()
  })

  it('returns a bodyless preparation error from HEAD', async () => {
    const api = await buildApi({})
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root', { method: 'HEAD' }),
    )

    expect(response.status).toBe(404)
    expect(response.body).toBeNull()
  })

  it('uses the resolved compression level for ZIP entries', async () => {
    const filler = {
      type: 'user/message', seq: SessionSeq(1), time: 1000,
      data: { content: [{ type: 'text', text: 'compressible '.repeat(32 * 1024) }] },
    } as unknown as SessionEvent
    const stored = log('session-root', undefined, [turnStart, filler])
    const storedApi = await buildApi({ 'session-root': stored }, [], { compressionLevel: 0 })
    const compressedApi = await buildApi({ 'session-root': stored }, [], { compressionLevel: 9 })
    const uncompressed = await storedApi.downloads.sessionLog(
      { sessionId: sid('session-root'), includeDescendants: false },
      new AbortController().signal,
    )
    const compressed = await compressedApi.downloads.sessionLog(
      { sessionId: sid('session-root'), includeDescendants: false },
      new AbortController().signal,
    )
    const storedBytes = await responseBytes(uncompressed)
    const compressedBytes = await responseBytes(compressed)
    expect(compressedBytes.byteLength).toBeLessThan(storedBytes.byteLength)
    expect(strFromU8(unzipSync(compressedBytes)[exportLogName] as Uint8Array)).toBe(logText(stored))
  })

  it('includes descendant logs under subagents/<id>/ when requested', async () => {
    const child = log('child-a', sid('session-root'))
    const api = await buildApi({
      'session-root': log('session-root'),
      'child-a': child,
      'grandchild-a': log('grandchild-a', sid('child-a')),
    }, [
      node('child-a', node('grandchild-a')),
    ])
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true'),
    )
    expect(response.status).toBe(200)
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files).sort()).toEqual([
      exportLogName,
      subagentLogName('child-a'),
      subagentLogName('grandchild-a'),
    ])
    expect(strFromU8(files[subagentLogName('child-a')] as Uint8Array))
      .toBe(logText(child))
  })

  it('leaves side conversations, ordinary forks and their descendants out of the descendant logs', async () => {
    const side: SessionLineageNode = {
      session: { header: { ...header('side-a', sid('session-root')), origin: 'side' }, live: false, persisted: true },
      descendants: [node('side-subagent')],
    }
    // A fork created before ordinary forks stopped recording their source keeps the id without an origin.
    const fork: SessionLineageNode = {
      session: { header: header('fork-a', sid('session-root')), live: false, persisted: true },
      descendants: [node('fork-subagent')],
    }
    const api = await buildApi({
      'session-root': log('session-root'),
      'child-a': log('child-a', sid('session-root')),
    }, [node('child-a'), side, fork])
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true'),
    )
    expect(response.status).toBe(200)
    expect(Object.keys(unzipSync(await responseBytes(response))).sort()).toEqual([exportLogName, subagentLogName('child-a')])
  })

  it('exports a side conversation with its own subagents when it is the root', async () => {
    const sideHeader = { ...header('side-a', sid('session-root')), origin: 'side' as const }
    const sideSubagent: SessionLineageNode = {
      session: { header: { ...header('side-subagent', sid('side-a')), origin: 'subagent' }, live: false, persisted: true },
      descendants: [],
    }
    const api = await buildApi({
      'side-a': { header: sideHeader, events: [turnStart] },
      'side-subagent': { header: sideSubagent.session.header, events: [turnStart] },
    }, [], {
      traceSession: async () => ({
        target: { header: sideHeader, live: false, persisted: true },
        ancestors: [],
        complete: true,
        root: { header: header('session-root'), live: false, persisted: true },
        descendants: [sideSubagent],
      }),
    })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=side-a&includeDescendants=true'),
    )
    expect(response.status).toBe(200)
    expect(Object.keys(unzipSync(await responseBytes(response))).sort()).toEqual([exportLogName, subagentLogName('side-subagent')])
  })

  it('flushes each live root and descendant immediately before reading its log', async () => {
    const staleMarker = { type: 'turn/start', seq: SessionSeq(0), time: 1, data: { turn: 1 } } as SessionEvent
    const durableMarker = { type: 'turn/start', seq: SessionSeq(0), time: 2, data: { turn: 1 } } as SessionEvent
    const stored: Record<string, StoredLog> = {
      'session-root': log('session-root', undefined, [staleMarker]),
      'child-a': log('child-a', sid('session-root'), [staleMarker]),
    }
    const durable: Record<string, StoredLog> = {
      'session-root': log('session-root', undefined, [durableMarker]),
      'child-a': log('child-a', sid('session-root'), [durableMarker]),
    }
    const flushed: SessionId[] = []
    const api = await buildApi(stored, [node('child-a')], {
      sessions: {
        get: id => durable[id] === undefined ? undefined : { id },
        flush: async (session) => {
          const logAfterFlush = durable[session.id]
          if (logAfterFlush === undefined) throw new Error('unexpected session')
          flushed.push(session.id)
          stored[session.id] = logAfterFlush
          return true
        },
      },
    })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true'),
    )
    const files = unzipSync(await responseBytes(response))
    expect(flushed).toEqual([sid('session-root'), sid('child-a')])
    expect(strFromU8(files[exportLogName] as Uint8Array)).toBe(logText(durable['session-root'] as StoredLog))
    expect(strFromU8(files[subagentLogName('child-a')] as Uint8Array)).toBe(logText(durable['child-a'] as StoredLog))
  })

  it('reads a cold log without asking the live-session store to flush', async () => {
    const flush = vi.fn(async () => true)
    const stored = log('session-root')
    const api = await buildApi({ 'session-root': stored }, [], {
      sessions: {
        get: () => undefined,
        flush,
      },
    })
    const response = await api.downloads.sessionLog(
      { sessionId: sid('session-root'), includeDescendants: false },
      new AbortController().signal,
    )
    const files = unzipSync(await responseBytes(response))
    expect(flush).not.toHaveBeenCalled()
    expect(strFromU8(files[exportLogName] as Uint8Array)).toBe(logText(stored))
  })

  it('answers 404 for a session the backend does not store', async () => {
    const api = await buildApi({})
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    expect(response.status).toBe(404)
    expect(await response.text()).toBe('session not found')
  })

  it('answers 400 when the sessionId query parameter is absent', async () => {
    const api = await buildApi({ 'session-root': log('session-root') })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?includeDescendants=true'),
    )
    expect(response.status).toBe(400)
  })

  it('answers 400 for an includeDescendants value other than true or false', async () => {
    const api = await buildApi({ 'session-root': log('session-root') })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=1'),
    )
    expect(response.status).toBe(400)
  })

  it('answers 500 when the deployment mounts no persistence or session-query service', async () => {
    const api = await buildApi({}, [], { query: false, persistence: false })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    expect(response.status).toBe(500)
    expect(await response.text()).toContain('session-query')
  })

  it('fails the whole export when a descendant has no stored log', async () => {
    const api = await buildApi({
      'session-root': log('session-root'),
    }, [node('child-missing')])
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true'),
    )
    expect(response.status).toBe(200)
    // The stream errors before completing, so the body read rejects rather
    // than returning a truncated-but-valid archive.
    await expect(response.arrayBuffer()).rejects.toThrow()
  })

  it('keeps an astral character whole when its surrogate pair straddles a push boundary', async () => {
    // The push loop slices by 2^16 code units and must back off one unit when
    // the boundary lands inside a surrogate pair; otherwise the pair re-encodes
    // as U+FFFD and the exported log is silently corrupted.
    const content = `${'a'.repeat((1 << 16) - 1)}😀tail`
    const files = await directZipFiles(content)
    expect(strFromU8(files[exportLogName] as Uint8Array)).toBe(content)
  })

  it('splits a long log on a plain code-unit boundary without backoff', async () => {
    // A boundary that lands on a BMP character needs no surrogate backoff; the
    // round trip must still be byte-identical across the multi-chunk push.
    const content = 'z'.repeat((1 << 16) + 4096)
    const files = await directZipFiles(content)
    expect(strFromU8(files[exportLogName] as Uint8Array)).toBe(content)
  })

  it('streams an empty root text as an empty zip entry', async () => {
    const files = await directZipFiles('')
    expect(Object.keys(files)).toEqual([exportLogName])
    expect(strFromU8(files[exportLogName] as Uint8Array)).toBe('')
  })

  it('preserves non-event JSON and absent content carriers without discovering attachment lookalikes', async () => {
    const content = [{ type: 'image', attachment: { attachmentId: 'not-an-occurrence', mediaType: 'image/png' } }]
    const text = [null, [], false, { type: 'agent/inbox/spliced', data: { content } },
      { type: 'session/title-llm-request', data: { content } }].map(value => JSON.stringify(value)).join('\n')
    const files = await directZipFiles(text)
    expect(Object.keys(files)).toEqual([exportLogName])
    expect(strFromU8(files[exportLogName] as Uint8Array)).toBe(text)
  })

  it('waits for response pull capacity before reading the next archive entry', async () => {
    const filler = {
      type: 'user/message', seq: SessionSeq(2), time: 1000,
      data: { content: [{ type: 'text', text: randomBytes(512 * 1024).toString('base64') }] },
    } as unknown as SessionEvent
    const stored = log('session-root', undefined, [imageEvent('after-root'), filler])
    let imageReads = 0
    const api = await buildApi({ 'session-root': stored }, [], {
      attachments: async (ref) => {
        imageReads += 1
        return storedImage(String(ref.attachmentId), ref.mediaType)
      },
    })
    vi.useFakeTimers()
    let response: Response | undefined
    try {
      response = await toFetchHandler(api).fetch(
        new Request('http://host/api/session.export?sessionId=session-root'),
      )
      // Exhausting timer turns must not advance a producer whose byte queue is
      // full; only a consumer pull can release it.
      await vi.runAllTimersAsync()
      expect(imageReads).toBe(0)
    } finally {
      vi.useRealTimers()
    }
    if (response === undefined) throw new Error('missing export response')
    const files = unzipSync(await responseBytes(response))
    expect(imageReads).toBe(1)
    expect(files['media/after-root.png']).toEqual(storedImage('after-root').data)
  })

  it('exports a shared lineage node once (seen-set dedup)', async () => {
    const api = await buildApi({
      'session-root': log('session-root'),
      'child-a': log('child-a', sid('session-root')),
      'child-b': log('child-b', sid('session-root')),
      shared: log('shared', sid('child-a')),
    }, [
      node('child-a', node('shared')),
      node('child-b', node('shared')),
    ])
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true'),
    )
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files).sort()).toEqual([
      exportLogName,
      subagentLogName('child-a'),
      subagentLogName('child-b'),
      subagentLogName('shared'),
    ])
  })

  it('answers 500 without leaking the backend error when the root read fails', async () => {
    const api = await buildApi({}, [], { query: true, persistence: 'throw' })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    expect(response.status).toBe(500)
    const body = await response.text()
    expect(body).toBe('session log export failed to read the stored log')
    expect(body).not.toContain('/host/private/')
  })

  it('answers the private-error-safe 500 when the live root flush fails', async () => {
    const api = await buildApi({ 'session-root': log('session-root') }, [], {
      sessions: {
        get: id => ({ id }),
        flush: async () => { throw new Error('/host/private/flush-state') },
      },
    })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    expect(response.status).toBe(500)
    const body = await response.text()
    expect(body).toBe('session log export failed to read the stored log')
    expect(body).not.toContain('/host/private/')
  })

  it('forwards one request signal through root, lineage, and descendant reads', async () => {
    const reads: Array<{ id: SessionId; signal: AbortSignal | undefined }> = []
    const traces: AbortSignal[] = []
    const api = await buildApi({}, [node('child-a')], {
      open: async (id, _access, options) => {
        reads.push({ id, signal: options?.signal })
        return readHandle(id === sid('session-root')
          ? log('session-root')
          : log('child-a', sid('session-root')))
      },
      traceSession: async (_id, signal) => {
        if (signal !== undefined) traces.push(signal)
        return {
          target: { header: header('session-root'), live: false, persisted: true },
          ancestors: [],
          complete: true,
          root: { header: header('session-root'), live: false, persisted: true },
          descendants: [node('child-a')],
        }
      },
    })
    const controller = new AbortController()
    const response = await api.downloads.sessionLog(
      { sessionId: sid('session-root'), includeDescendants: true },
      controller.signal,
    )
    await response.arrayBuffer()
    const rootSignal = reads[0]?.signal
    if (rootSignal === undefined) throw new Error('missing root signal')
    const producerSignal = traces[0]
    if (producerSignal === undefined) throw new Error('missing lineage signal')
    expect(reads[0]?.id).toBe(sid('session-root'))
    expect(reads[1]).toEqual({ id: sid('child-a'), signal: producerSignal })
    const cancellation = new Error('request cancelled after response')
    controller.abort(cancellation)
    expect(rootSignal.aborted).toBe(true)
    expect(rootSignal.reason).toBe(cancellation)
    expect(producerSignal.aborted).toBe(true)
    expect(producerSignal.reason).toBe(cancellation)
  })

  it('preserves request cancellation instead of translating it to HTTP 500', async () => {
    const api = await buildApi({ 'session-root': log('session-root') })
    const controller = new AbortController()
    const cancellation = new Error('request cancelled')
    controller.abort(cancellation)
    await expect(api.downloads.sessionLog(
      { sessionId: sid('session-root'), includeDescendants: false },
      controller.signal,
    )).rejects.toBe(cancellation)
  })

  it('aborts descendant work and terminates ZIP production when its reader cancels', async () => {
    let reportDescendantStarted!: (signal: AbortSignal) => void
    const descendantStarted = new Promise<AbortSignal>((resolve) => {
      reportDescendantStarted = resolve
    })
    const api = await buildApi({}, [node('child-a')], {
      open: async (id, _access, options) => {
        if (id === sid('session-root')) return readHandle(log('session-root'))
        const signal = options?.signal
        if (signal === undefined) throw new Error('missing descendant signal')
        reportDescendantStarted(signal)
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () => {
            reject(signal.reason as Error)
          }, { once: true })
        })
      },
    })
    const response = await api.downloads.sessionLog(
      { sessionId: sid('session-root'), includeDescendants: true },
      new AbortController().signal,
    )
    const reader = response.body?.getReader()
    if (reader === undefined) throw new Error('missing response body')
    const descendantSignal = await descendantStarted
    const cancellation = new Error('download consumer left')
    await reader.cancel(cancellation)
    expect(descendantSignal.aborted).toBe(true)
    expect(descendantSignal.reason).toBe(cancellation)
  })

  it('aborts attachment reads when its reader cancels', async () => {
    let reportAttachmentStarted!: (signal: AbortSignal) => void
    const attachmentStarted = new Promise<AbortSignal>((resolve) => {
      reportAttachmentStarted = resolve
    })
    const stored = log('session-root', undefined, [imageEvent('slow-img')])
    const api = await buildApi({ 'session-root': stored }, [], {
      attachments: async (_ref, signal) => {
        if (signal === undefined) throw new Error('missing attachment signal')
        reportAttachmentStarted(signal)
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () => {
            reject(signal.reason as Error)
          }, { once: true })
        })
      },
    })
    const response = await api.downloads.sessionLog(
      { sessionId: sid('session-root'), includeDescendants: false },
      new AbortController().signal,
    )
    const reader = response.body?.getReader()
    if (reader === undefined) throw new Error('missing response body')
    const attachmentSignal = await attachmentStarted
    const cancellation = new Error('download consumer left during attachment read')
    await reader.cancel(cancellation)
    expect(attachmentSignal.aborted).toBe(true)
    expect(attachmentSignal.reason).toBe(cancellation)
  })

  it('uses a stable Error reason when its reader cancels without one', async () => {
    let reportDescendantStarted!: (signal: AbortSignal) => void
    const descendantStarted = new Promise<AbortSignal>((resolve) => {
      reportDescendantStarted = resolve
    })
    const api = await buildApi({}, [node('child-a')], {
      open: async (id, _access, options) => {
        if (id === sid('session-root')) return readHandle(log('session-root'))
        const signal = options?.signal
        if (signal === undefined) throw new Error('missing descendant signal')
        reportDescendantStarted(signal)
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () => {
            reject(signal.reason as Error)
          }, { once: true })
        })
      },
    })
    const response = await api.downloads.sessionLog(
      { sessionId: sid('session-root'), includeDescendants: true },
      new AbortController().signal,
    )
    const reader = response.body?.getReader()
    if (reader === undefined) throw new Error('missing response body')
    const descendantSignal = await descendantStarted
    await reader.cancel()
    expect(descendantSignal.reason).toEqual(new Error('session log export stream cancelled'))
  })

  it('normalizes a non-Error descendant failure before erroring the stream', async () => {
    const api = await buildApi({}, [node('child-a')], {
      open: async (id) => {
        if (id === sid('session-root')) return readHandle(log('session-root'))
        throw 'descendant read failed'
      },
    })
    const response = await api.downloads.sessionLog(
      { sessionId: sid('session-root'), includeDescendants: true },
      new AbortController().signal,
    )
    await expect(response.arrayBuffer()).rejects.toEqual(new Error('descendant read failed'))
  })

  it('includes media objects referenced by the root log under media/<id>.<ext>', async () => {
    const stored = log('session-root', undefined, [imageEvent('img-1')])
    const api = await buildApi({ 'session-root': stored })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    expect(response.status).toBe(200)
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files).sort()).toEqual(['media/img-1.png', exportLogName].sort())
    expect(files['media/img-1.png']).toEqual(storedImage('img-1').data)
  })

  it('streams generic files under their content-addressed archive paths', async () => {
    const digest = 'a'.repeat(64)
    const id = `sha256:${digest}`
    const fallbackDigest = 'c'.repeat(64)
    const fallbackId = `sha256:${fallbackDigest}`
    const root = log('session-root', undefined, [
      fileEvent(id, 'notes.txt', 5),
      fileEvent(fallbackId, '.', 5, SessionSeq(2)),
    ])
    const reads: Array<{ ref: FileAttachmentRef; signal: AbortSignal | undefined }> = []
    const api = await buildApi({ 'session-root': root }, [], {
      readFileStream: (ref, signal) => (async function* (): AsyncIterable<Uint8Array> {
        reads.push({ ref, signal })
        yield new Uint8Array()
        yield Uint8Array.of(1, 2)
        yield Uint8Array.of(3, 4, 5)
      })(),
    })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    const files = unzipSync(await responseBytes(response))
    expect(files[`files/aa/${digest}/notes.txt`]).toEqual(Uint8Array.of(1, 2, 3, 4, 5))
    expect(files[`files/cc/${fallbackDigest}/file`]).toEqual(Uint8Array.of(1, 2, 3, 4, 5))
    expect(reads).toHaveLength(2)
    expect(reads[0]?.ref).toMatchObject({ attachmentId: id, name: 'notes.txt', bytes: 5 })
    expect(reads[0]?.signal).toBeInstanceOf(AbortSignal)
  })

  it('fails the whole export when a referenced file stream fails', async () => {
    const digest = 'b'.repeat(64)
    const id = `sha256:${digest}`
    const root = log('session-root', undefined, [fileEvent(id)])
    const api = await buildApi({ 'session-root': root }, [], {
      readFileStream: () => (async function* (): AsyncIterable<Uint8Array> {
        yield Uint8Array.of(1)
        throw new Error('file bytes missing')
      })(),
    })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    await expect(response.arrayBuffer()).rejects.toThrow('file bytes missing')
  })

  it('fails the export when the first file chunk reports a real failure', async () => {
    const digest = 'f'.repeat(64)
    const id = `sha256:${digest}`
    const root = log('session-root', undefined, [fileEvent(id)])
    const api = await buildApi({ 'session-root': root }, [], {
      readFileStream: () => (async function* (): AsyncIterable<Uint8Array> {
        throw new AttachmentError('Stored file attachment failed integrity verification.', 'ATTACHMENT_CORRUPT')
      })(),
    })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    await expect(response.arrayBuffer()).rejects.toThrow('Stored file attachment failed integrity verification.')
  })

  it('exports an empty file whose stream ends before its first chunk', async () => {
    const digest = '1'.repeat(64)
    const id = `sha256:${digest}`
    const root = log('session-root', undefined, [fileEvent(id, 'empty.txt', 0)])
    const api = await buildApi({ 'session-root': root }, [], {
      readFileStream: () => (async function* (): AsyncIterable<Uint8Array> {})(),
    })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    const files = unzipSync(await responseBytes(response))
    expect(files[`files/11/${digest}/empty.txt`]).toEqual(new Uint8Array())
  })

  it('keeps the export and reports a reference the store rejects as invalid', async () => {
    const digest = '9'.repeat(64)
    const id = `sha256:${digest}`
    const root = log('session-root', undefined, [fileEvent(id, 'bad?name.pdf', 5)])
    const api = await buildApi({ 'session-root': root }, [], {
      readFileStream: () => (async function* (): AsyncIterable<Uint8Array> {
        throw new AttachmentError('File attachment reference is invalid.', 'INVALID_ATTACHMENT_REF')
      })(),
    })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files).sort()).toEqual(['attachments-missing.txt', exportLogName].sort())
    expect(strFromU8(files['attachments-missing.txt']!)).toContain('File attachment reference is invalid.')
  })

  it('closes the file stream when the consumer stops before its last chunk', async () => {
    const digest = '8'.repeat(64)
    const id = `sha256:${digest}`
    const root = log('session-root', undefined, [fileEvent(id)])
    let closed = false
    const deps = {
      sessionPersistence: { open: async () => readHandle(root) },
      attachments: {
        readFileStream: () => ({
          [Symbol.asyncIterator]: () => ({
            next: () => Promise.resolve({ done: false as const, value: new Uint8Array([1, 2, 3]) }),
            return: () => { closed = true; return Promise.resolve({ done: true as const, value: undefined }) },
          }),
        }),
      },
      sessions: undefined,
    } as never
    const entries = SessionLogExport.sessionLogZipEntries(
      deps, logText(root), header('session-root').id, false,
    )
    const first = await entries.next()
    expect(first.done).toBe(false)
    const second = await entries.next()
    expect(second.done).toBe(false)
    expect(closed).toBe(false)
    await entries.return(undefined)
    expect(closed).toBe(true)
  })

  it('keeps the export and reports a file whose stored object is gone', async () => {
    const digest = 'd'.repeat(64)
    const id = `sha256:${digest}`
    const root = log('session-root', undefined, [fileEvent(id, 'gone.pdf', 5)])
    const api = await buildApi({ 'session-root': root }, [], {
      readFileStream: () => (async function* (): AsyncIterable<Uint8Array> {
        throw new AttachmentError('File attachment object is missing.', 'ATTACHMENT_NOT_FOUND')
      })(),
    })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files).sort()).toEqual(['attachments-missing.txt', exportLogName].sort())
    expect(strFromU8(files['attachments-missing.txt']!))
      .toBe(`files/dd/${digest}/gone.pdf\tFile attachment object is missing.\n`)
  })

  it('keeps the export and reports an image whose stored object is gone', async () => {
    const stored = log('session-root', undefined, [imageEvent(`sha256:${'e'.repeat(64)}`)])
    const api = await buildApi({ 'session-root': stored }, [], {
      attachments: () => Promise.reject(new AttachmentError('Attachment object is missing.', 'ATTACHMENT_NOT_FOUND')),
    })
    const response = await toFetchHandler(api).fetch(new Request('http://host/api/session.export?sessionId=session-root'))
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files).sort()).toEqual(['attachments-missing.txt', exportLogName].sort())
    expect(strFromU8(files['attachments-missing.txt']!))
      .toMatch(/^media\/\S+\tAttachment object is missing\.\n$/)
  })

  it.each([
    ['system/message', 'message'], ['developer/message', 'message'], ['tool/result', 'message'], ['team/message/queued', 'message'],
    ['tool/ptc-dispatch', 'content'],
    ['compaction/summary', 'summary'], ['compaction/summary', 'rawOutput'],
  ] as const)('exports attachments from the declared %s %s content', async (type, field) => {
    const content = [{ type: 'image', attachment: { attachmentId: 'declared-image', mediaType: 'image/png', bytes: 4, width: 2, height: 2 } }]
    const message = type === 'tool/result'
      ? { role: 'tool', toolCallId: 'declared-call', source: { kind: 'tool', callId: 'declared-call' }, content }
      : { content }
    const data = field === 'message' ? { message } : { [field]: content }
    const stored = log('session-root', undefined, [{ type, seq: SessionSeq(1), time: 1000, data } as SessionEvent])
    const api = await buildApi({ 'session-root': stored })
    const response = await toFetchHandler(api).fetch(new Request('http://host/api/session.export?sessionId=session-root'))
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files).sort()).toEqual(['media/declared-image.png', exportLogName].sort())
    expect(new TextDecoder().decode(files[exportLogName])).toBe(logText(stored))
  })

  it('keeps malformed inbox entries opaque while exporting the complete log', async () => {
    for (const value of [undefined, null, {}, [null, 1, []]]) {
      const event = { type: 'agent/inbox/spliced', seq: SessionSeq(1), time: 1000, data: { inserted: value } } as SessionEvent
      const stored = log('session-root', undefined, [event])
      const readImage = vi.fn((ref: ImageAttachmentRef) => Promise.resolve(storedImage(String(ref.attachmentId), ref.mediaType)))
      const api = await buildApi({ 'session-root': stored }, [], { attachments: readImage })
      const response = await toFetchHandler(api).fetch(new Request('http://host/api/session.export?sessionId=session-root'))
      const files = unzipSync(await responseBytes(response))
      expect(Object.keys(files)).toEqual([exportLogName])
      expect(new TextDecoder().decode(files[exportLogName])).toBe(logText(stored))
      expect(readImage).not.toHaveBeenCalled()
    }
  })

  it('keeps unrelated event fields and content-block extension fields out of attachment collection', async () => {
    const content = [{ type: 'image', attachment: { attachmentId: 'not-an-occurrence', mediaType: 'image/png', bytes: 4, width: 2, height: 2 } }]
    const event = { type: 'user/message', seq: SessionSeq(1), time: 1000, surfaceOp: 'append', data: {
      id: 'metadata' as UserMessage['id'], role: 'user', source: { kind: 'user' },
      content: [{ type: 'text', text: 'no image', content }, { type: 'plugin:vendor', data: { content }, content }],
      message: { content }, inserted: [{ content }],
      stream: [{ type: 'chunk', chunk: { type: 'block-end', block: content[0] } }],
    } } as SessionEvent
    const stored = log('session-root', undefined, [event])
    const readImage = vi.fn((ref: ImageAttachmentRef) => Promise.resolve(storedImage(String(ref.attachmentId), ref.mediaType)))
    const api = await buildApi({ 'session-root': stored }, [], { attachments: readImage })
    const response = await toFetchHandler(api).fetch(new Request('http://host/api/session.export?sessionId=session-root'))
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files)).toEqual([exportLogName])
    expect(new TextDecoder().decode(files[exportLogName])).toBe(logText(stored))
    expect(readImage).not.toHaveBeenCalled()
  })

  it.each(['external/image-record', 'session/title-llm-request'])('exports %s without reading attachments from its opaque payload', async (type) => {
    const image = { type: 'image', attachment: { attachmentId: 'opaque-image', mediaType: 'image/png', bytes: 4, width: 2, height: 2 } }
    const file = { type: 'file', attachment: { attachmentId: `sha256:${'e'.repeat(64)}`, name: 'opaque.txt', bytes: 5 } }
    const content = [image, file]
    const opaque = { type, seq: SessionSeq(1), time: 1000, ignorable: true, data: {
      content, message: { content }, inserted: [{ content }], messages: [{ content }],
      stream: [{ type: 'chunk', time: 1000, chunk: { type: 'block-end', index: 0, block: content[0] } }],
    } } as SessionEvent
    const stored = log('session-root', undefined, [opaque])
    const readImage = vi.fn((ref: ImageAttachmentRef) => Promise.resolve(storedImage(String(ref.attachmentId), ref.mediaType)))
    const readFileStream = vi.fn(async function* (_ref: FileAttachmentRef) { yield new Uint8Array([1]) })
    const api = await buildApi({ 'session-root': stored }, [], { attachments: readImage, readFileStream })
    const response = await toFetchHandler(api).fetch(new Request('http://host/api/session.export?sessionId=session-root'))
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files)).toEqual([exportLogName])
    expect(new TextDecoder().decode(files[exportLogName])).toBe(logText(stored))
    expect(readImage).not.toHaveBeenCalled()
    expect(readFileStream).not.toHaveBeenCalled()
  })

  it('collects media referenced by a flat tool-role result', async () => {
    const callId = 'call' as ToolResultMessage['toolCallId']
    const result: SessionEvent<'tool/result'> = {
      type: 'tool/result', seq: SessionSeq(2), time: 2000, surfaceOp: 'append',
      data: { turn: 1, step: 1, message: {
        id: 'tool-result-message' as ToolResultMessage['id'], role: 'tool', toolCallId: callId, source: { kind: 'tool', callId },
        content: [{ type: 'image', attachment: storedImage('tool-image', 'image/webp').ref }],
      } },
    }
    const api = await buildApi({ 'session-root': log('session-root', undefined, [result]) })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files).sort()).toEqual(['media/tool-image.webp', exportLogName].sort())
  })

  it('scans wrapped, inserted, and embedded-stream carriers plus non-object content items', async () => {
    const block = (id: string, mediaType: string): unknown =>
      ({ type: 'image', attachment: { attachmentId: id, mediaType, bytes: 4, width: 2, height: 2 } })
    const wrapped = {
      type: 'assistant/message', seq: SessionSeq(2), time: 2000,
      data: { message: { role: 'assistant', content: ['noise', block('wrapped-1', 'image/jpeg')] } },
    } as unknown as SessionEvent
    const inserted = {
      type: 'agent/inbox/spliced', seq: SessionSeq(3), time: 3000,
      data: { target: 'next-turn', start: 0, inserted: [null, 1, [], { content: [] }, {
        id: 'inserted-message' as UserMessage['id'], role: 'user', source: { kind: 'user' }, content: [block('inserted-1', 'image/gif')],
      }] },
    } as SessionEvent
    const attempt = {
      type: 'assistant/attempt', seq: SessionSeq(4), time: 4000,
      data: {
        stream: [
          { type: 'text-chunks', time0: 3999, index: 0, dt: [], texts: ['ignored'] },
          { type: 'chunk', time: 4000, chunk: { type: 'finish', reason: { kind: 'stop' } } },
          {
            type: 'chunk', time: 4000,
            chunk: { type: 'block-end', block: block('stream-1', 'image/png') },
          },
        ],
      },
    } as unknown as SessionEvent
    const api = await buildApi({ 'session-root': log('session-root', undefined, [wrapped, inserted, attempt]) })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files).sort()).toEqual([
      'media/inserted-1.gif',
      'media/stream-1.png',
      'media/wrapped-1.jpg',
      exportLogName,
    ])
  })

  it('deduplicates one media object referenced by several included logs', async () => {
    const root = log('session-root', undefined, [imageEvent('shared-img')])
    const child = log('child-a', sid('session-root'), [imageEvent('shared-img')])
    const api = await buildApi({ 'session-root': root, 'child-a': child }, [node('child-a')])
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true'),
    )
    const files = unzipSync(await responseBytes(response))
    expect(files['media/shared-img.png']).toEqual(storedImage('shared-img').data)
    expect(Object.keys(files).filter(name => name.startsWith('media/'))).toEqual(['media/shared-img.png'])
  })

  it('includes descendant media only when descendants are requested', async () => {
    const child = log('child-a', sid('session-root'), [imageEvent('child-img')])
    const api = await buildApi({ 'session-root': log('session-root'), 'child-a': child }, [node('child-a')])
    const without = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    expect(Object.keys(unzipSync(await responseBytes(without)))).toEqual([exportLogName])
    const withDescendants = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true'),
    )
    expect(Object.keys(unzipSync(await responseBytes(withDescendants))).sort()).toEqual([
      'media/child-img.png',
      exportLogName,
      subagentLogName('child-a'),
    ])
  })

  it('fails the whole export when a referenced image cannot be read', async () => {
    const stored = log('session-root', undefined, [imageEvent('gone-img')])
    const api = await buildApi({ 'session-root': stored }, [], {
      attachments: async () => { throw new Error('attachment bytes missing') },
    })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    expect(response.status).toBe(200)
    await expect(response.arrayBuffer()).rejects.toThrow('attachment bytes missing')
  })

  it('answers 500 when the deployment mounts no attachments service', async () => {
    const api = await buildApi({ 'session-root': log('session-root') }, [], { attachments: false })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root'),
    )
    expect(response.status).toBe(500)
    expect(await response.text()).toContain('attachments')
  })
})

describe('brief export mode', () => {
  const userTextEvent: SessionEvent = {
    type: 'user/message', seq: SessionSeq(1), time: 1000, surfaceOp: 'append',
    data: createUserMessage({ content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' } }),
  }

  /** One assistant/message whose settled blocks and embedded stream carry reasoning and tool calls. */
  function assistantEvent(blocks: readonly ContentBlock[], seq = SessionSeq(2)): SessionEvent {
    return {
      type: 'assistant/message', seq, time: 1001, surfaceOp: 'append',
      data: {
        turn: 1, step: 1,
        message: createAssistantMessage({ content: blocks, source: { provider: 'mock', model: 'mock' } }),
        stream: [
          { type: 'reasoning-chunks', time0: 0, index: 0, dt: [1], texts: ['hidden reasoning'] },
          { type: 'tool-call-chunks', time0: 1, index: 1, dt: [1], id: brandString<ToolCallId>('call-1'), name: 'bash', args: ['{"command":"ls"}'] },
        ],
      },
    }
  }

  const toolCallEvent: SessionEvent = {
    type: 'tool/call', seq: SessionSeq(3), time: 1002,
    data: { turn: 1, step: 1, callId: brandString<ToolCallId>('call-1'), name: 'bash', arguments: '{"command":"ls"}' },
  }

  const toolResultEvent: SessionEvent = {
    type: 'tool/result', seq: SessionSeq(4), time: 1003, surfaceOp: 'append',
    data: {
      turn: 1, step: 1,
      message: createToolResultMessage({ callId: brandString<ToolCallId>('call-1'), content: [{ type: 'text', text: 'file list' }], isError: false }),
    },
  }

  const mixedEvents: readonly SessionEvent[] = [
    turnStart,
    userTextEvent,
    assistantEvent([
      { type: 'reasoning', text: 'hidden reasoning' },
      { type: 'tool-call', id: brandString<ToolCallId>('call-1'), name: 'bash', arguments: '{"command":"ls"}' },
      { type: 'text', text: 'visible reply' },
    ]),
    toolCallEvent,
    toolResultEvent,
    assistantEvent([{ type: 'tool-call', id: brandString<ToolCallId>('call-2'), name: 'bash', arguments: '{}' }], SessionSeq(5)),
    { type: 'turn/end', seq: SessionSeq(6), time: 1004, data: { turn: 1, reason: { kind: 'completed' } } },
  ]

  /** The canonical header line the full export writes for the fixture root log. */
  const rootHeaderLine = JSON.stringify({
    type: 'session', version: SESSION_FORMAT_VERSION, id: sid('session-root'), createdAt: 1000,
    cwd: '/proj', isSeeded: false, delegationDepth: 0,
  })

  it('keeps the header unchanged, adds one exportMode marker line, and filters to user and assistant text', () => {
    const stored = log('session-root', undefined, mixedEvents)
    const text = SessionLogExport.serializeSessionLog(stored.header, stored.events, 'brief')
    const lines = text.split('\n')
    expect(lines[0]).toBe(rootHeaderLine)
    expect(lines[1]).toBe('{"exportMode":"brief"}')
    const events = lines.slice(2).filter(line => line !== '').map(line => JSON.parse(line) as { type: string })
    expect(events.map(event => event.type)).toEqual(['user/message', 'assistant/message'])
    expect(text).not.toContain('reasoning')
    expect(text).not.toContain('tool-call')
    expect(text).not.toContain('tool/call')
    expect(text).not.toContain('tool/result')
    expect(text).not.toContain('hidden reasoning')
    expect(text).not.toContain('turn/start')
    expect(text.endsWith('\n')).toBe(true)
  })

  it('keeps the settled assistant text, empties the provider stream, and preserves the surface marker', () => {
    const stored = log('session-root', undefined, mixedEvents)
    const text = SessionLogExport.serializeSessionLog(stored.header, stored.events, 'brief')
    const assistant = text.split('\n').slice(2).filter(line => line !== '').map(line => JSON.parse(line) as {
      type: string
      surfaceOp?: string
      data?: { message?: { content?: unknown[] }; stream?: unknown[] }
    }).find(event => event.type === 'assistant/message')
    expect(assistant?.data?.message?.content).toEqual([{ type: 'text', text: 'visible reply' }])
    expect(assistant?.data?.stream).toEqual([])
    expect(assistant?.surfaceOp).toBe('append')
  })

  it('strips the provider replay state from brief assistant sources and keeps it in full', () => {
    const replayState = {
      stopReason: 'stop',
      blocks: [{ type: 'reasoning', thinkingSignature: '{"summary":[{"type":"summary_text","text":"hidden thinking summary"}],"id":"rs_replay"}' }],
    }
    const withReplay: SessionEvent = {
      type: 'assistant/message', seq: SessionSeq(2), time: 1001, surfaceOp: 'append',
      data: {
        turn: 1, step: 1,
        message: createAssistantMessage({ content: [{ type: 'text', text: 'visible reply' }], source: { provider: 'mock', model: 'mock', replayState } }),
        stream: [],
      },
    }
    const events: readonly SessionEvent[] = [userTextEvent, withReplay]
    const before = structuredClone(events)
    const brief = SessionLogExport.briefSessionEvents(events)
    const assistant = brief[1]
    if (assistant?.type !== 'assistant/message') throw new Error('expected the assistant message to survive')
    expect(assistant.data.message.source).toEqual({ kind: 'model', provider: 'mock', model: 'mock' })
    const stored = log('session-root', undefined, events)
    const text = SessionLogExport.serializeSessionLog(stored.header, stored.events, 'brief')
    expect(text).not.toContain('replayState')
    expect(text).not.toContain('thinkingSignature')
    expect(text).not.toContain('hidden thinking summary')
    expect(SessionLogExport.serializeSessionLog(stored.header, stored.events, 'full')).toBe(logText(stored))
    expect(events).toEqual(before)
  })

  it('keeps full and omitted modes byte-identical to the original serialization', () => {
    const stored = log('session-root', undefined, mixedEvents)
    expect(SessionLogExport.serializeSessionLog(stored.header, stored.events, 'full')).toBe(logText(stored))
    expect(SessionLogExport.serializeSessionLog(stored.header, stored.events)).toBe(logText(stored))
  })

  it('drops assistant messages left without content and never mutates the input events', () => {
    const events: readonly SessionEvent[] = [
      assistantEvent([{ type: 'reasoning', text: 'only thinking' }]),
      userTextEvent,
      assistantEvent([]),
    ]
    const before = structuredClone(events)
    expect(SessionLogExport.briefSessionEvents(events)).toEqual([userTextEvent])
    expect(events).toEqual(before)
  })

  it('keeps user messages verbatim and assistant image and file references', () => {
    const image: ContentBlock = { type: 'image', attachment: { attachmentId: brandString<AttachmentId>('assistant-img'), mediaType: 'image/png', bytes: 4, width: 2, height: 2 } }
    const file: ContentBlock = { type: 'file', attachment: { attachmentId: brandString<AttachmentId>('assistant-file'), name: 'out.txt', bytes: 5 } }
    const events: readonly SessionEvent[] = [
      imageEvent('user-img'),
      assistantEvent([image, file, { type: 'text', text: 'look' }]),
    ]
    const brief = SessionLogExport.briefSessionEvents(events)
    expect(brief[0]).toBe(events[0])
    const assistant = brief[1]
    if (assistant?.type !== 'assistant/message') throw new Error('expected the assistant message to survive')
    expect(assistant.data.message.content).toEqual([image, file, { type: 'text', text: 'look' }])
    expect(assistant.data.stream).toEqual([])
  })

  it('filters root and descendant logs, marks each log, and keeps only referenced media', async () => {
    const toolResultImage: SessionEvent = {
      type: 'tool/result', seq: SessionSeq(5), time: 1004, surfaceOp: 'append',
      data: {
        turn: 1, step: 1,
        message: createToolResultMessage({
          callId: brandString<ToolCallId>('call-1'),
          content: [{ type: 'image', attachment: { attachmentId: brandString<AttachmentId>('tool-img'), mediaType: 'image/png', bytes: 4, width: 2, height: 2 } }],
          isError: false,
        }),
      },
    }
    const root = log('session-root', undefined, [
      turnStart, userTextEvent, imageEvent('user-img'),
      assistantEvent([{ type: 'reasoning', text: 'hidden reasoning' }, { type: 'text', text: 'visible reply' }]),
      toolCallEvent, toolResultImage,
    ])
    const child = log('child-a', sid('session-root'), [
      turnStart, userTextEvent,
      assistantEvent([{ type: 'tool-call', id: brandString<ToolCallId>('call-1'), name: 'bash', arguments: '{}' }, { type: 'text', text: 'child reply' }]),
      toolResultEvent,
    ])
    const api = await buildApi({ 'session-root': root, 'child-a': child }, [node('child-a')])
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true&mode=brief'),
    )
    expect(response.status).toBe(200)
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files)).toEqual([exportLogName, subagentLogName('child-a'), 'media/user-img.png'])
    for (const name of [exportLogName, subagentLogName('child-a')]) {
      const text = strFromU8(files[name] as Uint8Array)
      const lines = text.split('\n')
      expect(lines[1]).toBe('{"exportMode":"brief"}')
      expect(text).not.toContain('reasoning')
      expect(text).not.toContain('tool-call')
      expect(text).not.toContain('tool/call')
      expect(text).not.toContain('tool/result')
      const events = lines.slice(2).filter(line => line !== '').map(line => JSON.parse(line) as { type: string })
      expect(events.every(event => event.type === 'user/message' || event.type === 'assistant/message')).toBe(true)
    }
    expect(strFromU8(files[exportLogName] as Uint8Array)).toContain('visible reply')
    expect(strFromU8(files[subagentLogName('child-a')] as Uint8Array)).toContain('child reply')
    expect(files['media/user-img.png']).toEqual(storedImage('user-img').data)

    const head = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true&mode=brief', { method: 'HEAD' }),
    )
    expect(head.status).toBe(200)
    expect(head.body).toBeNull()
  })

  it('defaults an omitted mode to the unchanged full export', async () => {
    const stored = log('session-root', undefined, mixedEvents)
    const api = await buildApi({ 'session-root': stored })
    const omitted = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true'),
    )
    const explicit = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true&mode=full'),
    )
    const omittedFiles = unzipSync(await responseBytes(omitted))
    const explicitFiles = unzipSync(await responseBytes(explicit))
    // ZIP entry timestamps embed the wall clock, so compare the unpacked artifact bytes.
    expect(Object.keys(omittedFiles)).toEqual(Object.keys(explicitFiles))
    expect(strFromU8(omittedFiles[exportLogName] as Uint8Array)).toBe(logText(stored))
    expect(strFromU8(explicitFiles[exportLogName] as Uint8Array)).toBe(logText(stored))
  })

  it('answers 400 for a mode value other than full or brief', async () => {
    const api = await buildApi({ 'session-root': log('session-root') })
    for (const mode of ['BRIEF', 'partial', '']) {
      const response = await toFetchHandler(api).fetch(
        new Request(`http://host/api/session.export?sessionId=session-root&mode=${mode}`),
      )
      expect(response.status).toBe(400)
    }
  })
})

describe('brief export retains coordination, plan, and schedule categories', () => {
  const userText: SessionEvent = {
    type: 'user/message', seq: SessionSeq(1), time: 1000, surfaceOp: 'append',
    data: createUserMessage({ content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' } }),
  }

  /** One assistant/message with a reasoning block, a tool-call block, and visible text. */
  function assistantText(seq = SessionSeq(2)): SessionEvent {
    return {
      type: 'assistant/message', seq, time: 1001, surfaceOp: 'append',
      data: {
        turn: 1, step: 1,
        message: createAssistantMessage({
          content: [
            { type: 'reasoning', text: 'hidden reasoning' },
            { type: 'tool-call', id: brandString<ToolCallId>('call-1'), name: 'bash', arguments: '{"command":"ls"}' },
            { type: 'text', text: 'visible reply' },
          ],
          source: { provider: 'mock', model: 'mock' },
        }),
        stream: [{ type: 'reasoning-chunks', time0: 0, index: 0, dt: [1], texts: ['hidden reasoning'] }],
      },
    }
  }

  /** One agent-message relay user/message (parent-child coordination text). */
  function relayMessage(seq: number, sender: string, text: string): SessionEvent {
    return {
      type: 'user/message', seq: SessionSeq(seq), time: 2000 + seq, surfaceOp: 'append',
      data: {
        id: `relay-${seq}`, role: 'user',
        source: { kind: 'agent-message', form: 'relay', senderSessionId: sid(sender) },
        content: [{ type: 'text', text: `Agent worker sent a message: ${text}` }],
      },
    } as unknown as SessionEvent
  }

  /** One subagent settlement notice user/message (finish/failed lifecycle). */
  function settledMessage(seq: number, child: string, stopReason: string): SessionEvent {
    return {
      type: 'user/message', seq: SessionSeq(seq), time: 2000 + seq, surfaceOp: 'append',
      data: {
        id: `settled-${seq}`, role: 'user',
        source: { kind: 'subagent-settled', form: 'notice', summary: `Background subagent worker ${stopReason}.`, stopReason, senderSessionId: sid(child) },
        content: [{ type: 'text', text: `Background subagent worker ${stopReason}.` }],
      },
    } as unknown as SessionEvent
  }

  /** One agent/inbox/spliced semantic event carrying coordination text and an optional image. */
  function inboxSplice(seq: number, text: string, imageId?: string): SessionEvent {
    const content: unknown[] = [{ type: 'text', text }]
    if (imageId !== undefined) content.push({ type: 'image', attachment: { attachmentId: imageId, mediaType: 'image/png', bytes: 4, width: 2, height: 2 } })
    return {
      type: 'agent/inbox/spliced', seq: SessionSeq(seq), time: 2000 + seq,
      data: { target: 'next-turn', start: 0, inserted: [{ id: `inbox-${seq}`, role: 'user', source: { kind: 'user' }, content }] },
    } as unknown as SessionEvent
  }

  /** One historical schedule/change event. */
  function scheduleChange(seq: number): SessionEvent {
    return {
      type: 'schedule/change', seq: SessionSeq(seq), time: 2000 + seq,
      data: { version: 1, operation: 'create', schedule: { id: 'sched-1', kind: 'at', title: 'Reminder', prompt: 'do the thing', scheduledAt: '2026-12-11T00:00:00.000Z' } },
    } as unknown as SessionEvent
  }

  /** One task record for a Timeline tree snapshot. */
  function task(id: string, status: string, done: [number, number], parent: string | null = null, note = ''): unknown {
    return { id, parent, title: `Task ${id}`, description: '', status, done, timeShare: 1, remaining: null, mode: 'serial', note, details: 'internal details /nas/kb/index/path', priority: null, createdAt: 1000, updatedAt: 1000, history: [] }
  }

  /** One ignorable plugin:timeline/tree record carrying a full tree snapshot. */
  function timelineTree(sessionId: string, treeId: string, tasks: unknown[], seq: number): SessionEvent {
    return {
      type: 'plugin:timeline/tree', ignorable: true, seq: SessionSeq(seq), time: 2000 + seq,
      data: { version: 1, sessionId, callId: `call-${seq}`, tree: { id: treeId, title: 'Goal', description: '', tasks, createdAt: 1000 } },
    } as unknown as SessionEvent
  }

  /** One ignorable plugin:timeline/request record whose captured model request carries reasoning. */
  function timelineRequest(sessionId: string, seq: number): SessionEvent {
    return {
      type: 'plugin:timeline/request', ignorable: true, seq: SessionSeq(seq), time: 2000 + seq,
      data: {
        version: 1, sessionId, id: 'report-1', contextSeq: 5, prefixLength: 3,
        request: { messages: [{ role: 'user', content: [{ type: 'reasoning', text: 'hidden report reasoning' }] }], tools: [{ name: 'bash' }] },
      },
    } as unknown as SessionEvent
  }

  /** One ignorable plugin:timeline/annotation record. */
  function timelineAnnotation(sessionId: string, seq: number): SessionEvent {
    return {
      type: 'plugin:timeline/annotation', ignorable: true, seq: SessionSeq(seq), time: 2000 + seq,
      data: { version: 1, sessionId, annotation: { id: 'note-1', target: { kind: 'tree', tree: 'tree-1' }, text: 'user discussion', createdAt: 1000, reply: null } },
    } as unknown as SessionEvent
  }

  /** One ignorable plugin:timeline/remove record. */
  function timelineRemove(sessionId: string, treeId: string, seq: number): SessionEvent {
    return {
      type: 'plugin:timeline/remove', ignorable: true, seq: SessionSeq(seq), time: 2000 + seq,
      data: { version: 1, sessionId, treeId },
    } as unknown as SessionEvent
  }

  /** One send_message tool call and result; brief must omit both. */
  const sendMessageCall: SessionEvent = {
    type: 'tool/call', seq: SessionSeq(20), time: 3000,
    data: { turn: 1, step: 1, callId: brandString<ToolCallId>('call-sm'), name: 'send_message', arguments: '{"agent":"worker","message":"coordination payload"}' },
  }
  const sendMessageResult: SessionEvent = {
    type: 'tool/result', seq: SessionSeq(21), time: 3001, surfaceOp: 'append',
    data: { turn: 1, step: 1, message: createToolResultMessage({ callId: brandString<ToolCallId>('call-sm'), content: [{ type: 'text', text: 'delivered' }], isError: false }) },
  }
  /** One schedule_create tool call; brief must omit it. */
  const scheduleCreateCall: SessionEvent = {
    type: 'tool/call', seq: SessionSeq(22), time: 3002,
    data: { turn: 1, step: 1, callId: brandString<ToolCallId>('call-sc'), name: 'schedule_create', arguments: '{"title":"Reminder","prompt":"do the thing","rrule":"FREQ=DAILY"}' },
  }

  /** The full set of category-bearing events used by the serializer-level assertions. */
  const categoryEvents: readonly SessionEvent[] = [
    turnStart, userText, relayMessage(3, 'child-a', 'coordination text'),
    settledMessage(4, 'child-a', 'finished'), inboxSplice(5, 'inbox coordination'),
    scheduleChange(6), timelineTree('session-root', 'tree-1', [task('t1', 'done', [1, 1])], 7),
    timelineAnnotation('session-root', 8), timelineRequest('session-root', 9),
    assistantText(), sendMessageCall, sendMessageResult, scheduleCreateCall,
  ]

  it('keeps the five categories and strips reasoning and tool payloads from the brief log', () => {
    const stored = log('session-root', undefined, categoryEvents)
    const text = SessionLogExport.serializeSessionLog(stored.header, stored.events, 'brief')
    for (const type of ['agent/inbox/spliced', 'schedule/change', 'plugin:timeline/tree', 'plugin:timeline/annotation', 'plugin:timeline/request']) {
      expect(text).toContain(type)
    }
    expect(text).toContain('Agent worker sent a message: coordination text')
    expect(text).toContain('Background subagent worker finished.')
    expect(text).toContain('inbox coordination')
    expect(text).toContain('visible reply')
    // Reasoning, replay/stream carriers, and tool payloads never reach a brief log.
    expect(text).not.toContain('reasoning')
    expect(text).not.toContain('hidden report reasoning')
    expect(text).not.toContain('tool/call')
    expect(text).not.toContain('tool/result')
    expect(text).not.toContain('send_message')
    expect(text).not.toContain('schedule_create')
    expect(text).not.toContain('coordination payload')
    // The report-request record keeps its identity but loses the captured model request.
    const requestLine = text.split('\n').find(line => line.includes('"plugin:timeline/request"'))
    expect(requestLine).toBeDefined()
    const request = JSON.parse(requestLine as string) as { data: { id?: string; contextSeq?: number; request?: unknown } }
    expect(request.data.id).toBe('report-1')
    expect(request.data.contextSeq).toBe(5)
    expect(request.data.request).toBeUndefined()
  })

  it('keeps the full export byte-identical, including the captured report request and tool calls', () => {
    const stored = log('session-root', undefined, categoryEvents)
    const full = SessionLogExport.serializeSessionLog(stored.header, stored.events, 'full')
    expect(full).toBe(logText(stored))
    expect(full).toContain('hidden report reasoning')
    expect(full).toContain('send_message')
    expect(full).toContain('schedule_create')
    expect(full).not.toContain('exportMode')
  })

  it('emits terminal timeline and involved schedule summaries in the brief ZIP only', async () => {
    const root = log('session-root', undefined, [
      userText, timelineTree('session-root', 'tree-1', [task('t1', 'active', [0, 1], null, 'working')], 7),
      timelineRequest('session-root', 9), inboxSplice(5, 'inbox coordination', 'inbox-img'),
    ])
    const child = log('child-a', sid('session-root'), [
      userText, timelineTree('child-a', 'tree-c', [task('c1', 'done', [1, 1])], 7),
    ])
    const catalog = [
      { id: 'sched-own', title: 'Own task', prompt: 'do own', kind: 'rrule', status: 'active', scheduledAt: '2026-12-12T00:00:00.000Z', rrule: 'DTSTART:20261211T000000Z\nRRULE:FREQ=DAILY', target: { kind: 'session', sessionId: 'session-root' }, involvedSessionIds: ['session-root'] },
      { id: 'sched-other', title: 'Other task', prompt: 'do other', kind: 'at', status: 'active', scheduledAt: '2026-12-12T00:00:00.000Z', target: { kind: 'session', sessionId: 'unrelated' }, involvedSessionIds: ['unrelated'] },
    ]
    const api = await buildApi({ 'session-root': root, 'child-a': child }, [node('child-a')], {
      schedule: { catalog: async () => catalog },
    })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true&mode=brief'),
    )
    expect(response.status).toBe(200)
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files).sort()).toEqual([
      exportLogName, subagentLogName('child-a'), 'media/inbox-img.png', 'schedule-tasks.json', 'timeline-summary.json',
    ].sort())
    const trees = JSON.parse(strFromU8(files['timeline-summary.json'] as Uint8Array)) as Array<{ sessionId: string; id: string; tasks: Array<{ id: string; status: string; note: string; progress: number }> }>
    expect(trees.map(tree => tree.sessionId).sort()).toEqual(['child-a', 'session-root'])
    const rootTree = trees.find(tree => tree.sessionId === 'session-root')
    expect(rootTree?.tasks[0]).toMatchObject({ id: 't1', status: 'active', note: 'working', progress: 0 })
    // Internal bookkeeping (details with index paths, call ids) never enters the summary.
    expect(strFromU8(files['timeline-summary.json'] as Uint8Array)).not.toContain('/nas/kb/index')
    expect(strFromU8(files['timeline-summary.json'] as Uint8Array)).not.toContain('callId')
    const tasks = JSON.parse(strFromU8(files['schedule-tasks.json'] as Uint8Array)) as Array<{ id: string; title: string; active: boolean; rrule: string | null; prompt: string }>
    expect(tasks.map(task => task.id)).toEqual(['sched-own'])
    expect(tasks[0]).toMatchObject({ title: 'Own task', active: true, prompt: 'do own' })
    expect(tasks[0]?.rrule).toContain('RRULE:FREQ=DAILY')
    // The captured report request payload stays out of the brief root log.
    expect(strFromU8(files[exportLogName] as Uint8Array)).not.toContain('hidden report reasoning')

    const full = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true&mode=full'),
    )
    const fullFiles = unzipSync(await responseBytes(full))
    expect(Object.keys(fullFiles)).not.toContain('timeline-summary.json')
    expect(Object.keys(fullFiles)).not.toContain('schedule-tasks.json')
  })

  it('omits the schedule summary when no schedule service is mounted and the timeline summary when no trees exist', async () => {
    const api = await buildApi({ 'session-root': log('session-root', undefined, [userText, assistantText()]) })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&mode=brief'),
    )
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files)).toEqual([exportLogName])
  })

  it('recursively brief-filters descendants and closes attachment references over retained events only', async () => {
    const toolOnlyImage: SessionEvent = {
      type: 'tool/result', seq: SessionSeq(30), time: 4000, surfaceOp: 'append',
      data: { turn: 1, step: 1, message: createToolResultMessage({ callId: brandString<ToolCallId>('call-1'), content: [{ type: 'image', attachment: { attachmentId: brandString<AttachmentId>('tool-only-img'), mediaType: 'image/png', bytes: 4, width: 2, height: 2 } }], isError: false }) },
    }
    const root = log('session-root', undefined, [userText, inboxSplice(5, 'root inbox', 'root-img'), toolOnlyImage])
    const child = log('child-a', sid('session-root'), [userText, inboxSplice(5, 'child inbox', 'child-img'), timelineTree('child-a', 'tree-c', [task('c1', 'done', [1, 1])], 7)])
    const grandchild = log('grandchild-b', sid('child-a'), [userText, inboxSplice(5, 'grandchild inbox', 'grand-img'), timelineTree('grandchild-b', 'tree-g', [task('g1', 'active', [0, 1])], 7)])
    const api = await buildApi(
      { 'session-root': root, 'child-a': child, 'grandchild-b': grandchild },
      [node('child-a', node('grandchild-b'))],
    )
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&includeDescendants=true&mode=brief'),
    )
    const files = unzipSync(await responseBytes(response))
    expect(Object.keys(files).sort()).toEqual([
      exportLogName, subagentLogName('child-a'), subagentLogName('grandchild-b'),
      'media/root-img.png', 'media/child-img.png', 'media/grand-img.png', 'timeline-summary.json',
    ].sort())
    // The image named only by an omitted tool/result is not read.
    expect(Object.keys(files)).not.toContain('media/tool-only-img.png')
    for (const name of [exportLogName, subagentLogName('child-a'), subagentLogName('grandchild-b')]) {
      const text = strFromU8(files[name] as Uint8Array)
      expect(text.split('\n')[1]).toBe('{"exportMode":"brief"}')
      expect(text).not.toContain('tool/result')
      expect(text).toContain('agent/inbox/spliced')
    }
    const trees = JSON.parse(strFromU8(files['timeline-summary.json'] as Uint8Array)) as Array<{ sessionId: string }>
    expect(trees.map(tree => tree.sessionId).sort()).toEqual(['child-a', 'grandchild-b'])
  })

  it('folds the terminal tree state: last snapshot wins, remove deletes, and group progress derives from leaves', async () => {
    const root = log('session-root', undefined, [
      userText,
      timelineTree('session-root', 'tree-1', [task('t1', 'active', [0, 1])], 7),
      timelineTree('session-root', 'tree-1', [task('t1', 'done', [1, 1], null, 'finished')], 8),
      timelineTree('session-root', 'tree-gone', [task('x1', 'active', [0, 1])], 9),
      timelineRemove('session-root', 'tree-gone', 10),
      timelineTree('session-root', 'tree-group', [
        task('group', 'pending', [0, 1]),
        task('leaf-a', 'done', [1, 1], 'group'),
        task('leaf-b', 'active', [0, 1], 'group'),
      ], 11),
    ])
    const api = await buildApi({ 'session-root': root })
    const response = await toFetchHandler(api).fetch(
      new Request('http://host/api/session.export?sessionId=session-root&mode=brief'),
    )
    const files = unzipSync(await responseBytes(response))
    const trees = JSON.parse(strFromU8(files['timeline-summary.json'] as Uint8Array)) as Array<{ id: string; tasks: Array<{ id: string; status: string; note: string; progress: number }> }>
    expect(trees.map(tree => tree.id).sort()).toEqual(['tree-1', 'tree-group'])
    const tree1 = trees.find(tree => tree.id === 'tree-1')
    expect(tree1?.tasks[0]).toMatchObject({ id: 't1', status: 'done', note: 'finished', progress: 1 })
    const group = trees.find(tree => tree.id === 'tree-group')
    const groupTask = group?.tasks.find(task => task.id === 'group')
    expect(groupTask?.status).toBe('active')
    expect(groupTask?.progress).toBeCloseTo(0.5, 4)
  })
})
