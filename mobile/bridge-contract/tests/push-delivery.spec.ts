import { describe, expect, it } from 'vitest'
import {
  parsePushRegistration,
  PUSH_PLATFORMS,
  PUSH_REGISTER_PATH,
  PUSH_TOKEN_MAX_LENGTH,
} from '../src/index.ts'

describe('push registration', () => {
  it('pins the relay route and platform set', () => {
    expect(PUSH_REGISTER_PATH).toBe('/bridge/api/push/register')
    expect([...PUSH_PLATFORMS]).toEqual(['fcm', 'apns', 'push-kit'])
  })

  it('accepts exactly platform and token for every platform', () => {
    for (const platform of PUSH_PLATFORMS) {
      expect(parsePushRegistration({ platform, token: 'device-token' })).toEqual({ platform, token: 'device-token' })
    }
  })

  it('rejects extra fields so no session content rides the registration', () => {
    expect(() => parsePushRegistration({ platform: 'fcm', token: 't', sessionId: 's' })).toThrow()
    expect(() => parsePushRegistration({ platform: 'fcm' })).toThrow()
  })

  it('rejects unknown platforms and out-of-bound tokens', () => {
    expect(() => parsePushRegistration({ platform: 'web-push', token: 't' })).toThrow()
    expect(() => parsePushRegistration({ platform: 'fcm', token: '' })).toThrow()
    expect(() => parsePushRegistration({ platform: 'fcm', token: 't'.repeat(PUSH_TOKEN_MAX_LENGTH + 1) })).toThrow()
    expect(() => parsePushRegistration({ platform: 'fcm', token: 1 })).toThrow()
    expect(() => parsePushRegistration(null)).toThrow()
  })
})
