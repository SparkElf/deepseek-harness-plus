import { afterEach, describe, expect, it } from 'vitest'
import { webcrypto } from 'node:crypto'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { createBridgeServer, normalizeBasePath, type BridgeServerRuntimeOptions } from './server.ts'
import { UserStore } from './store.ts'
import { BRIDGE_SCRIPT_VERSION, CLIENT_SOURCE, PWA_HEAD, PWA_INSTALL_SOURCE, PWA_MANIFEST, SHELL_GUARD_SOURCE, SOCKET_CLIENT_SOURCE, SW_SOURCE, clientSource, pwaHead, pwaManifest, shellGuardSource, swSource } from './phone.ts'
import { Script, createContext } from 'node:vm'

const open: Array<{ close: () => void }> = []
afterEach(() => { for (const entry of open.splice(0)) entry.close() })

/** Start the real server on an ephemeral port. */
const startServer = async (options: BridgeServerRuntimeOptions = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'bridge-pwa-'))
  const store = new UserStore(join(dir, 'users.json'), 'test-secret-at-least-16-chars')
  const server = createBridgeServer(store, options)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  open.push({ close: () => { server.close(); rmSync(dir, { recursive: true, force: true }) } })
  return 'http://127.0.0.1:' + String(port)
}

describe('Android app update feed', () => {
  const apkBytes = Buffer.from('fake-apk-body-for-update-feed')

  const startFeed = async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bridge-app-'))
    const appDir = join(dir, 'app')
    mkdirSync(appDir, { recursive: true })
    const manifest = {
      versionCode: 10,
      versionName: '0.1.9',
      apk: 'dsh-plus-personal-arm64-0.1.9.apk',
      size: apkBytes.length,
      sha256: createHash('sha256').update(apkBytes).digest('hex'),
    }
    writeFileSync(join(appDir, 'latest.json'), JSON.stringify(manifest))
    writeFileSync(join(appDir, manifest.apk), apkBytes)
    writeFileSync(join(dir, 'secret.txt'), 'do-not-leak')
    const base = await startServer({ appDir })
    open.push({ close: () => rmSync(dir, { recursive: true, force: true }) })
    return { base, manifest }
  }

  it('serves latest.json as no-store JSON and the APK with the package MIME type', async () => {
    const { base, manifest } = await startFeed()
    const json = await fetch(base + '/bridge/app/latest.json')
    expect(json.status).toBe(200)
    expect(json.headers.get('content-type')).toContain('application/json')
    expect(json.headers.get('cache-control')).toBe('no-store')
    expect(await json.json()).toEqual(manifest)

    const apk = await fetch(base + '/bridge/app/' + manifest.apk)
    expect(apk.status).toBe(200)
    expect(apk.headers.get('content-type')).toBe('application/vnd.android.package-archive')
    expect(apk.headers.get('content-length')).toBe(String(apkBytes.length))
    expect(Buffer.from(await apk.arrayBuffer())).toEqual(apkBytes)
  })

  it('answers HEAD without body and rejects non-GET/HEAD methods', async () => {
    const { base, manifest } = await startFeed()
    const head = await fetch(base + '/bridge/app/' + manifest.apk, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-length')).toBe(String(apkBytes.length))
    expect((await head.arrayBuffer()).byteLength).toBe(0)
    const post = await fetch(base + '/bridge/app/latest.json', { method: 'POST' })
    expect(post.status).toBe(405)
    expect(post.headers.get('allow')).toBe('GET, HEAD')
  })

  it('returns 404 JSON when the app directory or manifest is missing', async () => {
    const base = await startServer({ appDir: join(tmpdir(), 'definitely-missing-bridge-app-' + String(Date.now())) })
    const res = await fetch(base + '/bridge/app/latest.json')
    expect(res.status).toBe(404)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ error: 'not found' })
    const unconfigured = await startServer()
    expect((await fetch(unconfigured + '/bridge/app/latest.json')).status).toBe(404)
  })

  it('rejects traversal attempts and files outside latest.json / *.apk', async () => {
    const { base } = await startFeed()
    for (const path of [
      '/bridge/app/%2e%2e%2fsecret.txt',
      '/bridge/app/..%5csecret.txt',
      '/bridge/app/sub%2Ffile.apk',
      '/bridge/app/..%2Flatest.json',
      '/bridge/app/readme.txt',
      '/bridge/app/',
      '/bridge/app/%E0%A4%A',
    ]) {
      const res = await fetch(base + path)
      expect(res.status, path).toBe(404)
      expect(await res.text(), path).not.toContain('do-not-leak')
    }
  })
})

describe('phone PWA install surface', () => {
  it('serves a /bridge/-scoped manifest with install icons', async () => {
    const base = await startServer()
    const res = await fetch(base + '/bridge/manifest.webmanifest')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/manifest+json')
    const manifest = JSON.parse(await res.text()) as Record<string, unknown>
    expect(manifest.start_url).toBe('/bridge/')
    expect(manifest.scope).toBe('/bridge/')
    expect(manifest.display).toBe('standalone')
    expect(manifest.name).toBe('万相 Harness Mobile')
    expect(manifest.short_name).toBe('万相')
    expect((manifest.icons as Array<{ sizes: string }>).map(icon => icon.sizes)).toEqual(['192x192', '512x512', '512x512'])
  })

  it('serves the service worker under the /bridge/ scope and the install guide', async () => {
    const base = await startServer()
    const sw = await fetch(base + '/bridge/sw.js')
    expect(sw.status).toBe(200)
    expect(sw.headers.get('service-worker-allowed')).toBe('/bridge/')
    const guide = await fetch(base + '/bridge/pwa-install.js')
    expect(guide.status).toBe(200)
    expect(await guide.text()).toContain('beforeinstallprompt')
  })

  it('serves png icons for manifest and apple-touch-icon', async () => {
    const base = await startServer()
    for (const name of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']) {
      const res = await fetch(base + '/bridge/' + name)
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('image/png')
      expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(100)
    }
  })

  it('injects manifest/theme/apple-touch/install-guide into relayed HTML heads', () => {
    expect(PWA_HEAD).toContain('rel="manifest" href="/bridge/manifest.webmanifest"')
    expect(PWA_HEAD).toContain('rel="icon" type="image/svg+xml" href="/bridge/wanxiang-logo.svg"')
    expect(PWA_HEAD).toContain('rel="apple-touch-icon"')
    expect(PWA_HEAD).toContain('href="/bridge/apple-touch-icon.png"')
    expect(PWA_HEAD).toContain('/bridge/pwa-install.js?v=' + BRIDGE_SCRIPT_VERSION)
    expect(CLIENT_SOURCE).toContain("register('/sw.js', { scope: '/'")
    // SW scope '/' is an ancestor of the manifest start_url '/bridge/', so install
    // criteria hold while '/' navigations stay relay-forwarded (not Sub2API).
    expect(CLIENT_SOURCE).toContain("location.assign('/')")
  })

  it('SW source interpolates PWA_HEAD (no bare module identifier) and parses', () => {
    // The head-inject lives inside the SW template; a bare PWA_HEAD there is a
    // ReferenceError at SW runtime that kills every relayed HTML navigation.
    expect(SW_SOURCE).not.toMatch(/\bPWA_HEAD\b/)
    expect(SW_SOURCE).toContain('rel="manifest" href="/bridge/manifest.webmanifest"')
    expect(SW_SOURCE).toContain('/bridge/socket-client.js?v=' + BRIDGE_SCRIPT_VERSION)
    expect(SW_SOURCE).toContain('/bridge/shell-guard.js?v=' + BRIDGE_SCRIPT_VERSION)
    expect(() => new Script(SW_SOURCE)).not.toThrow()
  })

  it('serves the landing page with versioned bridge scripts', async () => {
    const base = await startServer()
    const res = await fetch(base + '/bridge/')
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('/bridge/shell-guard.js?v=' + BRIDGE_SCRIPT_VERSION)
    expect(html).toContain('/bridge/client.js?v=' + BRIDGE_SCRIPT_VERSION)
    expect(html).toContain('<title>万相 Harness Mobile</title>')
    expect(html).toContain('alt="万相"')
    expect(html).toContain('<span class="brandName">万相</span>')
    expect(html).not.toContain('deepseek-logo')
  })

  it('serves the Wanxiang logo as SVG and drops the DeepSeek logo route', async () => {
    const base = await startServer()
    const logo = await fetch(base + '/bridge/wanxiang-logo.svg')
    expect(logo.status).toBe(200)
    expect(logo.headers.get('content-type')).toContain('image/svg+xml')
    const svg = await logo.text()
    expect(svg).toContain('#3B82F6')
    expect(svg).toContain('fill="#FFFFFF"')
    expect((await fetch(base + '/bridge/deepseek-logo.svg')).status).toBe(404)
  })
})

