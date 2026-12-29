/**
 * Default Nanning municipal basemap component (`components/map-nanning.js`):
 * static contract checks on the shipped script/docs/preview, behavioral checks
 * of candidate base selection (environment detection, reachability probe,
 * sessionStorage memory, fallback) and the token lifecycle against a stubbed
 * `window.CockpitUI.tileMap`, `Image` probe and `fetch`. No network or DOM is
 * required; the classic script runs in a vm.
 */

import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'

const SKILL_DIR = fileURLToPath(new URL('../skills/cockpit-generator/', import.meta.url))
const COMPONENT_PATH = join(SKILL_DIR, 'components/map-nanning.js')
const STORAGE_KEY = 'dshmb-nanning-map-base'

const source = await readFile(COMPONENT_PATH, 'utf8')

interface FakeLayer {
  on: (event: string, fn: () => void) => void
  emit: (event: string) => void
  setUrl: ReturnType<typeof vi.fn>
}
interface FakeTileMap {
  map: { _layers: Record<string, unknown> }
  tileLayer: FakeLayer
  pois: unknown[]
  convert: Record<string, unknown>
  url: string
  setTileUrl: ReturnType<typeof vi.fn>
  setStatus: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
  setCenter: ReturnType<typeof vi.fn>
  zoomIn: ReturnType<typeof vi.fn>
  zoomOut: ReturnType<typeof vi.fn>
  addPoi: ReturnType<typeof vi.fn>
  select: ReturnType<typeof vi.fn>
  selectByName: ReturnType<typeof vi.fn>
  resize: ReturnType<typeof vi.fn>
}
interface FakeResponse {
  ok: boolean
  status: number
  text: () => Promise<string>
}
interface StorageLike {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}
interface FakeStorage extends StorageLike {
  dump: () => Record<string, string>
}

function makeStorage(initial?: Record<string, string>): FakeStorage {
  const map = new Map(Object.entries(initial ?? {}))
  return {
    getItem: key => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: key => { map.delete(key) },
    dump: () => Object.fromEntries(map),
  }
}

interface EnvOptions {
  /** 瓦片探测（<img>）结果：布尔或按探测 URL 判定。 */
  imageOk?: boolean | ((url: string) => boolean)
  origin?: string
  dshNative?: unknown
  innerWidth?: number
  matchMedia?: (query: string) => { matches: boolean }
  storage?: FakeStorage
}

function makeJwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.sig`
}

function createEnv(fetchImpl: (url: string, init?: unknown) => Promise<FakeResponse>, envOptions: EnvOptions = {}) {
  const created: { style: Record<string, string>, textContent: string, remove: ReturnType<typeof vi.fn> }[] = []
  const container = {
    style: {} as Record<string, string>,
    children: [] as unknown[],
    appendChild<T>(el: T): T { this.children.push(el); return el },
  }
  const document = {
    createElement() {
      const el = { style: {} as Record<string, string>, textContent: '', remove: vi.fn() }
      created.push(el)
      return el
    },
  }
  const tileMapCalls: { el: unknown, opts: Record<string, unknown> }[] = []
  const tileMapInstances: FakeTileMap[] = []
  const handlers: Record<string, (() => void)[]> = {}
  const tileMap = (el: unknown, opts: Record<string, unknown>): FakeTileMap => {
    const layer: FakeLayer = {
      on(event, fn) { (handlers[event] ||= []).push(fn) },
      emit(event) { for (const fn of handlers[event] || []) fn() },
      setUrl: vi.fn(),
    }
    const inst: FakeTileMap = {
      map: { _layers: {} },
      tileLayer: layer,
      pois: [],
      convert: {},
      url: String(opts.tileUrl ?? ''),
      setTileUrl: vi.fn((url: string) => { inst.url = url }),
      setStatus: vi.fn(),
      destroy: vi.fn(),
      setCenter: vi.fn(), zoomIn: vi.fn(), zoomOut: vi.fn(), addPoi: vi.fn(),
      select: vi.fn(), selectByName: vi.fn(), resize: vi.fn(),
    }
    tileMapInstances.push(inst)
    tileMapCalls.push({ el, opts })
    return inst
  }
  const storage = envOptions.storage ?? makeStorage()
  const imageUrls: string[] = []
  const probeState = {
    imageProbe: typeof envOptions.imageOk === 'function' ? envOptions.imageOk : () => envOptions.imageOk !== false,
  }
  class FakeImage {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    private current = ''
    get src() { return this.current }
    set src(value: string) {
      this.current = value
      imageUrls.push(value)
      const ok = probeState.imageProbe(value)
      setTimeout(() => { if (ok) this.onload?.(); else this.onerror?.() }, 0)
    }
  }
  const origin = envOptions.origin ?? 'http://relay.test'
  const locationObj = {
    origin,
    protocol: origin.replace(/\/\/.*$/u, ':'),
    host: origin.replace(/^[a-z]+:\/\//u, ''),
  }
  const windowObj: Record<string, unknown> = {
    L: { CRS: { EPSG4326: { name: 'EPSG4326' }, EPSG3857: { name: 'EPSG3857' } } },
    CockpitUI: { tileMap },
    location: locationObj,
    sessionStorage: storage,
    Image: FakeImage,
    innerWidth: envOptions.innerWidth ?? 1280,
  }
  if (envOptions.dshNative !== undefined) windowObj.dshNative = envOptions.dshNative
  if (envOptions.matchMedia) windowObj.matchMedia = envOptions.matchMedia
  ;(windowObj.CockpitUI as { tileMap: { convert?: unknown } }).tileMap.convert = {}
  const sandbox: Record<string, unknown> = {
    window: windowObj,
    document,
    Image: FakeImage,
    fetch: (url: string, init?: unknown) => fetchImpl(url, init),
    AbortController,
    TextDecoder,
    atob,
    setTimeout,
    clearTimeout,
  }
  runInNewContext(source, sandbox, { filename: 'map-nanning.js' })
  const UI = (windowObj.CockpitUI as Record<string, any>)
  return {
    UI, container, tileMapCalls, tileMapInstances, created, windowObj, storage, imageUrls,
    setImageOk(next: boolean | ((url: string) => boolean)) {
      probeState.imageProbe = typeof next === 'function' ? next : () => next
    },
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('nanning default map component: static contract', () => {
  it('ships the component, docs, preview, and defines the default service constants', async () => {
    expect(source).toContain('UI.nanningMap = function')
    expect(source).toContain('UI.tileMap')
    expect(source).toContain('http://71.30.82.91:8095')
    expect(source).toContain('/getToken/apidemo/71.30.82.91?type=1&days=15')
    expect(source).toContain('/server/apim/getTile/arcgis/nnvector/tile/{z}/{y}/{x}')
    expect(source).toContain('EPSG:4490')
    expect(source).toContain('108.3664, 22.8177')
    expect(source).toContain("boundary: { label: '边界代理'")
    expect(source).toContain('/maps')
    expect(source).toContain('dshmb-nanning-map-base')
    expect(source).toContain('dshNative')
    expect(source).toContain('matchMedia(\'(max-width: 767px)\')')
    const doc = await readFile(join(SKILL_DIR, 'components/map-nanning.md'), 'utf8')
    for (const phrase of ['CockpitUI.nanningMap', '混合内容', '透明占位瓦片', '355 字节', '带正常会话', 'token', 'refreshToken', 'retryNanning', 'baseUrl', 'baseUrls', 'tileUrl', 'fallbackTileUrl', 'fallbackUrl', '降级', 'POI 不丢', '内网直连', '边界代理', '/maps', 'dshmb-nanning-map-base', 'dshNative', 'probeTimeout', 'sessionStorage']) {
      expect(doc, `map-nanning.md missing ${phrase}`).toContain(phrase)
    }
    const mapsDoc = await readFile(join(SKILL_DIR, 'components/maps.md'), 'utf8')
    expect(mapsDoc).toContain('边界代理')
    const skill = await readFile(join(SKILL_DIR, 'SKILL.md'), 'utf8')
    expect(skill).toContain('components/map-nanning.md')
    expect(skill).toContain('DEFAULT basemap')
    expect(skill).toContain('never degrade')
    expect(skill).toContain('POI stays independent')
    expect(skill).toContain('边界代理')
    expect(skill).toContain('/maps')
    const tileMap = await readFile(join(SKILL_DIR, 'components/tile-map.js'), 'utf8')
    expect(tileMap).toContain('poiLayer = L.layerGroup().addTo(map)')
    expect(tileMap).toContain('tileLayer.setUrl(buildTileUrl())')
    expect(tileMap).toContain('setAttribution(text)')
    const preview = await readFile(join(SKILL_DIR, 'examples/nanning_default_map_preview.html'), 'utf8')
    expect(preview).toContain('CockpitUI.nanningMap')
    expect(preview).toContain('leaflet.js')
    expect(preview).toContain('/maps')
    expect(preview).not.toMatch(/<script[^>]+src\s*=\s*["']\s*(?:https?:)?\/\//iu)
    expect(preview).not.toMatch(/<link[^>]+href\s*=\s*["']\s*(?:https?:)?\/\//iu)
    // 2D/3D 默认预览与风格示例都接入新地图组件，同时保留 3D 地图
    const componentPreview = await readFile(join(SKILL_DIR, 'examples/component_preview.html'), 'utf8')
    expect(componentPreview).toContain('CockpitUI.nanningMap')
    expect(componentPreview).toContain('CockpitUI.map3D')
    for (const name of ['map_preview.html', 'tile_map_preview.html']) {
      expect(await readFile(join(SKILL_DIR, 'examples', name), 'utf8')).toContain('CockpitUI.nanningMap')
    }
    const mapExamples = [
      'nanning_police_all_styles_flagship.html', 'nanning_homicide_prevention_neo_chinese_ink.html',
      'nanning_police_gemini_aurora.html', 'nanning_wind_celadon_ink_relief.html',
      'nanning_style1_daylight_tactical.html', 'nanning_style2_palantir_monochrome.html',
      'nanning_style3_tactical_blueprint.html', 'nanning_style4_satellite_hud.html',
      'china_wind_energy_neo_chinese_ink_v1.html', 'china_wind_energy_neo_chinese_ink_multistage.html',
    ]
    for (const name of mapExamples) {
      const html = await readFile(join(SKILL_DIR, 'examples', name), 'utf8')
      expect(html, `${name} missing nanningMap`).toContain('CockpitUI.nanningMap')
      expect(html, `${name} missing 2D basemap entry`).toContain('nn2d-fab')
    }
    for (const style of ['general/neo-chinese-ink', 'general/gemini-aurora-dark', 'general/celadon-ink-relief-dark', 'general/sentinel-globe-dark', 'general/agent-city-charcoal', 'policing/daylight-tactical', 'policing/palantir-monochrome', 'policing/tactical-blueprint', 'policing/satellite-ar-hud']) {
      const md = await readFile(join(SKILL_DIR, 'references/styles', style + '.md'), 'utf8')
      expect(md, style).toContain('Default Map Integration')
      expect(md, style).toContain('CockpitUI.nanningMap')
    }
  })

  it('keeps the inlined map-nanning component copy inside examples in sync with the source', async () => {
    const examplesDir = join(SKILL_DIR, 'examples')
    const names = (await readdir(examplesDir)).filter(name => name.endsWith('.html'))
    const expected = source.trimEnd()
    let synced = 0
    for (const name of names) {
      const html = await readFile(join(examplesDir, name), 'utf8')
      if (!html.includes('UI.nanningMap = function')) continue
      synced++
      expect(html.includes(expected), `${name} embeds a stale map-nanning.js`).toBe(true)
    }
    expect(synced).toBe(14)
  })
})

describe('nanning default map component: token parsing', () => {
  it('parses plain/JWT/JSON token payload variants defensively', () => {
    const { UI } = createEnv(async () => ({ ok: true, status: 200, text: async () => '' }))
    const jwt = makeJwt({ exp: 1700000000 })
    const api = UI.nanningMap
    expect(api.parseTokenResponse(jwt)).toBe(jwt)
    expect(api.parseTokenResponse('"' + jwt + '"')).toBe(jwt)
    expect(api.parseTokenResponse('Bearer ' + jwt)).toBe(jwt)
    expect(api.parseTokenResponse(JSON.stringify({ token: jwt }))).toBe(jwt)
    expect(api.parseTokenResponse(JSON.stringify({ data: { token: jwt } }))).toBe(jwt)
    expect(api.parseTokenResponse(JSON.stringify({ data: jwt }))).toBe(jwt)
    expect(api.parseTokenResponse(JSON.stringify({ access_token: jwt }))).toBe(jwt)
    expect(api.parseTokenResponse(JSON.stringify({ result: { token: jwt } }))).toBe(jwt)
    expect(api.parseTokenResponse('<html>error</html>')).toBe('')
    expect(api.parseTokenResponse('{broken json')).toBe('')
    expect(api.parseTokenResponse('')).toBe('')
    expect(api.decodeJwtExpiry(jwt)).toBe(1700000000 * 1000)
    expect(api.decodeJwtExpiry('not-a-jwt')).toBe(0)
  })
})

describe('nanning default map component: candidate base selection', () => {
  it('uses the Nanning intranet service first on a PC viewport and remembers it in sessionStorage', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => '' }))
    const { UI, container, tileMapCalls, windowObj, storage, imageUrls, created } = createEnv(fetchMock)
    const inst = UI.nanningMap(container, { token: 'EXPLICIT' })
    await inst.ready
    expect(fetchMock).not.toHaveBeenCalled()
    expect(tileMapCalls).toHaveLength(1)
    const opts = tileMapCalls[0]!.opts
    expect(opts.tileUrl).toBe('http://71.30.82.91:8095/server/apim/getTile/arcgis/nnvector/tile/{z}/{y}/{x}?token=EXPLICIT')
    expect(opts.crs).toBe((windowObj.L as { CRS: { EPSG4326: unknown } }).CRS.EPSG4326)
    expect(opts.center).toEqual([108.3664, 22.8177])
    expect(opts.zoom).toBe(10)
    expect(opts.minZoom).toBe(3)
    expect(opts.maxZoom).toBe(18)
    expect(opts.attribution).toBe('南宁市局')
    expect(imageUrls).toEqual(['http://71.30.82.91:8095/server/apim/getTile/arcgis/nnvector/tile/10/382/820?token=EXPLICIT'])
    expect(inst.baseUrl).toBe('http://71.30.82.91:8095')
    expect(inst.baseKey).toBe('intranet')
    expect(inst.baseLabel).toBe('内网直连')
    expect(storage.getItem(STORAGE_KEY)).toBe('intranet')
    expect(created.some(el => el.textContent === '底图：内网直连')).toBe(true)
    inst.destroy()
  })

  it('tries the same-origin /maps boundary proxy first inside the Android app (dshNative)', async () => {
    const jwt = makeJwt({ exp: Math.floor(Date.now() / 1000) + 86400 })
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => jwt }))
    const { UI, container, tileMapCalls, storage, imageUrls, created } = createEnv(fetchMock, { dshNative: { protocolVersion: 1 } })
    const inst = UI.nanningMap(container, {})
    await inst.ready
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]![0]).toBe('http://relay.test/maps/getToken/apidemo/71.30.82.91?type=1&days=15')
    expect(imageUrls[0]).toContain('http://relay.test/maps/server/apim/getTile/arcgis/nnvector/tile/10/382/820?token=')
    expect(String(tileMapCalls[0]!.opts.tileUrl)).toMatch(/^http:\/\/relay\.test\/maps\/server\/apim\/getTile\/arcgis\/nnvector\/tile\/\{z\}\/\{y\}\/\{x\}\?token=/u)
    expect(inst.baseUrl).toBe('http://relay.test/maps')
    expect(inst.baseKey).toBe('boundary')
    expect(inst.baseLabel).toBe('边界代理')
    expect(storage.getItem(STORAGE_KEY)).toBe('boundary')
    expect(created.some(el => el.textContent === '底图：边界代理')).toBe(true)
    inst.destroy()
  })

  it('tries the boundary proxy first on a narrow viewport (innerWidth or matchMedia)', async () => {
    for (const envOptions of [
      { innerWidth: 390 },
      { innerWidth: 1280, matchMedia: (query: string) => ({ matches: query === '(max-width: 767px)' }) },
    ]) {
      const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => '' }))
      const env = createEnv(fetchMock, envOptions)
      const inst = env.UI.nanningMap(env.container, { token: 'T' })
      await inst.ready
      expect(fetchMock).not.toHaveBeenCalled()
      expect(inst.baseKey).toBe('boundary')
      expect(String(env.tileMapCalls[0]!.opts.tileUrl)).toContain('http://relay.test/maps/server/apim/getTile/arcgis/nnvector/tile/{z}/{y}/{x}?token=T')
      expect(env.storage.getItem(STORAGE_KEY)).toBe('boundary')
      inst.destroy()
    }
  })

  it('lets an explicit baseUrl override environment selection without probing', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => '' }))
    const { UI, container, tileMapCalls, imageUrls, storage } = createEnv(fetchMock, { dshNative: {} })
    const inst = UI.nanningMap(container, { baseUrl: 'http://10.0.0.2:9000/', baseUrls: ['http://ignored.test'], token: 'T' })
    expect(imageUrls).toHaveLength(0)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(String(tileMapCalls[0]!.opts.tileUrl)).toBe('http://10.0.0.2:9000/server/apim/getTile/arcgis/nnvector/tile/{z}/{y}/{x}?token=T')
    expect(inst.baseUrl).toBe('http://10.0.0.2:9000')
    expect(inst.baseKey).toBe('custom')
    expect(inst.baseLabel).toBe('自定义')
    expect(storage.getItem(STORAGE_KEY)).toBeNull()
    inst.destroy()
  })

  it('probes explicit baseUrls in order and uses the first reachable one without sessionStorage', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => '' }))
    const { UI, container, tileMapCalls, imageUrls, storage } = createEnv(fetchMock, {
      imageOk: (url: string) => url.includes('b.test'),
    })
    const inst = UI.nanningMap(container, { baseUrls: ['http://a.test:1', 'http://b.test:2'], token: 'T' })
    await inst.ready
    expect(fetchMock).not.toHaveBeenCalled()
    expect(imageUrls).toEqual([
      'http://a.test:1/server/apim/getTile/arcgis/nnvector/tile/10/382/820?token=T',
      'http://b.test:2/server/apim/getTile/arcgis/nnvector/tile/10/382/820?token=T',
    ])
    expect(inst.baseUrl).toBe('http://b.test:2')
    expect(inst.baseKey).toBe('custom')
    expect(String(tileMapCalls[0]!.opts.tileUrl)).toContain('http://b.test:2/server/apim/getTile/arcgis/nnvector/tile/{z}/{y}/{x}?token=T')
    expect(storage.getItem(STORAGE_KEY)).toBeNull()
    inst.destroy()
  })

  it('falls back to the other candidate when the preferred token endpoint fails', async () => {
    const jwt = makeJwt({ exp: Math.floor(Date.now() / 1000) + 86400 })
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('71.30.82.91:8095')) throw new Error('intranet unreachable')
      return { ok: true, status: 200, text: async () => jwt }
    })
    const { UI, container, tileMapCalls, storage, imageUrls } = createEnv(fetchMock)
    const inst = UI.nanningMap(container, {})
    await inst.ready
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0]![0]).toBe('http://71.30.82.91:8095/getToken/apidemo/71.30.82.91?type=1&days=15')
    expect(fetchMock.mock.calls[1]![0]).toBe('http://relay.test/maps/getToken/apidemo/71.30.82.91?type=1&days=15')
    expect(imageUrls).toHaveLength(1)
    expect(imageUrls[0]).toContain('http://relay.test/maps/server/apim/getTile/')
    expect(inst.baseKey).toBe('boundary')
    expect(inst.mode).toBe('nanning')
    expect(String(tileMapCalls[0]!.opts.tileUrl)).toContain('http://relay.test/maps/server/apim/getTile/arcgis/nnvector/tile/{z}/{y}/{x}?token=')
    expect(storage.getItem(STORAGE_KEY)).toBe('boundary')
    inst.destroy()
  })

  it('falls back to the other candidate when the preferred tile probe fails', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => '' }))
    const { UI, container, tileMapCalls, storage, imageUrls } = createEnv(fetchMock, {
      imageOk: (url: string) => !url.includes('71.30.82.91'),
    })
    const inst = UI.nanningMap(container, { token: 'STATIC' })
    await inst.ready
    expect(fetchMock).not.toHaveBeenCalled()
    expect(imageUrls).toHaveLength(2)
    expect(imageUrls[0]).toContain('http://71.30.82.91:8095/server/apim/getTile/')
    expect(imageUrls[1]).toContain('http://relay.test/maps/server/apim/getTile/')
    expect(inst.baseKey).toBe('boundary')
    expect(inst.mode).toBe('nanning')
    expect(String(tileMapCalls[0]!.opts.tileUrl)).toContain('http://relay.test/maps/server/apim/getTile/')
    expect(storage.getItem(STORAGE_KEY)).toBe('boundary')
    inst.destroy()
  })

  it('times out a silent candidate probe and falls back to the other candidate', async () => {
    vi.useFakeTimers()
    const jwt = makeJwt({ exp: Math.floor(Date.now() / 1000) + 86400 })
    const fetchMock = vi.fn((url: string) => {
      if (url.includes('71.30.82.91:8095')) return new Promise<FakeResponse>(() => { /* never settles */ })
      return Promise.resolve({ ok: true, status: 200, text: async () => jwt })
    })
    const { UI, container } = createEnv(fetchMock)
    const inst = UI.nanningMap(container, { probeTimeout: 300 })
    await vi.advanceTimersByTimeAsync(320)
    await vi.advanceTimersByTimeAsync(320)
    expect(inst.baseKey).toBe('boundary')
    expect(inst.mode).toBe('nanning')
    expect(inst.token).toBe(jwt)
    inst.destroy()
  })

  it('degrades with retained POI when both candidates fail, then recovers on retryNanning', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => '' }))
    const env = createEnv(fetchMock, { dshNative: {}, imageOk: false })
    const onFallback = vi.fn()
    const poi = [{ name: '青秀区政府', lon: 108.348, lat: 22.817 }]
    const inst = env.UI.nanningMap(env.container, { token: 'STATIC', poi, onFallback })
    const inner = await inst.ready
    expect(inner).toBeTruthy()
    expect(env.tileMapCalls).toHaveLength(1)
    expect(String(env.tileMapCalls[0]!.opts.tileUrl)).toMatch(/^data:image\/svg\+xml/u)
    expect(env.tileMapCalls[0]!.opts.poi).toEqual(poi)
    expect(inst.mode).toBe('fallback')
    expect(inst.degraded).toBe(true)
    expect(inst.fallbackReason).toContain('地图服务不可达')
    expect(inst.fallbackReason).toContain('边界代理')
    expect(inst.fallbackReason).toContain('内网直连')
    expect(inst.fallbackReason).toContain('瓦片探测失败')
    expect(env.imageUrls).toHaveLength(2)
    expect(env.storage.getItem(STORAGE_KEY)).toBeNull()
    const status = env.tileMapInstances[0]!.setStatus.mock.calls.at(-1)
    expect(status?.[0]).toContain('已切换到默认瓦片底图')
    expect(status?.[1]).toBe(true)
    expect(onFallback).toHaveBeenCalledTimes(1)
    expect(onFallback.mock.calls[0]![0]).toMatchObject({ mode: 'fallback', baseKey: 'boundary', baseLabel: '边界代理' })
    // 恢复可达后手动重试：重新探测候选并切回南宁底图，POI 不丢
    env.setImageOk(true)
    expect(await inst.retryNanning()).toBe(true)
    expect(inst.mode).toBe('nanning')
    expect(inst.baseKey).toBe('boundary')
    expect(env.storage.getItem(STORAGE_KEY)).toBe('boundary')
    expect(env.tileMapInstances[0]!.destroy).not.toHaveBeenCalled()
    expect(env.tileMapInstances[0]!.setTileUrl).toHaveBeenLastCalledWith(expect.stringContaining('http://relay.test/maps/server/apim/getTile/'))
    inst.addPoi({ name: '新增点', lon: 108.39, lat: 22.83 })
    expect(env.tileMapInstances[0]!.addPoi).toHaveBeenCalled()
    inst.destroy()
  })

  it('reuses the sessionStorage choice directly without probing or fetch', async () => {
    const storage = makeStorage()
    const first = createEnv(async () => ({ ok: true, status: 200, text: async () => '' }), { dshNative: {}, storage })
    const a = first.UI.nanningMap(first.container, { token: 'T' })
    await a.ready
    expect(storage.getItem(STORAGE_KEY)).toBe('boundary')
    expect(first.imageUrls).toHaveLength(1)
    a.destroy()
    // 同一会话第二个地图（即使环境变成 PC 宽视口）直接沿用记住的边界代理，不再探测
    const second = createEnv(async () => ({ ok: true, status: 200, text: async () => '' }), { storage })
    const b = second.UI.nanningMap(second.container, { token: 'T' })
    await b.ready
    expect(second.imageUrls).toHaveLength(0)
    expect(b.baseKey).toBe('boundary')
    expect(String(second.tileMapCalls[0]!.opts.tileUrl)).toContain('http://relay.test/maps/server/apim/getTile/')
    b.destroy()
    // 非法记忆值被忽略，重新按环境选择并覆盖
    const third = createEnv(async () => ({ ok: true, status: 200, text: async () => '' }), { storage: makeStorage({ [STORAGE_KEY]: 'bogus' }) })
    const c = third.UI.nanningMap(third.container, { token: 'T' })
    await c.ready
    expect(c.baseKey).toBe('intranet')
    expect(third.storage.getItem(STORAGE_KEY)).toBe('intranet')
    c.destroy()
  })
})

describe('nanning default map component: defaults and overrides', () => {
  it('allows overriding baseUrl, center, zoom and token with a custom tile template', () => {
    const { UI, container, tileMapCalls, windowObj, imageUrls } = createEnv(async () => ({ ok: true, status: 200, text: async () => '' }))
    const inst = UI.nanningMap(container, {
      token: 'T',
      baseUrl: 'http://10.0.0.2:9000/',
      center: [109, 23],
      zoom: 7,
      minZoom: 2,
      maxZoom: 16,
      tileUrl: 'http://10.0.0.2:9000/tiles/{z}/{y}/{x}?key={token}',
    })
    expect(imageUrls).toHaveLength(0)
    const opts = tileMapCalls[0]!.opts
    expect(opts.tileUrl).toBe('http://10.0.0.2:9000/tiles/{z}/{y}/{x}?key=T')
    expect(opts.center).toEqual([109, 23])
    expect(opts.zoom).toBe(7)
    expect(opts.minZoom).toBe(2)
    expect(opts.maxZoom).toBe(16)
    expect((windowObj.L as { CRS: { EPSG4326: unknown } }).CRS.EPSG4326).toBe(opts.crs)
    inst.destroy()
  })
})

describe('nanning default map component: token lifecycle', () => {
  it('fetches the token endpoint once for concurrent maps, caches it, and applies it to tiles', async () => {
    const jwt = makeJwt({ exp: Math.floor(Date.now() / 1000) + 86400 })
    let resolveFetch!: (value: FakeResponse) => void
    const fetchMock = vi.fn(() => new Promise<FakeResponse>(resolve => { resolveFetch = resolve }))
    const { UI, container, tileMapCalls, tileMapInstances } = createEnv(fetchMock)
    const a = UI.nanningMap(container, {})
    const b = UI.nanningMap(container, {})
    await Promise.resolve()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]![0]).toBe('http://71.30.82.91:8095/getToken/apidemo/71.30.82.91?type=1&days=15')
    resolveFetch({ ok: true, status: 200, text: async () => JSON.stringify({ data: { token: jwt } }) })
    await Promise.all([a.ready, b.ready])
    expect(a.token).toBe(jwt)
    expect(b.token).toBe(jwt)
    expect(a.mode).toBe('nanning')
    expect(a.degraded).toBe(false)
    expect(tileMapCalls[0]!.opts.tileUrl).toContain('?token=' + encodeURIComponent(jwt))
    expect(tileMapCalls[1]!.opts.tileUrl).toContain('?token=' + encodeURIComponent(jwt))
    // 第三次建图命中会话记忆与内存令牌缓存，不再请求令牌接口
    const c = UI.nanningMap(container, {})
    await c.ready
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(c.token).toBe(jwt)
    expect(c.baseKey).toBe('intranet')
    expect(tileMapInstances[0]!.setStatus).not.toHaveBeenCalledWith(expect.stringContaining('地图令牌获取失败'), true)
    a.destroy(); b.destroy(); c.destroy()
  })

  it('degrades to the default tile layer on token fetch failure without throwing, keeping POI input', async () => {
    const fetchMock = vi.fn(async () => { throw new Error('network down') })
    const { UI, container, tileMapCalls, tileMapInstances } = createEnv(fetchMock)
    const onFallback = vi.fn()
    const poi = [{ name: '青秀区政府', lon: 108.348, lat: 22.817 }]
    const inst = UI.nanningMap(container, { tokenTimeout: 50, poi, onFallback })
    const inner = await inst.ready
    expect(inner).toBeTruthy()
    expect(tileMapCalls).toHaveLength(1)
    expect(String(tileMapCalls[0]!.opts.tileUrl)).toMatch(/^data:image\/svg\+xml/u)
    expect(tileMapCalls[0]!.opts.poi).toEqual(poi)
    expect(inst.mode).toBe('fallback')
    expect(inst.degraded).toBe(true)
    expect(inst.fallbackReason).toContain('令牌获取失败')
    expect(inst.fallbackReason).toContain('内网直连')
    expect(inst.fallbackReason).toContain('边界代理')
    // 两个候选都探测失败：每个候选各请求一次令牌接口
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const status = tileMapInstances[0]!.setStatus.mock.calls.at(-1)
    expect(status?.[0]).toContain('已切换到默认瓦片底图')
    expect(status?.[1]).toBe(true)
    expect(onFallback).toHaveBeenCalledTimes(1)
    expect(onFallback.mock.calls[0]![0].mode).toBe('fallback')
    inst.destroy()
  })

  it('refreshes the token on repeated tile errors and throttles further refreshes', async () => {
    const jwt1 = makeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 })
    const jwt2 = makeJwt({ exp: Math.floor(Date.now() / 1000) + 7200 })
    let calls = 0
    const fetchMock = vi.fn(async () => ({
      ok: true, status: 200,
      text: async () => JSON.stringify({ token: calls++ === 0 ? jwt1 : jwt2 }),
    }))
    const { UI, container, tileMapInstances, storage } = createEnv(fetchMock)
    const inst = UI.nanningMap(container, {})
    await inst.ready
    expect(inst.token).toBe(jwt1)
    expect(storage.getItem(STORAGE_KEY)).toBe('intranet')
    const layer = tileMapInstances[0]!.tileLayer
    expect(inst.mode).toBe('nanning')
    layer.emit('tileerror'); layer.emit('tileerror'); layer.emit('tileerror')
    await vi.waitFor(() => expect(inst.token).toBe(jwt2))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(inst.mode).toBe('nanning')
    expect(tileMapInstances[0]!.setTileUrl).toHaveBeenCalledWith(expect.stringContaining('?token=' + encodeURIComponent(jwt2)))
    // 冷却期内再次连续报错：不重复打令牌接口，判定南宁底图不可用并降级
    layer.emit('tileerror'); layer.emit('tileerror'); layer.emit('tileerror')
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(inst.mode).toBe('fallback')
    expect(inst.fallbackReason).toContain('瓦片加载失败')
    expect(storage.getItem(STORAGE_KEY)).toBeNull()
    expect(tileMapInstances[0]!.setTileUrl.mock.calls.at(-1)![0]).toMatch(/^data:image\/svg\+xml/u)
    inst.destroy()
  })

  it('uses configured fallback tile layer and preserves POI layer and search when tile errors degrade', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => 'never' }))
    const { UI, container, tileMapCalls, tileMapInstances } = createEnv(fetchMock)
    const onFallback = vi.fn()
    const poi = [{ name: '南宁国际会展中心', lon: 108.376, lat: 22.811 }]
    const inst = UI.nanningMap(container, {
      token: 'STATIC',
      poi,
      fallbackTileUrl: 'http://10.0.0.9/tiles/{z}/{y}/{x}?key={token}',
      fallbackToken: 'FB',
      fallbackAttribution: '默认底图',
      onFallback,
    })
    await inst.ready
    expect(tileMapCalls[0]!.opts.poi).toEqual(poi)
    expect(tileMapCalls[0]!.opts.search).toBe(true)
    const layer = tileMapInstances[0]!.tileLayer
    layer.emit('tileerror'); layer.emit('tileerror'); layer.emit('tileerror')
    expect(inst.mode).toBe('fallback')
    expect(tileMapInstances[0]!.setTileUrl).toHaveBeenLastCalledWith('http://10.0.0.9/tiles/{z}/{y}/{x}?key=FB')
    expect(tileMapInstances[0]!.destroy).not.toHaveBeenCalled()
    expect(tileMapCalls).toHaveLength(1)
    // POI 覆盖层独立于底图：降级不重建地图，addPoi 仍可用
    inst.addPoi({ name: '新增点', lon: 108.39, lat: 22.83 })
    expect(tileMapInstances[0]!.addPoi).toHaveBeenCalled()
    expect(onFallback).toHaveBeenCalledTimes(1)
    inst.destroy()
  })

  it('does not fetch or refresh when an explicit token is provided', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => '' }))
    const { UI, container, tileMapInstances } = createEnv(fetchMock)
    const inst = UI.nanningMap(container, { token: 'STATIC' })
    await inst.ready
    const layer = tileMapInstances[0]!.tileLayer
    layer.emit('tileerror'); layer.emit('tileerror'); layer.emit('tileerror')
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(inst.mode).toBe('fallback')
    // 显式令牌下手动重试重新探测候选并切回南宁底图，不请求令牌接口
    expect(await inst.retryNanning()).toBe(true)
    expect(inst.mode).toBe('nanning')
    expect(fetchMock).not.toHaveBeenCalled()
    inst.destroy()
  })
})
