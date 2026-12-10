import { describe, expect, it } from 'vitest'
import {
  NATIVE_BRIDGE_ERROR_CODES,
  NATIVE_BRIDGE_EVENT_NAMES,
  NATIVE_BRIDGE_METHODS,
  parseAppInfo,
  parseNativeBridgeEvent,
  parseNativeBridgeRequest,
  parseNativeBridgeResponse,
  readNativeBridge,
} from '../src/index.ts'

describe('closed protocol vocabularies', () => {
  it('pins the method, error-code, and event sets', () => {
    expect([...NATIVE_BRIDGE_METHODS]).toEqual([
      'app.getInfo', 'push.register', 'cert.available', 'cert.signChallenge', 'cert.login', 'biometric.status', 'biometric.unlock',
    ])
    expect([...NATIVE_BRIDGE_ERROR_CODES]).toEqual(['unsupported', 'invalid-params', 'denied', 'internal'])
    expect([...NATIVE_BRIDGE_EVENT_NAMES]).toEqual(['push.event', 'network.state'])
  })
})

describe('request validation', () => {
  it('accepts a request with and without params and tolerates extra fields', () => {
    expect(parseNativeBridgeRequest({ id: '1', method: 'app.getInfo' })).toEqual({ id: '1', method: 'app.getInfo' })
    expect(parseNativeBridgeRequest({ id: '2', method: 'cert.signChallenge', params: { challenge: 'abc' }, extra: true }))
      .toEqual({ id: '2', method: 'cert.signChallenge', params: { challenge: 'abc' } })
  })

  it('rejects malformed ids, unknown methods, and non-object params', () => {
    expect(() => parseNativeBridgeRequest({ id: '', method: 'app.getInfo' })).toThrow()
    expect(() => parseNativeBridgeRequest({ id: 'x'.repeat(129), method: 'app.getInfo' })).toThrow()
    expect(() => parseNativeBridgeRequest({ id: '1', method: 'app/unknown' })).toThrow()
    expect(() => parseNativeBridgeRequest({ id: '1', method: 'push.register', params: [] })).toThrow()
    expect(() => parseNativeBridgeRequest(null)).toThrow()
  })
})

describe('response validation', () => {
  it('accepts exactly one of result or error', () => {
    expect(parseNativeBridgeResponse({ id: '1', result: { platform: 'android' } })).toEqual({ id: '1', result: { platform: 'android' } })
    expect(parseNativeBridgeResponse({ id: '1', result: null })).toEqual({ id: '1', result: null })
    expect(parseNativeBridgeResponse({ id: '1', error: { code: 'unsupported', message: 'cert port not registered' } }))
      .toEqual({ id: '1', error: { code: 'unsupported', message: 'cert port not registered' } })
  })

  it('rejects both or neither answer field', () => {
    expect(() => parseNativeBridgeResponse({ id: '1', result: 1, error: { code: 'internal', message: 'x' } })).toThrow()
    expect(() => parseNativeBridgeResponse({ id: '1' })).toThrow()
  })

  it('rejects unknown error codes and malformed messages', () => {
    expect(() => parseNativeBridgeResponse({ id: '1', error: { code: 'protocol-mismatch', message: 'x' } })).toThrow()
    expect(() => parseNativeBridgeResponse({ id: '1', error: { code: 'internal', message: 'x'.repeat(1025) } })).toThrow()
    expect(() => parseNativeBridgeResponse({ id: '1', error: { code: 'internal' } })).toThrow()
  })
})

describe('event validation', () => {
  it('accepts the push tap event with the closed kind-only payload', () => {
    expect(parseNativeBridgeEvent({ event: 'push.event', payload: { kind: 'approval-needed' } }))
      .toEqual({ event: 'push.event', payload: { kind: 'approval-needed' } })
  })

  it('rejects payload fields beyond kind and unknown events', () => {
    expect(() => parseNativeBridgeEvent({ event: 'push.event', payload: { kind: 'turn-done', sessionId: 's' } })).toThrow()
    expect(() => parseNativeBridgeEvent({ event: 'push.tap', payload: { kind: 'turn-done' } })).toThrow()
  })

  it('accepts the network state event with the closed type-only payload', () => {
    expect(parseNativeBridgeEvent({ event: 'network.state', payload: { type: 'cellular' } }))
      .toEqual({ event: 'network.state', payload: { type: 'cellular' } })
  })

  it('rejects network state payloads beyond type and unknown reachability classes', () => {
    expect(() => parseNativeBridgeEvent({ event: 'network.state', payload: { type: 'wifi', rtt: 10 } })).toThrow()
    expect(() => parseNativeBridgeEvent({ event: 'network.state', payload: { type: 'ethernet' } })).toThrow()
    expect(() => parseNativeBridgeEvent({ event: 'network.state', payload: {} })).toThrow()
  })
})

describe('app info validation', () => {
  const info = { platform: 'harmony', shellVersion: '0.1.0', bridgeProtocolVersion: 1, edition: 'public' }

  it('accepts the handshake fields and tolerates police extensions', () => {
    expect(parseAppInfo(info)).toEqual(info)
    expect(parseAppInfo({ ...info, certSlot: true })).toEqual(info)
  })

  it('rejects malformed handshake fields', () => {
    expect(() => parseAppInfo({ ...info, platform: 'windows' })).toThrow()
    expect(() => parseAppInfo({ ...info, shellVersion: '' })).toThrow()
    expect(() => parseAppInfo({ ...info, bridgeProtocolVersion: 0 })).toThrow()
    expect(() => parseAppInfo({ ...info, edition: '' })).toThrow()
  })
})

describe('native bridge reader', () => {
  const bridge = { protocolVersion: 1, request: async () => ({}), on: () => () => {} }

  it('returns the bridge only at the exact protocol version', () => {
    expect(readNativeBridge(bridge)).toBe(bridge)
    expect(readNativeBridge({ ...bridge, protocolVersion: 2 })).toBeUndefined()
    expect(readNativeBridge({ ...bridge, on: undefined })).toBeUndefined()
    expect(readNativeBridge(undefined)).toBeUndefined()
    expect(readNativeBridge({})).toBeUndefined()
  })
})