describe('relay base path prefix', () => {
  it('normalizes the configured prefix and rejects malformed values', () => {
    expect(normalizeBasePath(undefined)).toBe('')
    expect(normalizeBasePath('')).toBe('')
    expect(normalizeBasePath(' / ')).toBe('')
    expect(normalizeBasePath('YJZS_TEST')).toBe('/YJZS_TEST')
    expect(normalizeBasePath('/YJZS_TEST/')).toBe('/YJZS_TEST')
    expect(normalizeBasePath('/a/b')).toBe('/a/b')
    expect(() => normalizeBasePath('/a//b')).toThrow()
    expect(() => normalizeBasePath('/a/../b')).toThrow()
    expect(() => normalizeBasePath('/a?x=1')).toThrow()
    expect(() => normalizeBasePath('http://host/x')).toThrow()
  })

  it('builds base-aware phone sources while the default export stays at root', () => {
    expect(pwaHead()).toBe(PWA_HEAD)
    expect(pwaManifest()).toBe(PWA_MANIFEST)
    expect(swSource()).toBe(SW_SOURCE)
    expect(clientSource()).toBe(CLIENT_SOURCE)
    expect(shellGuardSource()).toBe(SHELL_GUARD_SOURCE)

    const head = pwaHead('/YJZS_TEST')
    expect(head).toContain('rel="manifest" href="/YJZS_TEST/bridge/manifest.webmanifest"')
    expect(head).toContain('href="/YJZS_TEST/bridge/wanxiang-logo.svg"')
    expect(head).toContain('href="/YJZS_TEST/bridge/apple-touch-icon.png"')
    expect(head).toContain('/YJZS_TEST/bridge/pwa-install.js?v=' + BRIDGE_SCRIPT_VERSION)
    const manifest = JSON.parse(pwaManifest('/YJZS_TEST')) as Record<string, unknown>
    expect(manifest.start_url).toBe('/YJZS_TEST/bridge/')
    expect(manifest.scope).toBe('/YJZS_TEST/bridge/')
    expect((manifest.icons as Array<{ src: string }>).map(icon => icon.src)).toEqual([
      '/YJZS_TEST/bridge/icon-192.png',
      '/YJZS_TEST/bridge/icon-512.png',
      '/YJZS_TEST/bridge/icon-maskable-512.png',
    ])

    const sw = swSource('/YJZS_TEST')
    expect(sw).toContain("const BRIDGE_BASE = '/YJZS_TEST'")
    expect(sw).toContain("new WebSocket(location.origin.replace(/^http/, 'ws') + '/YJZS_TEST/ws/client')")
    expect(sw).toContain('href="/YJZS_TEST/bridge/manifest.webmanifest"')
    expect(sw).toContain('/YJZS_TEST/bridge/socket-client.js?v=' + BRIDGE_SCRIPT_VERSION)
    expect(sw).toContain('/YJZS_TEST/bridge/shell-guard.js?v=' + BRIDGE_SCRIPT_VERSION)
    expect(sw).toContain("const BRIDGE_STATIC_PREFIX = '/YJZS_TEST/bridge/'")
    expect(sw).toContain("url.pathname.startsWith('/YJZS_TEST/bridge') || url.pathname === '/YJZS_TEST/sw.js' || url.pathname.startsWith('/YJZS_TEST/ws')")
    expect(sw).toContain('src="/YJZS_TEST/bridge/wanxiang-logo.svg"')
    expect(sw).toContain('href="/YJZS_TEST/bridge/?revoked=1"')
    expect(sw).not.toMatch(/\bPWA_HEAD\b/)
    expect(() => new Script(sw)).not.toThrow()

    const client = clientSource('/YJZS_TEST')
    expect(client).toContain("register('/YJZS_TEST/sw.js', { scope: '/'")
    expect(client).toContain("location.assign('/YJZS_TEST/')")
    expect(client).toContain("fetch('/YJZS_TEST/bridge' + path")
    expect(client).toContain("target.pathname !== '/YJZS_TEST/bridge/'")
    expect(client).toContain("loadScannerScript('/YJZS_TEST/bridge/qr-scanner.js', 'QrScanner')")
    expect(client).toContain("loadScannerScript('/YJZS_TEST/bridge/zxing-reader.js', 'ZXingWASM')")
    expect(client).toContain("return '/YJZS_TEST/bridge/zxing-reader.wasm'")
    expect(client).toContain("location.origin.replace(/^http/, 'ws') + '/YJZS_TEST/ws/scanner'")
    expect(client).toContain("history.replaceState(null, '', '/YJZS_TEST/bridge/')")
    expect(() => new Script(client)).not.toThrow()

    const guard = shellGuardSource('/YJZS_TEST')
    expect(guard).toContain("fetch('/YJZS_TEST/bridge/api/push/register'")
    expect(guard).toContain("location.assign('/YJZS_TEST/')")
    expect(guard).toContain("location.pathname === '/YJZS_TEST/bridge/' || location.pathname === '/YJZS_TEST/bridge'")
    expect(() => new Script(guard)).not.toThrow()
  })

  it('serves every relay route under the configured prefix and rejects root paths', async () => {
    const base = await startServer({ basePath: '/YJZS_TEST' })
    const landing = await fetch(base + '/YJZS_TEST/bridge/')
    expect(landing.status).toBe(200)
    const html = await landing.text()
    expect(html).toContain('/YJZS_TEST/bridge/shell-guard.js?v=' + BRIDGE_SCRIPT_VERSION)
    expect(html).toContain('/YJZS_TEST/bridge/client.js?v=' + BRIDGE_SCRIPT_VERSION)
    expect(html).not.toContain('src="/bridge/')

    for (const path of ['/bridge/', '/sw.js', '/bridge/api/me', '/bridge/manifest.webmanifest']) {
      expect((await fetch(base + path)).status, path).toBe(404)
    }

    const client = await fetch(base + '/YJZS_TEST/bridge/client.js')
    expect(client.status).toBe(200)
    const clientBody = await client.text()
    expect(clientBody).toContain("register('/YJZS_TEST/sw.js', { scope: '/', updateViaCache: 'none' })")
    expect(clientBody).toContain("fetch('/YJZS_TEST/bridge' + path")
    expect(clientBody).toContain("location.assign('/YJZS_TEST/')")

    const guard = await fetch(base + '/YJZS_TEST/bridge/shell-guard.js')
    expect(guard.status).toBe(200)
    expect(await guard.text()).toContain("fetch('/YJZS_TEST/bridge/api/push/register'")

    const sw = await fetch(base + '/YJZS_TEST/sw.js')
    expect(sw.status).toBe(200)
    expect(sw.headers.get('service-worker-allowed')).toBe('/')
    const swBody = await sw.text()
    expect(swBody).toContain("const BRIDGE_BASE = '/YJZS_TEST'")
    expect(swBody).toContain('/YJZS_TEST/bridge/socket-client.js?v=' + BRIDGE_SCRIPT_VERSION)
    expect(() => new Script(swBody)).not.toThrow()

    const legacySw = await fetch(base + '/YJZS_TEST/bridge/sw.js')
    expect(legacySw.status).toBe(200)
    expect(legacySw.headers.get('service-worker-allowed')).toBe('/YJZS_TEST/bridge/')

    const manifest = await fetch(base + '/YJZS_TEST/bridge/manifest.webmanifest')
    expect(manifest.status).toBe(200)
    const manifestJson = JSON.parse(await manifest.text()) as Record<string, unknown>
    expect(manifestJson.start_url).toBe('/YJZS_TEST/bridge/')
    expect(manifestJson.scope).toBe('/YJZS_TEST/bridge/')

    const api = await fetch(base + '/YJZS_TEST/bridge/api/me')
    expect(api.status).toBe(401)
    expect(await api.json()).toEqual({ error: 'unknown token' })

    const scanner = await fetch(base + '/YJZS_TEST/bridge/qr-scanner.js')
    expect(scanner.status).toBe(200)
    expect(scanner.headers.get('content-type')).toContain('text/javascript')
    const icons = await fetch(base + '/YJZS_TEST/bridge/icon-192.png')
    expect(icons.status).toBe(200)
    expect(icons.headers.get('content-type')).toBe('image/png')
  })

  it('serves the update feed under the configured prefix', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bridge-prefixed-app-'))
    const appDir = join(dir, 'app')
    mkdirSync(appDir, { recursive: true })
    const manifest = { versionCode: 11, versionName: '0.2.1', apk: 'app.apk', size: 3, sha256: '0'.repeat(64) }
    writeFileSync(join(appDir, 'latest.json'), JSON.stringify(manifest))
    const base = await startServer({ basePath: '/YJZS_TEST', appDir })
    open.push({ close: () => rmSync(dir, { recursive: true, force: true }) })
    const res = await fetch(base + '/YJZS_TEST/bridge/app/latest.json')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(manifest)
    expect((await fetch(base + '/bridge/app/latest.json')).status).toBe(404)
  })
})

