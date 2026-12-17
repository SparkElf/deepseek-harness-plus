import { describe, expect, it } from 'vitest'
import {
  decideDesktopStart, isWanxiangCallbackUrl, isWanxiangUrl, parseWanxiangConnectionConfig,
  parseWanxiangConnectionView, parseWanxiangOrigin, resolveWanxiangConnectionConfig,
  resolveWanxiangEdition, type WanxiangConnectionConfig,
} from '../src/desktop-wanxiang.ts'

const PORTAL = 'https://wanxiang.example.test'
const CONFIG: WanxiangConnectionConfig = { baseUrl: PORTAL, webBaseUrl: PORTAL }

describe('desktop Wanxiang connection configuration', () => {
  it('normalizes a portal origin and derives the same web origin when omitted', () => {
    expect(parseWanxiangOrigin(' https://wanxiang.example.test:8443/ ', 'baseUrl')).toBe('https://wanxiang.example.test:8443')
    expect(parseWanxiangConnectionConfig({ baseUrl: `${PORTAL}/` }, 'manifest')).toEqual(CONFIG)
    expect(parseWanxiangConnectionConfig({ baseUrl: PORTAL, webBaseUrl: 'http://portal.intranet.test' }, 'manifest'))
      .toEqual({ baseUrl: PORTAL, webBaseUrl: 'http://portal.intranet.test' })
  })

  it.each(['', 'wanxiang.example.test', 'ftp://wanxiang.example.test', 'https://user:pass@wanxiang.example.test',
    'https://wanxiang.example.test/api', 'https://wanxiang.example.test/?a=1', 'https://wanxiang.example.test/#x'])(
    'rejects non-origin configuration value %j', (value) => {
      expect(() => parseWanxiangOrigin(value, 'baseUrl')).toThrow(/HTTP\(S\) origin/u)
    })

  it('fails loud on a malformed manifest field and keeps undefined when unset', () => {
    expect(parseWanxiangConnectionConfig(undefined, 'manifest')).toBeUndefined()
    expect(parseWanxiangConnectionConfig(null, 'manifest')).toBeUndefined()
    expect(parseWanxiangConnectionConfig({}, 'manifest')).toBeUndefined()
    expect(parseWanxiangConnectionConfig({ baseUrl: '   ' }, 'manifest')).toBeUndefined()
    expect(parseWanxiangConnectionConfig('  ', 'manifest')).toBeUndefined()
    expect(resolveWanxiangConnectionConfig({}, {}, true)).toBeUndefined()
    expect(resolveWanxiangConnectionConfig({ dshDesktopWanxiang: {} }, {}, true)).toBeUndefined()
    expect(resolveWanxiangConnectionConfig({ dshDesktopWanxiang: '' }, {}, true)).toBeUndefined()
    expect(resolveWanxiangConnectionConfig({ dshDesktopWanxiang: 'https://wanxiang.example.test/' }, {}, true))
      .toEqual(CONFIG)
    expect(() => resolveWanxiangConnectionConfig({ dshDesktopWanxiang: 42 }, {}, true))
      .toThrow(/dshDesktopWanxiang must be an object/u)
    expect(() => resolveWanxiangConnectionConfig({ dshDesktopWanxiang: 'not-a-url' }, {}, true))
      .toThrow(/dshDesktopWanxiang must be an absolute HTTP\(S\) origin/u)
    expect(() => resolveWanxiangConnectionConfig({ dshDesktopWanxiang: { baseUrl: 'not-a-url' } }, {}, true))
      .toThrow(/dshDesktopWanxiang\.baseUrl/u)
  })

  it('resolves the team edition flag independently of a baked Wanxiang address', () => {
    expect(resolveWanxiangEdition({ dshDesktopEdition: 'team' }, {}, true)).toBe(true)
    expect(resolveWanxiangEdition({ dshDesktopEdition: 'personal' }, {}, true)).toBe(false)
    expect(resolveWanxiangEdition({}, { DSH_DESKTOP_EDITION: 'team' }, false)).toBe(true)
    expect(resolveWanxiangEdition({}, { DSH_DESKTOP_EDITION: 'team' }, true)).toBe(false)
    expect(resolveWanxiangEdition({}, {}, true)).toBe(false)
    expect(() => resolveWanxiangEdition({ dshDesktopEdition: 'other' }, {}, true)).toThrow(/dshDesktopEdition/u)
  })

  it('reads the development environment override only for unpackaged builds', () => {
    const env = { DSH_DESKTOP_WANXIANG_URL: PORTAL, DSH_DESKTOP_WANXIANG_WEB_URL: 'http://portal.intranet.test' }
    expect(resolveWanxiangConnectionConfig({}, env, false)).toEqual({
      baseUrl: PORTAL, webBaseUrl: 'http://portal.intranet.test',
    })
    expect(resolveWanxiangConnectionConfig({}, env, true)).toBeUndefined()
  })

  it('accepts only HTTP(S) origins belonging to the configured deployment', () => {
    expect(isWanxiangUrl(new URL(`${PORTAL}/dsh`), CONFIG)).toBe(true)
    expect(isWanxiangUrl(new URL('http://wanxiang.example.test/'), CONFIG)).toBe(false)
    expect(isWanxiangUrl(new URL('https://evil.example.test/'), CONFIG)).toBe(false)
    expect(isWanxiangUrl(new URL('https://user:pass@wanxiang.example.test/'), CONFIG)).toBe(false)
  })

  it('recognizes only the Host loopback OAuth callback path', () => {
    const host = 'http://127.0.0.1:43127/'
    expect(isWanxiangCallbackUrl(new URL('http://127.0.0.1:43127/integrations/dataops/callback?state=a&code=b'), host)).toBe(true)
    expect(isWanxiangCallbackUrl(new URL('http://127.0.0.1:43127/integrations/dataops/connection'), host)).toBe(false)
    expect(isWanxiangCallbackUrl(new URL('http://127.0.0.1:43128/integrations/dataops/callback'), host)).toBe(false)
    expect(isWanxiangCallbackUrl(new URL('http://127.0.0.1:43127/integrations/dataops/callback'), undefined)).toBe(false)
  })
})

