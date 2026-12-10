import { describe, expect, it } from 'vitest'
import {
  bridgeProtocolVersion,
  omitPushHint,
  PUSH_EVENT_KINDS,
  readEnvelopeVersion,
  readPushHint,
} from '../src/index.ts'

describe('push event kinds', () => {
  it('pins the three finalized kinds', () => {
    expect([...PUSH_EVENT_KINDS]).toEqual(['approval-needed', 'turn-done', 'turn-failed'])
    expect(bridgeProtocolVersion).toBe(1)
  })

  it('accepts exactly the closed kind-only hint', () => {
    for (const kind of PUSH_EVENT_KINDS) expect(readPushHint({ kind })).toEqual({ kind })
  })

  it('rejects any field besides kind so no session content enters the push channel', () => {
    const kind = 'turn-done'
    expect(() => readPushHint({ kind, sessionId: 'session-1' })).toThrow()
    expect(() => readPushHint({ kind, title: 'a title' })).toThrow()
    expect(() => readPushHint({ kind, content: 'message text' })).toThrow()
    expect(() => readPushHint({ kind, data: { nested: true } })).toThrow()
    expect(() => readPushHint({ kind, v: 1 })).toThrow()
  })

  it('rejects unknown kinds, including the superseded design-draft names', () => {
    for (const kind of ['approval-required', 'completed', 'failed', 'turn-ended', '']) {
      expect(() => readPushHint({ kind })).toThrow()
    }
  })

  it('rejects non-object and missing-kind values', () => {
    for (const value of [null, undefined, 'turn-done', 1, [], { }, { kind: 1 }, { kind: null }]) {
      expect(() => readPushHint(value)).toThrow()
    }
  })
})

describe('blind forwarding projection', () => {
  it('removes the push hint and preserves every other field byte-identical', () => {
    const frame = { id: 'device-1:request-1', blob: 'OPAQUE-CIPHERTEXT', push: { kind: 'approval-needed' as const } }
    const forwarded = omitPushHint(frame)
    expect(forwarded).toEqual({ id: 'device-1:request-1', blob: 'OPAQUE-CIPHERTEXT' })
    expect(JSON.stringify(forwarded)).toBe(JSON.stringify({ id: frame.id, blob: frame.blob }))
    expect(frame.push).toEqual({ kind: 'approval-needed' })
  })

  it('keeps streaming outer fields untouched', () => {
    const frame = { id: 'device-1:request-2', stream: true, chunk: 'CIPHER-CHUNK', end: false, push: { kind: 'turn-failed' as const }, v: 1 }
    expect(omitPushHint(frame)).toEqual({ id: 'device-1:request-2', stream: true, chunk: 'CIPHER-CHUNK', end: false, v: 1 })
  })

  it('is a no-op copy for frames without a hint', () => {
    const frame = { id: 'device-1:request-3', blob: 'CIPHER' }
    const forwarded = omitPushHint(frame)
    expect(forwarded).toEqual(frame)
    expect(forwarded).not.toBe(frame)
  })
})

describe('envelope version', () => {
  it('accepts absence and positive integers', () => {
    expect(readEnvelopeVersion(undefined)).toBeUndefined()
    expect(readEnvelopeVersion(1)).toBe(1)
    expect(readEnvelopeVersion(2)).toBe(2)
  })

  it('rejects malformed versions', () => {
    for (const value of [0, -1, 1.5, '1', null, NaN]) expect(() => readEnvelopeVersion(value)).toThrow()
  })
})