describe('shell guard push banners (vm)', () => {
  it('ignores turn-done banners from push.event and SW messages, keeping approval-needed and turn-failed', async () => {
    type GuardEl = {
      tagName: string
      id: string
      textContent: string
      style: { cssText: string }
      children: GuardEl[]
      parentNode: GuardEl | null
      onclick: (() => void) | null
      appendChild(child: GuardEl): GuardEl
      remove(): void
    }
    const makeEl = (tagName: string): GuardEl => {
      const el: GuardEl = {
        tagName,
        id: '',
        textContent: '',
        style: { cssText: '' },
        children: [],
        parentNode: null,
        onclick: null,
        appendChild(child) { child.parentNode = el; el.children.push(child); return child },
        remove() {
          if (el.parentNode) el.parentNode.children = el.parentNode.children.filter(child => child !== el)
          el.parentNode = null
        },
      }
      return el
    }
    const body = makeEl('body')
    const pushHandlers = new Map<string, (payload: unknown) => void>()
    const messageListeners: Array<(event: unknown) => void> = []
    const sandbox = {
      window: {
        dshNative: {
          on: (name: string, handler: (payload: unknown) => void) => { pushHandlers.set(name, handler) },
          request: async () => ({}),
        },
        addEventListener: () => {},
      },
      navigator: {
        language: 'zh-CN',
        serviceWorker: {
          controller: { postMessage: () => {} },
          addEventListener: (name: string, handler: (event: unknown) => void) => {
            if (name === 'message') messageListeners.push(handler)
          },
        },
      },
      document: {
        body,
        visibilityState: 'visible',
        createElement: makeEl,
        getElementById: (id: string) => body.children.find(child => child.id === id) ?? null,
        addEventListener: () => {},
      },
      location: { pathname: '/bridge/', assign: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
      sessionStorage: { getItem: () => null, setItem: () => {} },
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      console: { info: () => {}, error: () => {}, warn: () => {}, log: () => {} },
    }
    createContext(sandbox)
    new Script(SHELL_GUARD_SOURCE).runInContext(sandbox)
    for (let attempt = 0; attempt < 20 && !pushHandlers.has('push.event'); attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 0))
    }
    const onPush = pushHandlers.get('push.event')
    expect(typeof onPush).toBe('function')
    const bannerText = (): string | undefined => {
      const banner = sandbox.document.getElementById('dshmb-push-banner')
      return banner?.children[0]?.textContent
    }

    onPush?.({ kind: 'turn-done' })
    expect(sandbox.document.getElementById('dshmb-push-banner')).toBeNull()
    expect(SHELL_GUARD_SOURCE).not.toContain('任务完成')
    expect(SHELL_GUARD_SOURCE).not.toContain('Task completed')

    onPush?.({ kind: 'approval-needed' })
    expect(bannerText()).toBe('需要你的审批')
    onPush?.({ kind: 'turn-failed' })
    expect(bannerText()).toBe('任务失败')

    // SW notify path applies the same filter to legacy turn-done broadcasts.
    for (const listener of messageListeners) listener({ data: { type: 'dsh-mobile-bridge:push', payload: { kind: 'turn-done' } } })
    expect(bannerText()).toBe('任务失败')
  })
})

/** Minimal DOM element stub: only what the install guide touches. */
type StubElement = {
  tagName: string
  id: string
  textContent: string
  style: { cssText: string }
  children: StubElement[]
  parent: StubElement | null
  onclick: ((event?: { target?: StubElement; stopPropagation?: () => void }) => void) | null
  appendChild(child: StubElement): StubElement
  remove(): void
}

function makeElement(tagName: string): StubElement {
  const el: StubElement = {
    tagName,
    id: '',
    textContent: '',
    style: { cssText: '' },
    children: [],
    parent: null,
    onclick: null,
    appendChild(child) { child.parent = el; el.children.push(child); return child },
    remove() {
      if (el.parent) el.parent.children = el.parent.children.filter(child => child !== el)
      el.parent = null
    },
  }
  return el
}

const UA = {
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  ipadMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1',
  desktopFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0',
}