describe('desktop Wanxiang connection state', () => {
  it('validates the Host connection response at the wire boundary', () => {
    expect(parseWanxiangConnectionView({
      mode: 'standalone', baseUrl: `${PORTAL}/`, webBaseUrl: PORTAL, connected: true, state: 'valid', extra: 1,
    })).toEqual({ mode: 'standalone', baseUrl: PORTAL, webBaseUrl: PORTAL, connected: true, state: 'valid' })
    expect(() => parseWanxiangConnectionView({ mode: 'other', baseUrl: PORTAL, webBaseUrl: PORTAL, connected: true, state: 'valid' }))
      .toThrow(/invalid connection response/u)
    expect(() => parseWanxiangConnectionView({ mode: 'standalone', baseUrl: PORTAL, webBaseUrl: PORTAL, connected: true, state: 'stale' }))
      .toThrow(/invalid connection response/u)
  })

  it('keeps the stock welcome flow when Wanxiang is not configured', () => {
    expect(decideDesktopStart({
      wanxiang: undefined, connection: undefined, welcome: { loggedIn: false, hasApiKey: false },
    })).toBe('welcome')
    expect(decideDesktopStart({
      wanxiang: undefined, connection: undefined, welcome: { loggedIn: false, hasApiKey: true },
    })).toBe('workspace')
  })

  it('enters the workspace only with a usable credential', () => {
    const welcome = { loggedIn: false, hasApiKey: false }
    expect(decideDesktopStart({
      wanxiang: CONFIG, welcome,
      connection: { mode: 'standalone', baseUrl: PORTAL, webBaseUrl: PORTAL, connected: true, state: 'valid' },
    })).toBe('workspace')
    expect(decideDesktopStart({
      wanxiang: CONFIG, welcome,
      connection: { mode: 'standalone', baseUrl: PORTAL, webBaseUrl: PORTAL, connected: true, state: 'unknown' },
    })).toBe('workspace')
    expect(decideDesktopStart({
      wanxiang: CONFIG, welcome,
      connection: { mode: 'standalone', baseUrl: PORTAL, webBaseUrl: PORTAL, connected: false, state: 'unknown' },
    })).toBe('wanxiang-onboarding')
    expect(decideDesktopStart({
      wanxiang: CONFIG, welcome,
      connection: { mode: 'standalone', baseUrl: PORTAL, webBaseUrl: PORTAL, connected: true, state: 'expired' },
    })).toBe('wanxiang-onboarding')
  })

  it('falls back to credential presence when the Host connection route is unavailable', () => {
    const welcome = { loggedIn: false, hasApiKey: false }
    expect(decideDesktopStart({ wanxiang: CONFIG, connection: undefined, dataopsCredentialConfigured: true, welcome })).toBe('workspace')
    expect(decideDesktopStart({ wanxiang: CONFIG, connection: undefined, dataopsCredentialConfigured: false, welcome })).toBe('wanxiang-onboarding')
  })

  it('offers the skippable Wanxiang onboarding for a team edition even without a configured address', () => {
    const welcome = { loggedIn: false, hasApiKey: false }
    expect(decideDesktopStart({ wanxiang: undefined, wanxiangEdition: true, connection: undefined, welcome })).toBe('wanxiang-onboarding')
    expect(decideDesktopStart({ wanxiang: undefined, wanxiangEdition: true, connection: undefined, dataopsCredentialConfigured: true, welcome })).toBe('workspace')
    expect(decideDesktopStart({
      wanxiang: undefined, connection: { mode: 'standalone', baseUrl: PORTAL, webBaseUrl: PORTAL, connected: false, state: 'unknown' }, welcome,
    })).toBe('wanxiang-onboarding')
    expect(decideDesktopStart({ wanxiang: undefined, wanxiangEdition: false, connection: undefined, welcome })).toBe('welcome')
  })
})
