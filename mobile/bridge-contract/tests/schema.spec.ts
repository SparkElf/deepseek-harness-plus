import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import Ajv2020 from 'ajv/dist/2020.js'
import { describe, expect, it } from 'vitest'
import {
  parseAppInfo,
  parseNativeBridgeEvent,
  parseNativeBridgeRequest,
  parseNativeBridgeResponse,
  parsePushRegistration,
  readNetworkState,
  readPushHint,
} from '../src/index.ts'

const schemaPath = fileURLToPath(new URL('../schema/bridge-contract.schema.json', import.meta.url))
const schema = JSON.parse(readFileSync(schemaPath, 'utf8')) as Record<string, unknown>
const ajv = new Ajv2020()
ajv.addSchema(schema)

const validators = {
  PushHint: { schema: ajv.getSchema('#/$defs/PushHint'), parse: readPushHint },
  NativeBridgeRequest: { schema: ajv.getSchema('#/$defs/NativeBridgeRequest'), parse: parseNativeBridgeRequest },
  NativeBridgeResponse: { schema: ajv.getSchema('#/$defs/NativeBridgeResponse'), parse: parseNativeBridgeResponse },
  NativeBridgeEvent: { schema: ajv.getSchema('#/$defs/NativeBridgeEvent'), parse: parseNativeBridgeEvent },
  NetworkState: { schema: ajv.getSchema('#/$defs/NetworkState'), parse: readNetworkState },
  PushRegistration: { schema: ajv.getSchema('#/$defs/PushRegistration'), parse: parsePushRegistration },
  AppInfo: { schema: ajv.getSchema('#/$defs/AppInfo'), parse: parseAppInfo },
} as const

type DefName = keyof typeof validators

interface Fixture {
  def: DefName
  value: unknown
  valid: boolean
}

const fixtures: Fixture[] = [
  { def: 'PushHint', value: { kind: 'approval-needed' }, valid: true },
  { def: 'PushHint', value: { kind: 'turn-done' }, valid: true },
  { def: 'PushHint', value: { kind: 'turn-failed' }, valid: true },
  { def: 'PushHint', value: { kind: 'turn-done', sessionId: 's' }, valid: false },
  { def: 'PushHint', value: { kind: 'completed' }, valid: false },
  { def: 'PushHint', value: {}, valid: false },
  { def: 'NativeBridgeRequest', value: { id: '1', method: 'app.getInfo' }, valid: true },
  { def: 'NativeBridgeRequest', value: { id: '1', method: 'biometric.unlock', params: { reason: 'unlock' } }, valid: true },
  { def: 'NativeBridgeRequest', value: { id: '1', method: 'app.getInfo', extra: 1 }, valid: true },
  { def: 'NativeBridgeRequest', value: { id: '', method: 'app.getInfo' }, valid: false },
  { def: 'NativeBridgeRequest', value: { id: '1', method: 'unknown.method' }, valid: false },
  { def: 'NativeBridgeRequest', value: { id: '1', method: 'app.getInfo', params: [] }, valid: false },
  { def: 'NativeBridgeResponse', value: { id: '1', result: { platform: 'android' } }, valid: true },
  { def: 'NativeBridgeResponse', value: { id: '1', result: null }, valid: true },
  { def: 'NativeBridgeResponse', value: { id: '1', error: { code: 'unsupported', message: 'not registered' } }, valid: true },
  { def: 'NativeBridgeResponse', value: { id: '1', result: 1, error: { code: 'internal', message: 'x' } }, valid: false },
  { def: 'NativeBridgeResponse', value: { id: '1' }, valid: false },
  { def: 'NativeBridgeResponse', value: { id: '1', error: { code: 'protocol-mismatch', message: 'x' } }, valid: false },
  { def: 'NativeBridgeEvent', value: { event: 'push.event', payload: { kind: 'turn-failed' } }, valid: true },
  { def: 'NativeBridgeEvent', value: { event: 'push.event', payload: { kind: 'turn-failed', title: 't' } }, valid: false },
  { def: 'NativeBridgeEvent', value: { event: 'push.tap', payload: { kind: 'turn-failed' } }, valid: false },
  { def: 'NativeBridgeEvent', value: { event: 'network.state', payload: { type: 'cellular' } }, valid: true },
  { def: 'NativeBridgeEvent', value: { event: 'network.state', payload: { type: 'cellular', rtt: 10 } }, valid: false },
  { def: 'NetworkState', value: { type: 'wifi' }, valid: true },
  { def: 'NetworkState', value: { type: 'offline' }, valid: true },
  { def: 'NetworkState', value: { type: 'ethernet' }, valid: false },
  { def: 'NetworkState', value: { type: 'wifi', rtt: 10 }, valid: false },
  { def: 'NetworkState', value: {}, valid: false },
  { def: 'PushRegistration', value: { platform: 'apns', token: 'device-token' }, valid: true },
  { def: 'PushRegistration', value: { platform: 'push-kit', token: 'device-token' }, valid: true },
  { def: 'PushRegistration', value: { platform: 'fcm', token: 't', sessionId: 's' }, valid: false },
  { def: 'PushRegistration', value: { platform: 'web-push', token: 't' }, valid: false },
  { def: 'PushRegistration', value: { platform: 'fcm', token: '' }, valid: false },
  { def: 'AppInfo', value: { platform: 'ios', shellVersion: '0.1.0', bridgeProtocolVersion: 1, edition: 'public' }, valid: true },
  { def: 'AppInfo', value: { platform: 'ios', shellVersion: '0.1.0', bridgeProtocolVersion: 1, edition: 'police', certSlot: true }, valid: true },
  { def: 'AppInfo', value: { platform: 'windows', shellVersion: '0.1.0', bridgeProtocolVersion: 1, edition: 'public' }, valid: false },
  { def: 'AppInfo', value: { platform: 'ios', shellVersion: '0.1.0', bridgeProtocolVersion: 0, edition: 'public' }, valid: false },
]

describe('JSON Schema and TypeScript validators agree', () => {
  it('compiles every definition', () => {
    for (const name of Object.keys(validators)) expect(validators[name as DefName].schema, name).toBeTypeOf('function')
  })

  for (const [index, fixture] of fixtures.entries()) {
    it(`fixture ${index}: ${fixture.def} ${fixture.valid ? 'accepts' : 'rejects'} ${JSON.stringify(fixture.value)}`, () => {
      const { schema: validate, parse } = validators[fixture.def]
      expect(validate!(fixture.value), 'schema verdict').toBe(fixture.valid)
      if (fixture.valid) expect(() => parse(fixture.value)).not.toThrow()
      else expect(() => parse(fixture.value)).toThrow()
    })
  }
})