/** Run the real install guide in a vm with a stub DOM; returns observation handles. */
function runInstallGuide(opts: { ua: string; standalone?: boolean; iosStandalone?: boolean; installed?: boolean; dismissed?: boolean; touchPoints?: number; bodyReady?: boolean }) {
  const windowListeners = new Map<string, Array<(event: unknown) => void>>()
  const docListeners = new Map<string, Array<() => void>>()
  const storage = new Map<string, string>()
  if (opts.installed) storage.set('dsh-bridge-pwa-installed', '1')
  if (opts.dismissed) storage.set('dsh-bridge-pwa-dismissed', '1')
  const body = makeElement('body')
  const doc = {
    body: opts.bodyReady === false ? null : body,
    createElement: makeElement,
    addEventListener: (name: string, fn: () => void) => {
      const list = docListeners.get(name) ?? []
      list.push(fn)
      docListeners.set(name, list)
    },
  }
  const sandbox = {
    window: {
      matchMedia: (query: string) => ({ matches: query === '(display-mode: standalone)' && opts.standalone === true }),
      addEventListener: (name: string, fn: (event: unknown) => void) => {
        const list = windowListeners.get(name) ?? []
        list.push(fn)
        windowListeners.set(name, list)
      },
    },
    navigator: { userAgent: opts.ua, standalone: opts.iosStandalone === true ? true : undefined, maxTouchPoints: opts.touchPoints ?? 0 },
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value) },
    },
    document: doc,
  }
  createContext(sandbox)
  new Script(PWA_INSTALL_SOURCE).runInContext(sandbox)
  const textOf = (el: StubElement): string => el.textContent + el.children.map(textOf).join('')
  return {
    body,
    storage,
    fire: (name: string, event: unknown) => { for (const fn of windowListeners.get(name) ?? []) fn(event) },
    domReady: () => { doc.body = body; for (const fn of docListeners.get('DOMContentLoaded') ?? []) fn() },
    findBtn: () => body.children.find(child => child.id === 'dsh-pwa-install-btn'),
    findClose: () => body.children.find(child => child.id === 'dsh-pwa-install-close'),
    findGuide: () => body.children.find(child => child.id === 'dsh-pwa-guide'),
    guideText: () => { const guide = body.children.find(child => child.id === 'dsh-pwa-guide'); return guide ? textOf(guide) : '' },
  }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('PWA install entry behavior (vm)', () => {
  it('shows the floating button on load without any beforeinstallprompt', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome })
    const btn = guide.findBtn()
    expect(btn).toBeDefined()
    expect(btn?.textContent).toBe('安装到主屏幕')
    expect(btn?.style.cssText).toContain('position:fixed')
    expect(guide.findGuide()).toBeUndefined()
  })

  it('defers the button to DOMContentLoaded when injected into <head> before body exists', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome, bodyReady: false })
    expect(guide.findBtn()).toBeUndefined()
    guide.domReady()
    expect(guide.findBtn()).toBeDefined()
  })

  it('click without a deferred prompt opens the iOS Safari share-sheet steps', () => {
    const guide = runInstallGuide({ ua: UA.iphoneSafari })
    guide.findBtn()?.onclick?.()
    const text = guide.guideText()
    expect(text).toContain('添加到主屏幕')
    expect(text).toContain('分享')
    expect(text).not.toContain('请先在 Safari 中打开本页')
    expect(guide.findGuide()?.style.cssText).toContain('position:fixed')
  })

  it('treats iPadOS masquerading as Macintosh as iOS', () => {
    const guide = runInstallGuide({ ua: UA.ipadMac, touchPoints: 5 })
    guide.findBtn()?.onclick?.()
    expect(guide.guideText()).toContain('分享')
  })

  it('tells iOS non-Safari browsers to open Safari first', () => {
    const guide = runInstallGuide({ ua: UA.iphoneChrome })
    guide.findBtn()?.onclick?.()
    expect(guide.guideText()).toContain('请先在 Safari 中打开本页')
  })

  it('click without a deferred prompt opens the Android Chrome ⋮ menu steps', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome })
    guide.findBtn()?.onclick?.()
    const text = guide.guideText()
    expect(text).toContain('安装应用')
    expect(text).toContain('⋮')
    expect(text).toContain('添加到主屏幕')
  })

  it('other browsers get the switch-to-Chrome/Safari guidance', () => {
    const guide = runInstallGuide({ ua: UA.desktopFirefox })
    guide.findBtn()?.onclick?.()
    const text = guide.guideText()
    expect(text).toContain('Chrome')
    expect(text).toContain('Safari')
  })

  it('知道了 closes the overlay AND dismisses the floating entry persistently', () => {
    const guide = runInstallGuide({ ua: UA.desktopFirefox })
    guide.findBtn()?.onclick?.()
    const overlay = guide.findGuide()
    expect(overlay).toBeDefined()
    const ok = overlay?.children[0]?.children.find(child => child.tagName === 'button')
    ok?.onclick?.()
    expect(guide.findGuide()).toBeUndefined()
    expect(guide.findBtn()).toBeUndefined()
    expect(guide.findClose()).toBeUndefined()
    expect(guide.storage.get('dsh-bridge-pwa-dismissed')).toBe('1')
  })

  it('a persisted dismissed flag hides the entry on later loads', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome, dismissed: true })
    expect(guide.findBtn()).toBeUndefined()
    expect(guide.findClose()).toBeUndefined()
  })

  it('after dismissal a later beforeinstallprompt does not recreate the button', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome })
    guide.findBtn()?.onclick?.()
    guide.findGuide()?.children[0]?.children.find(child => child.tagName === 'button')?.onclick?.()
    expect(guide.findBtn()).toBeUndefined()
    guide.fire('beforeinstallprompt', { preventDefault: () => {}, prompt: () => {}, userChoice: Promise.resolve({ outcome: 'accepted' }) })
    expect(guide.findBtn()).toBeUndefined()
    expect(guide.findGuide()).toBeUndefined()
  })

  it('after dismissal DOMContentLoaded does not recreate the button', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome, dismissed: true, bodyReady: false })
    guide.domReady()
    expect(guide.findBtn()).toBeUndefined()
  })

  it('the × close affordance dismisses the entry without opening the guide', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome })
    const close = guide.findClose()
    expect(close).toBeDefined()
    expect(close?.textContent).toBe('×')
    close?.onclick?.({ stopPropagation: () => {} })
    expect(guide.findBtn()).toBeUndefined()
    expect(guide.findClose()).toBeUndefined()
    expect(guide.findGuide()).toBeUndefined()
    expect(guide.storage.get('dsh-bridge-pwa-dismissed')).toBe('1')
  })

  it('clicking the overlay backdrop dismisses the entry', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome })
    guide.findBtn()?.onclick?.()
    const overlay = guide.findGuide()
    expect(overlay).toBeDefined()
    overlay?.onclick?.({ target: overlay })
    expect(guide.findGuide()).toBeUndefined()
    expect(guide.findBtn()).toBeUndefined()
    expect(guide.storage.get('dsh-bridge-pwa-dismissed')).toBe('1')
  })

  it('clicking inside the guide card does not dismiss', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome })
    guide.findBtn()?.onclick?.()
    const overlay = guide.findGuide()
    const card = overlay?.children[0]
    overlay?.onclick?.({ target: card })
    expect(guide.findGuide()).toBeDefined()
    expect(guide.findBtn()).toBeDefined()
    expect(guide.storage.get('dsh-bridge-pwa-dismissed')).toBeUndefined()
  })

  it('the guide says installation stays available from the browser menu', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome })
    guide.findBtn()?.onclick?.()
    expect(guide.guideText()).toContain('浏览器菜单')
    expect(guide.guideText()).toContain('不再显示此按钮')
  })

  it('standalone display mode hides the entry entirely', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome, standalone: true })
    expect(guide.findBtn()).toBeUndefined()
  })

  it('iOS navigator.standalone hides the entry entirely', () => {
    const guide = runInstallGuide({ ua: UA.iphoneSafari, iosStandalone: true })
    expect(guide.findBtn()).toBeUndefined()
  })

  it('a persisted installed flag hides the entry on later loads', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome, installed: true })
    expect(guide.findBtn()).toBeUndefined()
  })

  it('a captured beforeinstallprompt installs in one tap without the overlay', async () => {
    const guide = runInstallGuide({ ua: UA.androidChrome })
    let prompted = 0
    let prevented = 0
    guide.fire('beforeinstallprompt', {
      preventDefault: () => { prevented += 1 },
      prompt: () => { prompted += 1 },
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    })
    expect(prevented).toBe(1)
    guide.findBtn()?.onclick?.()
    expect(prompted).toBe(1)
    expect(guide.findGuide()).toBeUndefined()
    await flush()
    expect(guide.findBtn()).toBeUndefined()
    expect(guide.storage.get('dsh-bridge-pwa-installed')).toBe('1')
  })

  it('a dismissed prompt keeps the button for a retry', async () => {
    const guide = runInstallGuide({ ua: UA.androidChrome })
    guide.fire('beforeinstallprompt', {
      preventDefault: () => {},
      prompt: () => {},
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    })
    guide.findBtn()?.onclick?.()
    await flush()
    expect(guide.findBtn()).toBeDefined()
  })

  it('appinstalled hides the button and persists the installed flag', () => {
    const guide = runInstallGuide({ ua: UA.androidChrome })
    expect(guide.findBtn()).toBeDefined()
    guide.fire('appinstalled', undefined)
    expect(guide.findBtn()).toBeUndefined()
    expect(guide.storage.get('dsh-bridge-pwa-installed')).toBe('1')
    const reload = runInstallGuide({ ua: UA.androidChrome, installed: true })
    expect(reload.findBtn()).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// Service-worker decrypted-asset CacheStorage behavior (vm).
// The SW is run verbatim against a mock CacheStorage + auto-opening WebSocket;
// the test plays the blind relay peer, decrypting each request frame and
// encrypting a response frame with the same pair key the SW derives.
// ---------------------------------------------------------------------------

const te = new TextEncoder()
const td = new TextDecoder()
function toB64(bytes: Uint8Array): string { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s) }
function fromB64(value: string): Uint8Array { const raw = atob(value); const out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i); return out }
async function peerKey(pair: { k?: string; s: string }): Promise<CryptoKey> {
  const material = await webcrypto.subtle.importKey('raw', te.encode('dsh-mobile-bridge/v1:' + (pair.k ?? '') + ':' + pair.s), 'HKDF', false, ['deriveKey'])
  return webcrypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('dsh-mobile-bridge'), info: new Uint8Array(0) }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
async function peerEncrypt(key: CryptoKey, value: unknown): Promise<string> {
  const nonce = webcrypto.getRandomValues(new Uint8Array(12))
  const ct = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, te.encode(JSON.stringify(value)))
  const out = new Uint8Array(12 + ct.byteLength); out.set(nonce, 0); out.set(new Uint8Array(ct), 12)
  return toB64(out)
}
async function peerDecrypt(key: CryptoKey, blob: string): Promise<any> {
  const raw = fromB64(blob)
  const pt = await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, key, raw.slice(12))
  return JSON.parse(td.decode(pt))
}
async function bucketName(pair: { k?: string; s: string }): Promise<string> {
  const digest = await webcrypto.subtle.digest('SHA-256', te.encode('dsh-mobile-bridge/assets/v1:' + (pair.k ?? '') + ':' + pair.s))
  return 'dshmb-assets-' + Array.from(new Uint8Array(digest)).slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('')
}
const textFrame = (text: string, type = 'text/javascript') => ({ status: 200, headers: { 'content-type': type }, body: toB64(te.encode(text)) })

type SwSocket = { url: string; sent: string[]; onopen: (() => void) | null; onerror: (() => void) | null; onclose: ((event: { code: number }) => void) | null; onmessage: ((event: { data: string }) => void) | null; send(data: string): void; close(code?: number, reason?: string): void }
type SwEnv = ReturnType<typeof makeSwEnv>

function makeSwEnv(base = '') {
  const stores = new Map<string, Map<string, Response>>()
  const cacheLog = { put: [] as Array<{ name: string; key: string }>, deleted: [] as string[], opened: [] as string[] }
  const caches = {
    async open(name: string) {
      cacheLog.opened.push(name)
      if (!stores.has(name)) stores.set(name, new Map())
      const store = stores.get(name)!
      return {
        async match(key: string) { const hit = store.get(key); return hit ? hit.clone() : undefined },
        async put(key: string, response: Response) { store.set(key, response.clone()); cacheLog.put.push({ name, key }) },
      }
    },
    async keys() { return [...stores.keys()] },
    async delete(name: string) { cacheLog.deleted.push(name); return stores.delete(name) },
  }
  const handlers: Record<string, Array<(event: any) => void>> = {}
  const sockets: SwSocket[] = []
  const frames: Array<{ socket: SwSocket; data: string }> = []
  const errors: string[] = []
  const fetchCalls: Array<{ url: string; cache?: string }> = []
  let fetchImpl: (input: any, init?: any) => Promise<Response> = async () => { throw new Error('unexpected network fetch') }
  const timers = new Map<number, { fn: () => void; ms: number }>()
  let timerSeq = 0
  const fakeSetTimeout = (fn: () => void, ms: number) => { const id = ++timerSeq; timers.set(id, { fn, ms }); return id }
  const fakeClearTimeout = (id: number) => { timers.delete(id) }
  const env = {
    stores, cacheLog, sockets, frames, errors, fetchCalls, handlers, timers,
    pair: { k: 'passphrase', s: 'pair-secret-A' } as { k?: string; s: string; streamOpenTimeoutMs?: number },
    sentCount: () => frames.length,
    lastSocket: () => sockets[sockets.length - 1],
    fire: (name: string, event: any) => { for (const fn of handlers[name] ?? []) fn(event) },
    setFetch: (impl: (input: any, init?: any) => Promise<Response>) => { fetchImpl = impl },
    sandbox: null as any,
  }
  class FakeWebSocket implements SwSocket {
    url: string
    sent: string[] = []
    onopen: (() => void) | null = null
    onerror: (() => void) | null = null
    onclose: ((event: { code: number }) => void) | null = null
    onmessage: ((event: { data: string }) => void) | null = null
    constructor(url: string) { this.url = url; sockets.push(this); queueMicrotask(() => this.onopen?.()) }
    send(data: string) { this.sent.push(data); frames.push({ socket: this, data }) }
    close(code?: number) { this.onclose?.({ code: code ?? 1000 }) }
  }
  const selfStub = {
    addEventListener: (name: string, fn: (event: any) => void) => { (handlers[name] ??= []).push(fn) },
    skipWaiting: () => {},
    clients: { claim: async () => {}, matchAll: async () => [] },
  }
  const sandbox: any = {
    URL, Headers, Response, Request, TextEncoder, TextDecoder, Blob, Uint8Array, ArrayBuffer, ReadableStream, DecompressionStream,
    crypto: webcrypto, btoa, atob, setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout, queueMicrotask,
    WebSocket: FakeWebSocket, caches, self: selfStub, location: { origin: 'https://relay.example' },
    fetch: (input: any, init?: any) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.url, cache: init && init.cache })
      return fetchImpl(input, init)
    },
    console: { error: (...a: unknown[]) => errors.push(a.map(String).join(' ')), info: () => {}, log: () => {}, warn: () => {} },
  }
  createContext(sandbox)
  new Script(swSource(base)).runInContext(sandbox)
  env.sandbox = sandbox
  return env
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

async function swPair(env: SwEnv, pair: { k?: string; s: string; streamOpenTimeoutMs?: number }) {
  env.pair = pair
  const waits: Array<Promise<unknown>> = []
  const ready: unknown[] = []
  env.fire('message', { data: { type: 'pair', pair }, ports: [{ postMessage: (m: unknown) => ready.push(m) }], waitUntil: (p: Promise<unknown>) => waits.push(p) })
  // 配对即预取核心资产：扮演中继应答预取往返，直到全部 waitUntil 落定。
  const key = await peerKey(pair)
  let fi = env.frames.length
  const settled = waits.map(() => ({ done: false }))
  waits.forEach((promise, index) => promise.then(() => { settled[index].done = true }, () => { settled[index].done = true }))
  for (let i = 0; i < 400 && !settled.every(entry => entry.done); i += 1) {
    await tick()
    while (fi < env.frames.length) {
      const { socket, data } = env.frames[fi]; fi += 1
      const frame = JSON.parse(data)
      const blob = await peerEncrypt(key, textFrame('<html><head></head><body></body></html>', 'text/html; charset=utf-8'))
      socket.onmessage?.({ data: JSON.stringify({ id: frame.id, blob }) })
    }
  }
  await Promise.all(waits)
  return ready
}

function swRequest(url: string, opts: { method?: string; accept?: string; mode?: string; cache?: string; range?: string } = {}) {
  const headers = new Headers({ accept: opts.accept ?? '*/*' })
  if (opts.range) headers.set('range', opts.range)
  return { url, method: opts.method ?? 'GET', mode: opts.mode ?? 'cors', cache: opts.cache ?? 'default', headers, arrayBuffer: async () => new ArrayBuffer(0) }
}

/** Fire one fetch and play the relay peer until the response (and any background wait) settles. */
async function swFetch(env: SwEnv, request: ReturnType<typeof swRequest>, responder: (req: any) => { status: number; headers: Record<string, string>; body: string; compression?: string }) {
  let response: Promise<Response> | undefined
  const waits: Array<{ settled: boolean }> = []
  let primarySettled = false
  env.fire('fetch', {
    request,
    respondWith: (p: Promise<Response>) => { response = p; p.then(() => { primarySettled = true }, () => { primarySettled = true }) },
    waitUntil: (p: Promise<unknown>) => { const w = { settled: false }; waits.push(w); p.then(() => { w.settled = true }, () => { w.settled = true }) },
  })
  const key = await peerKey(env.pair)
  let fi = env.frames.length
  let firstReq: any = null
  for (let i = 0; i < 400; i += 1) {
    await tick()
    while (fi < env.frames.length) {
      const { socket, data } = env.frames[fi]; fi += 1
      const frame = JSON.parse(data)
      const decoded = await peerDecrypt(key, frame.blob)
      if (firstReq === null) firstReq = decoded
      const blob = await peerEncrypt(key, responder(decoded))
      socket.onmessage?.({ data: JSON.stringify({ id: frame.id, blob }) })
    }
    if (primarySettled && waits.every(w => w.settled)) break
  }
  if (!response) throw new Error('respondWith was not called')
  const resolved = await response
  return { response: resolved, req: firstReq }
}

describe('SW decrypted-asset CacheStorage (vm)', () => {
  it('caches a decrypted static asset then serves the second load with zero network', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    const url = 'https://relay.example/assets/index-BxK3j9.js'
    const first = await swFetch(env, swRequest(url), () => textFrame('console.log("asset-v1")'))
    expect(first.req.path).toBe('/assets/index-BxK3j9.js')
    expect(await first.response.text()).toContain('asset-v1')
    const bucket = await bucketName(env.pair)
    expect(env.cacheLog.put).toContainEqual({ name: bucket, key: url })
    const sentAfterFirst = env.sentCount()
    const socketsAfterFirst = env.sockets.length
    const second = await swFetch(env, swRequest(url), () => { throw new Error('cache hit must not reach the relay') })
    expect(await second.response.text()).toContain('asset-v1')
    expect(second.req).toBeNull()
    expect(env.sentCount()).toBe(sentAfterFirst)
    expect(env.sockets.length).toBe(socketsAfterFirst)
    expect(env.errors).toEqual([])
  })

  it('never caches API GET or any POST', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    const sentBaseline = env.sentCount()
    const putBaseline = env.cacheLog.put.length
    const api = await swFetch(env, swRequest('https://relay.example/api/me', { accept: 'application/json' }), () => textFrame('{"ok":true}', 'application/json'))
    expect(api.req.path).toBe('/api/me')
    await swFetch(env, swRequest('https://relay.example/api/login/bridge', { method: 'POST', accept: 'application/json' }), () => textFrame('{"ok":true}', 'application/json'))
    expect(env.cacheLog.put.slice(putBaseline).filter(entry => entry.name.startsWith('dshmb-assets-'))).toEqual([])
    expect(env.sentCount() - sentBaseline).toBe(2)
  })

  it('caches plugin combo bundles (?? URLs) cache-first for offline boot', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    const url = 'http://localhost/plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=abc123'
    const first = await swFetch(env, swRequest(url), () => textFrame('module-bundle-v1', 'text/javascript'))
    expect(first.req.path).toBe('/plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=abc123')
    const bucket = await bucketName(env.pair)
    expect(env.cacheLog.put).toContainEqual({ name: bucket, key: url })
    const second = await swFetch(env, swRequest(url), () => { throw new Error('combo hit must not reach the relay') })
    expect(await second.response.text()).toContain('module-bundle-v1')
  })

  it('does not cache non-200 or range responses', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    const putBaseline = env.cacheLog.put.length
    await swFetch(env, swRequest('https://relay.example/assets/missing.js'), () => ({ status: 404, headers: { 'content-type': 'text/plain' }, body: toB64(te.encode('nope')) }))
    await swFetch(env, swRequest('https://relay.example/assets/big.js', { range: 'bytes=0-99' }), () => ({ status: 206, headers: { 'content-type': 'text/javascript' }, body: toB64(te.encode('partial')) }))
    expect(env.cacheLog.put.slice(putBaseline).filter(entry => entry.name.startsWith('dshmb-assets-'))).toEqual([])
  })

  it('pair-key rotation prunes the old bucket and re-fetches into a new one', async () => {
    const env = makeSwEnv()
    const pairA = { k: 'passphrase', s: 'pair-secret-A' }
    const pairB = { k: 'passphrase', s: 'pair-secret-B' }
    await swPair(env, pairA)
    const url = 'https://relay.example/assets/index-BxK3j9.js'
    await swFetch(env, swRequest(url), () => textFrame('asset-A'))
    const bucketA = await bucketName(pairA)
    const bucketB = await bucketName(pairB)
    expect(bucketA).not.toBe(bucketB)
    expect(env.stores.has(bucketA)).toBe(true)
    await swPair(env, pairB)
    expect(env.cacheLog.deleted).toContain(bucketA)
    expect(env.stores.has(bucketA)).toBe(false)
    const sentBefore = env.sentCount()
    const refetch = await swFetch(env, swRequest(url), () => textFrame('asset-B'))
    expect(await refetch.response.text()).toContain('asset-B')
    expect(env.sentCount()).toBeGreaterThan(sentBefore)
    expect(env.cacheLog.put).toContainEqual({ name: bucketB, key: url })
    const hit = await swFetch(env, swRequest(url), () => { throw new Error('rotated bucket hit must not reach the relay') })
    expect(await hit.response.text()).toContain('asset-B')
  })

  it('un-versioned HTML shell is stale-while-revalidate: cached render + background refresh', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    // 预取已缓存 '/' 壳；SWR 行为用另一个未版本化 HTML 路径验证。
    const shell = () => swRequest('https://relay.example/shell.html', { mode: 'navigate', accept: 'text/html' })
    const first = await swFetch(env, shell(), () => textFrame('<html><head></head><body>shell-v1</body></html>', 'text/html; charset=utf-8'))
    expect(await first.response.text()).toContain('shell-v1')
    const bucket = await bucketName(env.pair)
    expect(env.cacheLog.put).toContainEqual({ name: bucket, key: 'https://relay.example/shell.html' })
    const sentBefore = env.sentCount()
    const second = await swFetch(env, shell(), () => textFrame('<html><head></head><body>shell-v2</body></html>', 'text/html; charset=utf-8'))
    const rendered = await second.response.text()
    expect(rendered).toContain('shell-v1')
    expect(rendered).toContain('rel="manifest"')
    expect(env.sentCount()).toBeGreaterThan(sentBefore)
    const stored = env.stores.get(bucket)!.get('https://relay.example/shell.html')!
    expect(await stored.text()).toContain('shell-v2')
  })

  it('versioned HTML shell is cache-first with no background round trip', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    const url = 'https://relay.example/index.html?rev=deadbeef'
    const req = () => swRequest(url, { mode: 'navigate', accept: 'text/html' })
    await swFetch(env, req(), () => textFrame('<html><head></head><body>rev-v1</body></html>', 'text/html; charset=utf-8'))
    const sentBefore = env.sentCount()
    const second = await swFetch(env, req(), () => { throw new Error('versioned shell hit must not revalidate') })
    expect(await second.response.text()).toContain('rev-v1')
    expect(env.sentCount()).toBe(sentBefore)
  })

  it('a revoked device is served the offline page, never the cached asset', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    const url = 'https://relay.example/assets/index-BxK3j9.js'
    await swFetch(env, swRequest(url), () => textFrame('asset-v1'))
    await swFetch(env, swRequest('https://relay.example/', { mode: 'navigate', accept: 'text/html' }), () => textFrame('<html><head></head><body>shell</body></html>', 'text/html; charset=utf-8'))
    env.lastSocket().onclose?.({ code: 4003 })
    await tick()
    const sentBefore = env.sentCount()
    const nav = await swFetch(env, swRequest('https://relay.example/', { mode: 'navigate', accept: 'text/html' }), () => { throw new Error('revoked must not relay') })
    expect(await nav.response.text()).toContain('此设备已下线')
    expect(env.sentCount()).toBe(sentBefore)
  })

  it('leaves /bridge pages, /sw.js and /ws on the network (respondWith not called)', () => {
    const env = makeSwEnv()
    let called = 0
    // /bridge/ landing page and API stay on the network; the static bridge
    // scripts (client.js/socket-client.js/...) are intentionally cached instead.
    for (const path of ['/bridge/', '/bridge/api/me', '/sw.js', '/ws/client']) {
      env.fire('fetch', { request: swRequest('https://relay.example' + path), respondWith: () => { called += 1 }, waitUntil: () => {} })
    }
    expect(called).toBe(0)
  })

  it('revalidates bridge static scripts network-first and falls back to the cached copy offline', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    const url = 'http://localhost/bridge/socket-client.js?v=2'
    const script = (text: string) => new Response(text, { status: 200, headers: { 'content-type': 'text/javascript' } })
    env.setFetch(async () => script('socket-v2'))
    const first = await swFetch(env, swRequest(url), () => { throw new Error('bridge scripts must not relay') })
    expect(await first.response.text()).toContain('socket-v2')
    expect(env.fetchCalls.at(-1)).toEqual({ url, cache: 'no-store' })
    const bucket = await bucketName(env.pair)
    expect(env.cacheLog.put).toContainEqual({ name: bucket, key: url })

    // A deployed update reaches the next load on the same versioned URL.
    env.setFetch(async () => script('socket-v3'))
    const second = await swFetch(env, swRequest(url), () => { throw new Error('bridge scripts must not relay') })
    expect(await second.response.text()).toContain('socket-v3')
    // Offline: the network fetch rejects and the cached copy serves the page.
    env.setFetch(async () => { throw new Error('offline') })
    const offline = await swFetch(env, swRequest(url), () => { throw new Error('bridge scripts must not relay') })
    expect(await offline.response.text()).toContain('socket-v3')

    // The cache key includes the query, so a bumped version is a distinct entry.
    const bumped = 'http://localhost/bridge/socket-client.js?v=3'
    env.setFetch(async () => script('socket-v4'))
    const next = await swFetch(env, swRequest(bumped), () => { throw new Error('bridge scripts must not relay') })
    expect(await next.response.text()).toContain('socket-v4')
    expect(env.cacheLog.put).toContainEqual({ name: bucket, key: bumped })
    expect(env.stores.get(bucket)!.has(url)).toBe(true)
  })
})

describe('SW prefixed relay base path (vm)', () => {
  it('strips the base prefix from relayed HTTP paths and keeps root-absolute paths intact', async () => {
    const env = makeSwEnv('/YJZS_TEST')
    await swPair(env, env.pair)

    const prefixedAsset = await swFetch(env, swRequest('https://relay.example/YJZS_TEST/assets/app.js'), () => textFrame('asset-base'))
    expect(env.sockets.at(-1)?.url).toBe('wss://relay.example/YJZS_TEST/ws/client')
    expect(prefixedAsset.req.path).toBe('/assets/app.js')
    expect(await prefixedAsset.response.text()).toContain('asset-base')
    expect(env.cacheLog.put).toContainEqual({ name: await bucketName(env.pair), key: 'https://relay.example/assets/app.js' })

    const prefixedApi = await swFetch(env, swRequest('https://relay.example/YJZS_TEST/api/me', { accept: 'application/json' }), () => textFrame('{"ok":true}', 'application/json'))
    expect(prefixedApi.req.path).toBe('/api/me')

    const rootApi = await swFetch(env, swRequest('https://relay.example/api/me', { accept: 'application/json' }), () => textFrame('{"ok":true}', 'application/json'))
    expect(rootApi.req.path).toBe('/api/me')

    const shell = await swFetch(env, swRequest('https://relay.example/YJZS_TEST/index.html', { mode: 'navigate', accept: 'text/html' }), () => textFrame('<html><head></head><body>base-shell</body></html>', 'text/html; charset=utf-8'))
    expect(shell.req.path).toBe('/index.html')
    expect(await shell.response.text()).toContain('/YJZS_TEST/bridge/socket-client.js?v=' + BRIDGE_SCRIPT_VERSION)

    const cached = await swFetch(env, swRequest('https://relay.example/YJZS_TEST/assets/app.js'), () => { throw new Error('cache hit must not reach the relay') })
    expect(await cached.response.text()).toContain('asset-base')
    expect(cached.req).toBeNull()
  })

  it('caches base-prefixed bridge static scripts network-first', async () => {
    const env = makeSwEnv('/YJZS_TEST')
    await swPair(env, env.pair)
    const url = 'https://relay.example/YJZS_TEST/bridge/socket-client.js?v=' + BRIDGE_SCRIPT_VERSION
    env.setFetch(async () => new Response('socket-base', { status: 200, headers: { 'content-type': 'text/javascript' } }))
    const first = await swFetch(env, swRequest(url), () => { throw new Error('bridge scripts must not relay') })
    expect(await first.response.text()).toContain('socket-base')
    expect(env.fetchCalls.at(-1)).toEqual({ url, cache: 'no-store' })
    expect(env.cacheLog.put).toContainEqual({ name: await bucketName(env.pair), key: url })
  })

  it('leaves base-prefixed bridge pages, sw.js and ws on the network', () => {
    const env = makeSwEnv('/YJZS_TEST')
    let called = 0
    for (const path of ['/YJZS_TEST/bridge/', '/YJZS_TEST/bridge/api/me', '/YJZS_TEST/sw.js', '/YJZS_TEST/ws/client']) {
      env.fire('fetch', { request: swRequest('https://relay.example' + path), respondWith: () => { called += 1 }, waitUntil: () => {} })
    }
    expect(called).toBe(0)
  })

  it('strips the base prefix from application websocket paths', async () => {
    const env = makeSwEnv('/YJZS_TEST')
    await swPair(env, env.pair)
    const port = swPort()
    const { frame, req, key } = await swOpenFrame(env, { path: '/YJZS_TEST/api/stream?x=1', protocols: [] }, port)
    expect(req.kind).toBe('websocket-open')
    expect(req.path).toBe('/api/stream?x=1')
    const blob = await peerEncrypt(key, { kind: 'websocket-open', protocol: '' })
    env.lastSocket().onmessage?.({ data: JSON.stringify({ id: frame.id, blob }) })
    await tick(); await tick()
    env.fire('message', { data: { type: 'network-state', state: 'offline' } })
  })
})

// ---------------------------------------------------------------------------
// Application-WS open-handshake timeout (slow mobile link resilience).
// ---------------------------------------------------------------------------

function swPort() {
  const received: any[] = []
  return {
    received,
    closed: false,
    onmessage: null as any,
    start() {},
    postMessage(message: any) { received.push(message) },
    close() { this.closed = true },
  }
}

/** Fire an application-websocket open and pump until the open request frame hits the relay. */
async function swOpenFrame(env: SwEnv, command: Record<string, unknown>, port: ReturnType<typeof swPort>) {
  env.fire('message', { data: { type: 'application-websocket', ...command }, ports: [port], waitUntil: () => {} })
  const key = await peerKey(env.pair)
  let frame: any = null
  for (let i = 0; i < 200 && !frame; i += 1) {
    await tick()
    const last = env.frames[env.frames.length - 1]
    if (last) frame = JSON.parse(last.data)
  }
  if (!frame) throw new Error('open frame was never sent')
  const req = await peerDecrypt(key, frame.blob)
  return { frame, req, key }
}

describe('SW application-WS open timeout (vm)', () => {
  it('defaults the open handshake to 15s and clears the timer once opened', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    const port = swPort()
    const { frame, req, key } = await swOpenFrame(env, { path: '/ws/session', protocols: [] }, port)
    expect(req.kind).toBe('websocket-open')
    expect([...env.timers.values()].some(timer => timer.ms === 15000)).toBe(true)
    const blob = await peerEncrypt(key, { kind: 'websocket-open', protocol: '' })
    env.lastSocket().onmessage?.({ data: JSON.stringify({ id: frame.id, blob }) })
    await tick(); await tick()
    expect(port.received).toContainEqual({ kind: 'websocket-open', protocol: '' })
    // 离线暂停心跳后，计时器只剩 open 握手一项且已清除。
    env.fire('message', { data: { type: 'network-state', state: 'offline' } })
    expect(env.timers.size).toBe(0)
    expect(env.errors).toEqual([])
  })

  it('honors a pair-configured timeout', async () => {
    const env = makeSwEnv()
    await swPair(env, { k: 'passphrase', s: 'pair-secret-A', streamOpenTimeoutMs: 20000 })
    const port = swPort()
    await swOpenFrame(env, { path: '/ws/session', protocols: [] }, port)
    expect([...env.timers.values()].some(timer => timer.ms === 20000)).toBe(true)
  })

  it('lets the page localStorage override win over pair config', async () => {
    const env = makeSwEnv()
    await swPair(env, { k: 'passphrase', s: 'pair-secret-A', streamOpenTimeoutMs: 20000 })
    const port = swPort()
    await swOpenFrame(env, { path: '/ws/session', protocols: [], streamOpenTimeoutMs: 25000 }, port)
    expect([...env.timers.values()].some(timer => timer.ms === 25000)).toBe(true)
  })

  it('falls back to 15s for invalid or out-of-range config', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    const port = swPort()
    await swOpenFrame(env, { path: '/ws/session', protocols: [], streamOpenTimeoutMs: 500 }, port)
    expect([...env.timers.values()].some(timer => timer.ms === 15000)).toBe(true)
  })

  it('a stalled open fails fast with websocket-error so the app can retry', async () => {
    const env = makeSwEnv()
    await swPair(env, { k: 'passphrase', s: 'pair-secret-A', streamOpenTimeoutMs: 1000 })
    const port = swPort()
    await swOpenFrame(env, { path: '/ws/session', protocols: [] }, port)
    const timer = [...env.timers.values()].find(candidate => candidate.ms === 1000)
    expect(timer).toBeDefined()
    timer!.fn()
    expect(port.received).toContainEqual({ kind: 'websocket-error', message: 'stream open timed out' })
    expect(port.closed).toBe(true)
    env.fire('message', { data: { type: 'network-state', state: 'offline' } })
    expect(env.timers.size).toBe(0)
  })
})

describe('SW relay request timeout (vm)', () => {
  function fireFetch(env: SwEnv, request: ReturnType<typeof swRequest>) {
    let response: Promise<Response> | undefined
    env.fire('fetch', {
      request,
      respondWith: (p: Promise<Response>) => { response = p },
      waitUntil: () => {},
    })
    if (!response) throw new Error('respondWith was not called')
    return response
  }

  async function nextRequestFrame(env: SwEnv, before: number) {
    for (let i = 0; i < 200 && env.frames.length === before; i += 1) await tick()
    if (env.frames.length === before) throw new Error('relay request was never sent')
    return JSON.parse(env.frames[env.frames.length - 1]!.data) as { id: string; blob: string }
  }

  it('fails an unanswered HTTP request after 30s with the offline fallback and drops the pending entry', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    // Park the heartbeat so the only timer under test is the request deadline.
    env.fire('message', { data: { type: 'network-state', state: 'offline' } })
    expect(env.timers.size).toBe(0)

    const before = env.frames.length
    const response = fireFetch(env, swRequest('https://relay.example/api/session/prompt', { method: 'POST', accept: 'application/json' }))
    await nextRequestFrame(env, before)
    const timer = [...env.timers.values()].find(candidate => candidate.ms === 30000)
    expect(timer).toBeDefined()
    timer!.fn()
    const resolved = await response
    expect(resolved.status).toBe(503)
    expect((await resolved.json() as { error: string }).error).toContain('离线')
    expect(env.timers.size).toBe(0)

    // The expired entry is gone: a fresh request on the same socket still round-trips.
    const followBefore = env.frames.length
    const followUp = fireFetch(env, swRequest('https://relay.example/api/me', { accept: 'application/json' }))
    const followFrame = await nextRequestFrame(env, followBefore)
    const key = await peerKey(env.pair)
    const body = textFrame(JSON.stringify({ ok: true }), 'application/json')
    env.lastSocket().onmessage?.({ data: JSON.stringify({ id: followFrame.id, blob: await peerEncrypt(key, body) }) })
    expect((await followUp).status).toBe(200)
    expect(env.errors.filter(line => !line.includes('relay request timed out'))).toEqual([])
  })

  it('fails an unanswered SSE stream open after 30s instead of hanging the fetch', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    env.fire('message', { data: { type: 'network-state', state: 'offline' } })
    const before = env.frames.length
    const response = fireFetch(env, swRequest('https://relay.example/api/session/events', { method: 'POST', accept: 'text/event-stream' }))
    await nextRequestFrame(env, before)
    const timer = [...env.timers.values()].find(candidate => candidate.ms === 30000)
    expect(timer).toBeDefined()
    timer!.fn()
    const resolved = await response
    expect(resolved.status).toBe(503)
    expect((await resolved.json() as { error: string }).error).toContain('离线')
    expect(env.timers.size).toBe(0)
  })

  it('settles an in-flight HTTP request immediately when the relay closes the phone socket with 1012', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    env.fire('message', { data: { type: 'network-state', state: 'offline' } })
    const before = env.frames.length
    const response = fireFetch(env, swRequest('https://relay.example/api/session/prompt', { method: 'POST', accept: 'application/json' }))
    await nextRequestFrame(env, before)
    expect(env.timers.size).toBe(1)
    env.lastSocket().onclose?.({ code: 1012 })
    const resolved = await response
    expect(resolved.status).toBe(503)
    expect((await resolved.json() as { error: string }).error).toContain('离线')
    expect(env.timers.size).toBe(0)
  })

  it('clears the request timer once the SSE stream head arrives so an idle stream survives', async () => {
    const env = makeSwEnv()
    await swPair(env, env.pair)
    env.fire('message', { data: { type: 'network-state', state: 'offline' } })
    const before = env.frames.length
    const response = fireFetch(env, swRequest('https://relay.example/api/session/events', { method: 'POST', accept: 'text/event-stream' }))
    const frame = await nextRequestFrame(env, before)
    const key = await peerKey(env.pair)
    const head = await peerEncrypt(key, { status: 200, headers: { 'content-type': 'text/event-stream' } })
    env.lastSocket().onmessage?.({ data: JSON.stringify({ id: frame.id, stream: true, blob: head }) })
    await tick(); await tick()
    expect(env.timers.size).toBe(0)
    const resolved = await response
    expect(resolved.status).toBe(200)
    expect(resolved.headers.get('content-type')).toBe('text/event-stream')
    env.lastSocket().onmessage?.({ data: JSON.stringify({ id: frame.id, end: true }) })
    await tick()
    expect(await resolved.text()).toBe('')
    expect(env.errors.filter(line => !line.includes('session cache request parse failed'))).toEqual([])
  })
})

describe('socket-client facade and SW keepalive (vm)', () => {
  function runFacade(storage: Record<string, string>) {
    const posted: any[] = []
    const transfers: any[][] = []
    const map = new Map(Object.entries(storage))
    const timers = new Map<number, { fn: () => void; ms: number; interval: boolean }>()
    const warnings: string[] = []
    const state = { reloads: 0 }
    let timerSeq = 0
    class FakeEventTarget {
      listeners = new Map<string, Array<{ fn: (event: any) => void; once: boolean }>>()
      addEventListener(type: string, fn: (event: any) => void, options?: { once?: boolean }) {
        const list = this.listeners.get(type) ?? []
        list.push({ fn, once: options?.once === true })
        this.listeners.set(type, list)
      }
      removeEventListener(type: string, fn: (event: any) => void) {
        const list = this.listeners.get(type)
        if (!list) return
        this.listeners.set(type, list.filter(entry => entry.fn !== fn))
      }
      dispatchEvent(event: any) {
        for (const entry of [...(this.listeners.get(event.type) ?? [])]) {
          if (entry.once) this.removeEventListener(event.type, entry.fn)
          entry.fn.call(this, event)
        }
        return true
      }
    }
    class FakeEvent {
      type: string
      constructor(type: string, init?: Record<string, unknown>) {
        this.type = type
        if (init) Object.assign(this, init)
      }
    }
    class FakeChannel {
      port1: any
      port2: any
      constructor() {
        const port2: any = {}
        const port1: any = { onmessage: null as any, start() {}, postMessage() {}, close() { port1.closed = true }, closed: false, peer: port2 }
        port2.peer = port1
        this.port1 = port1
        this.port2 = port2
      }
    }
    const controller = { postMessage: (message: any, transfer?: any[]) => { posted.push(message); transfers.push(transfer ?? []) } }
    const controllerListeners: Array<() => void> = []
    const sandbox: any = {
      URL, EventTarget: FakeEventTarget, DOMException, Blob, ArrayBuffer, Uint8Array, btoa, atob,
      MessageChannel: FakeChannel,
      Event: FakeEvent, MessageEvent: FakeEvent, CloseEvent: FakeEvent, ErrorEvent: FakeEvent,
      setTimeout: (fn: () => void, ms: number) => { const id = ++timerSeq; timers.set(id, { fn, ms, interval: false }); return id },
      clearTimeout: (id: number) => { timers.delete(id) },
      setInterval: (fn: () => void, ms: number) => { const id = ++timerSeq; timers.set(id, { fn, ms, interval: true }); return id },
      clearInterval: (id: number) => { timers.delete(id) },
      location: { href: 'https://relay.example/', protocol: 'https:', host: 'relay.example', origin: 'https://relay.example', reload: () => { state.reloads += 1 } },
      navigator: {
        serviceWorker: {
          controller,
          addEventListener: (type: string, fn: () => void) => { if (type === 'controllerchange') controllerListeners.push(fn) },
          removeEventListener: () => {},
        },
      },
      localStorage: { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => map.set(key, value) },
      sessionStorage: { getItem: (key: string) => null, setItem: () => {} },
      document: { visibilityState: 'visible', listener: null as any, addEventListener(event: string, fn: () => void) { if (event === 'visibilitychange') this.listener = fn } },
      console: { info: () => {}, error: () => {}, warn: (message: unknown) => { warnings.push(String(message)) } },
    }
    createContext(sandbox)
    new Script(SOCKET_CLIENT_SOURCE).runInContext(sandbox)
    const runTimers = (ms: number) => {
      for (const [id, timer] of [...timers.entries()]) {
        if (timer.ms !== ms) continue
        if (!timer.interval) timers.delete(id)
        timer.fn()
      }
    }
    const latestPingPort = () => {
      for (let index = posted.length - 1; index >= 0; index -= 1) {
        if (posted[index].type !== 'dshmb-keepalive') continue
        const port1 = transfers[index]?.[0]?.peer
        if (port1) return port1 as { onmessage: (event: { data: Record<string, unknown> }) => void }
      }
      return null
    }
    const replyPing = (instanceId: string) => {
      const port = latestPingPort()
      if (!port) throw new Error('no keepalive ping in flight')
      port.onmessage({ data: { type: 'dshmb-keepalive-ack', ok: true, instanceId } })
    }
    const connectSocket = () => {
      const ws = new sandbox.WebSocket('wss://relay.example/api/remote.mux')
      const port = transfers.at(-1)?.[0]?.peer
      if (!port) throw new Error('no application websocket port')
      const events: string[] = []
      ws.addEventListener('error', () => { events.push('error') })
      ws.addEventListener('close', (event: any) => { events.push('close:' + String(event.code)) })
      port.onmessage({ data: { kind: 'websocket-open', protocol: '' } })
      return { ws, port, events }
    }
    const setController = (present: boolean) => {
      sandbox.navigator.serviceWorker.controller = present ? controller : null
      for (const listener of controllerListeners) listener()
    }
    return { sandbox, posted, transfers, timers, warnings, state, runTimers, replyPing, connectSocket, setController }
  }

  it('passes a localStorage open-timeout override to the SW', () => {
    const { sandbox, posted } = runFacade({ 'dshmb-stream-open-timeout-ms': '25000' })
    new sandbox.WebSocket('wss://relay.example/ws/session')
    expect(posted[0].type).toBe('application-websocket')
    expect(posted[0].streamOpenTimeoutMs).toBe(25000)
  })

  it('omits the override when localStorage has no valid value', () => {
    const { sandbox, posted } = runFacade({ 'dshmb-stream-open-timeout-ms': 'not-a-number' })
    new sandbox.WebSocket('wss://relay.example/ws/session')
    expect(posted[0].streamOpenTimeoutMs).toBeUndefined()
  })

  it('pings the controller immediately and every 20s, staying quiet when the worker acks', () => {
    const env = runFacade({})
    expect([...env.timers.values()].some(timer => timer.interval && timer.ms === 20000)).toBe(true)
    env.runTimers(0)
    expect(env.posted.map(message => message.type)).toEqual(['dshmb-keepalive'])
    env.replyPing('sw-a')
    expect([...env.timers.values()].some(timer => timer.ms === 6000)).toBe(false)
    env.runTimers(20000)
    env.replyPing('sw-a')
    expect(env.posted.filter(message => message.type === 'dshmb-keepalive')).toHaveLength(2)
    expect(env.state.reloads).toBe(0)
  })

  it('fails live facades on an ack timeout without reloading the page', () => {
    const env = runFacade({})
    const socket = env.connectSocket()
    expect(socket.ws.readyState).toBe(1)
    env.runTimers(0)
    env.runTimers(6000)
    expect(env.state.reloads).toBe(0)
    expect(socket.events).toEqual(['error', 'close:1011'])
    expect(socket.ws.readyState).toBe(3)
    expect(env.warnings.some(line => line.includes('ack-timeout'))).toBe(true)
    // The next ping answers cleanly; reconnecting is the Harness client's job.
    env.runTimers(20000)
    env.replyPing('sw-a')
    expect(env.state.reloads).toBe(0)
  })

  it('fails live facades when a restarted worker answers with a new instance id', () => {
    const env = runFacade({})
    const socket = env.connectSocket()
    env.runTimers(0)
    env.replyPing('sw-a')
    expect(socket.events).toEqual([])
    env.runTimers(20000)
    env.replyPing('sw-b')
    expect(env.state.reloads).toBe(0)
    expect(socket.events).toEqual(['error', 'close:1011'])
    expect(env.warnings.some(line => line.includes('worker-restarted'))).toBe(true)
    // A facade opened on the replacement worker stays healthy on later pings.
    const replacement = env.connectSocket()
    env.runTimers(20000)
    env.replyPing('sw-b')
    expect(replacement.events).toEqual([])
    expect(env.state.reloads).toBe(0)
  })

  it('does not reload without a controller and resumes pinging on controllerchange', () => {
    const env = runFacade({})
    env.setController(false)
    // setController triggered a ping while the controller was still null.
    expect(env.state.reloads).toBe(0)
    expect(env.warnings.some(line => line.includes('no-controller'))).toBe(true)
    const before = env.posted.filter(message => message.type === 'dshmb-keepalive').length
    env.setController(true)
    expect(env.posted.filter(message => message.type === 'dshmb-keepalive')).toHaveLength(before + 1)
    env.replyPing('sw-a')
    expect(env.state.reloads).toBe(0)
  })

  it('cancels a stale in-flight ping on foreground and soft-recovers a restarted worker', () => {
    const env = runFacade({})
    const socket = env.connectSocket()
    env.runTimers(0)
    env.replyPing('sw-a')
    env.runTimers(20000)
    const before = env.posted.filter(message => message.type === 'dshmb-keepalive').length
    env.sandbox.document.visibilityState = 'visible'
    env.sandbox.document.listener()
    expect(env.posted.filter(message => message.type === 'dshmb-keepalive')).toHaveLength(before + 1)
    // Only the fresh ping keeps a timeout; the stale one was cancelled.
    expect([...env.timers.values()].filter(timer => timer.ms === 6000)).toHaveLength(1)
    expect(env.state.reloads).toBe(0)
    env.replyPing('sw-b')
    expect(socket.events).toEqual(['error', 'close:1011'])
    expect(env.warnings.some(line => line.includes('worker-restarted'))).toBe(true)
  })
})
