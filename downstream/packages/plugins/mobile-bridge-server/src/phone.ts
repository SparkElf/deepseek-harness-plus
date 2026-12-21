/**
 * Phone-side bootstrap sources served verbatim by the bridge server: the
 * service worker decrypts the end-to-end encrypted relay and serves the stock
 * Harness web from ciphertext; the client script owns login, pairing, and SW
 * registration. Both are plain auditable JavaScript with no secrets server-side.
 * @module @sparkelf/dsh-mobile-bridge-server/phone
 */

export const CRYPTO_JS = `
async function deriveKey(userKey, pairingSecret) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode('dsh-mobile-bridge/v1:' + userKey + ':' + pairingSecret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('dsh-mobile-bridge'), info: new Uint8Array(0) }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
function bytesToBase64(bytes) { let b = ''; for (const x of bytes) b += String.fromCharCode(x); return btoa(b); }
function base64ToBytes(blob) { const b = atob(blob); const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; }
async function encryptJSON(key, value) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, new TextEncoder().encode(JSON.stringify(value)));
  const out = new Uint8Array(12 + ct.byteLength); out.set(nonce, 0); out.set(new Uint8Array(ct), 12);
  return bytesToBase64(out);
}
async function decryptJSON(key, blob) {
  const raw = base64ToBytes(blob);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, key, raw.slice(12));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function pairingSecretKey(code) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new TextEncoder().encode('dsh-mobile-bridge/pair-sealed/v1'), iterations: 100000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function sealPairingSecret(code, payload) {
  const key = await pairingSecretKey(code);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: new TextEncoder().encode('dsh-mobile-bridge/pair-sealed/v1:' + code) }, key, new TextEncoder().encode(JSON.stringify(payload)));
  const out = new Uint8Array(12 + ct.byteLength); out.set(nonce, 0); out.set(new Uint8Array(ct), 12);
  return bytesToBase64(out);
}
async function openPairingSecret(code, blob) {
  const raw = base64ToBytes(blob);
  if (raw.length <= 28) throw new Error('invalid sealed pairing secret');
  const key = await pairingSecretKey(code);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: new TextEncoder().encode('dsh-mobile-bridge/pair-sealed/v1:' + code) }, key, raw.slice(12));
  return JSON.parse(new TextDecoder().decode(pt));
}
`

/**
 * Cache-busting query version for bridge-served page scripts. Bump it whenever
 * SOCKET_CLIENT_SOURCE, SHELL_GUARD_SOURCE, PWA_INSTALL_SOURCE, or CLIENT_SOURCE
 * changes so paired phones pick up the new script; the SW static-script cache
 * key is the full request URL including this query.
 */
export const BRIDGE_SCRIPT_VERSION = '4'

/**
 * PWA head fragments injected into every relayed HTML document.
 * @param base - Normalized relay base path prefix ('' for root).
 * @returns The head fragment with base-aware asset URLs.
 */
export function pwaHead(base = ''): string {
  return `<link rel="manifest" href="${base}/bridge/manifest.webmanifest"><meta name="theme-color" content="#0d1015"><link rel="icon" type="image/svg+xml" href="${base}/bridge/wanxiang-logo.svg"><link rel="apple-touch-icon" href="${base}/bridge/apple-touch-icon.png"><script src="${base}/bridge/pwa-install.js?v=${BRIDGE_SCRIPT_VERSION}"></script>`
}

/** Default root-deployment PWA head fragments. */
export const PWA_HEAD = pwaHead('')

/**
 * Build the web app manifest for the phone companion.
 * @param base - Normalized relay base path prefix ('' for root).
 * @returns The serialized manifest JSON whose scope stays under `<base>/bridge/`.
 */
export function pwaManifest(base = ''): string {
  return JSON.stringify({
    name: '万相 Harness Mobile',
    short_name: '万相',
    start_url: `${base}/bridge/`,
    scope: `${base}/bridge/`,
    display: 'standalone',
    background_color: '#0d1015',
    theme_color: '#0d1015',
    icons: [
      { src: `${base}/bridge/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${base}/bridge/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `${base}/bridge/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  })
}

/** Default root-deployment web app manifest. */
export const PWA_MANIFEST = pwaManifest('')

/**
 * Always-visible install entry for the paired phone view: the floating button
 * shows on every relayed page without waiting for Chrome's engagement-gated
 * beforeinstallprompt. A captured prompt installs in one tap; otherwise the
 * button opens per-browser manual steps (iOS share sheet / Android ⋮ menu /
 * switch-browser advice). Installing OR dismissing hides the button and
 * persists a flag so it never auto-returns; the guide says installation stays
 * available from the browser menu. Standalone display mode is hidden from the
 * first load.
 */
export const PWA_INSTALL_SOURCE = `/* DSH mobile bridge PWA install guide. */
(function () {
  var INSTALLED_KEY = 'dsh-bridge-pwa-installed'
  var DISMISSED_KEY = 'dsh-bridge-pwa-dismissed'
  function flag(key) { try { return localStorage.getItem(key) === '1' } catch (err) { return false } }
  function persist(key) { try { localStorage.setItem(key, '1') } catch (err) {} }
  function isHidden() {
    return flag(INSTALLED_KEY) || flag(DISMISSED_KEY) || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
  }
  if (isHidden()) return
  var deferred = null
  var btn = null
  var closeBtn = null
  function hideBtn() {
    if (btn) { btn.remove(); btn = null }
    if (closeBtn) { closeBtn.remove(); closeBtn = null }
  }
  function dismiss() { persist(DISMISSED_KEY); hideBtn() }
  function ensureBtn() {
    if (btn) return btn
    if (isHidden()) return null
    btn = document.createElement('button')
    btn.id = 'dsh-pwa-install-btn'
    btn.textContent = '安装到主屏幕'
    btn.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:18px;z-index:99999;height:44px;padding:0 22px;border:0;border-radius:22px;background:#405de6;color:#fff;font:600 14px system-ui,sans-serif;box-shadow:0 6px 24px rgba(64,93,230,.4)'
    btn.onclick = function () {
      if (deferred) {
        var promptEvent = deferred
        deferred = null
        promptEvent.prompt()
        promptEvent.userChoice.then(function (choice) { if (choice && choice.outcome === 'accepted') { persist(INSTALLED_KEY); hideBtn() } })
        return
      }
      showGuide()
    }
    closeBtn = document.createElement('button')
    closeBtn.id = 'dsh-pwa-install-close'
    closeBtn.textContent = '×'
    closeBtn.style.cssText = 'position:fixed;left:50%;transform:translateX(76px);bottom:24px;z-index:99999;width:32px;height:32px;border:0;border-radius:16px;background:rgba(13,16,21,.72);color:#aeb8c8;font:600 16px system-ui,sans-serif;line-height:1'
    closeBtn.onclick = function (event) { if (event && event.stopPropagation) event.stopPropagation(); dismiss() }
    document.body.appendChild(btn)
    document.body.appendChild(closeBtn)
    return btn
  }
  function guideKind() {
    var ua = navigator.userAgent || ''
    if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
    if (/android/i.test(ua) && /chrome\\//i.test(ua)) return 'android'
    return 'other'
  }
  function showGuide() {
    var kind = guideKind()
    var ua = navigator.userAgent || ''
    var title = '安装到主屏幕'
    var steps
    if (kind === 'ios') {
      title = '添加到主屏幕'
      var safari = /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua)
      steps = (safari ? '' : '请先在 Safari 中打开本页，然后：\\n') + '1. 点 Safari 底部「分享」按钮（方框向上箭头）\\n2. 选择「添加到主屏幕」\\n3. 点右上角「添加」，即可像 App 一样打开'
    } else if (kind === 'android') {
      title = '安装应用'
      steps = '1. 点浏览器右上角 ⋮（三个点）菜单\\n2. 选择「安装应用」或「添加到主屏幕」\\n3. 确认安装，即可像 App 一样打开'
    } else {
      steps = '当前浏览器暂不支持一键安装。\\n请用 Chrome（Android）或 Safari（iPhone/iPad）打开本页，\\n再点「安装到主屏幕」按钮。'
    }
    var ov = document.createElement('div')
    ov.id = 'dsh-pwa-guide'
    ov.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(13,16,21,.92);color:#f4f7fb;display:grid;place-items:center;font:14px/1.7 system-ui,sans-serif;text-align:center;padding:24px'
    var card = document.createElement('div')
    var heading = document.createElement('p')
    heading.style.cssText = 'font-size:16px;font-weight:650;margin:0 0 10px'
    heading.textContent = title
    var body = document.createElement('p')
    body.style.cssText = 'margin:0;white-space:pre-line'
    body.textContent = steps
    var note = document.createElement('p')
    note.style.cssText = 'margin:14px 0 0;font-size:12px;color:#aeb8c8'
    note.textContent = '关闭后不再显示此按钮；之后仍可随时在浏览器菜单中安装。'
    var ok = document.createElement('button')
    ok.textContent = '知道了'
    ok.style.cssText = 'margin-top:18px;height:40px;padding:0 20px;border:0;border-radius:20px;background:#405de6;color:#fff;font:600 14px system-ui,sans-serif'
    ok.onclick = function () { ov.remove(); dismiss() }
    card.appendChild(heading)
    card.appendChild(body)
    card.appendChild(note)
    card.appendChild(ok)
    ov.appendChild(card)
    ov.onclick = function (event) { if (event && event.target === ov) { ov.remove(); dismiss() } }
    document.body.appendChild(ov)
  }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; ensureBtn() })
  window.addEventListener('appinstalled', function () {
    try { localStorage.setItem(INSTALLED_KEY, '1') } catch (err) {}
    deferred = null
    hideBtn()
  })
  if (document.body) ensureBtn()
  else document.addEventListener('DOMContentLoaded', function () { ensureBtn() })
})()
`

/**
 * Build the phone service worker source for one relay base path prefix.
 * @param base - Normalized relay base path prefix ('' for root).
 * @returns The service worker JavaScript source.
 */
export function swSource(base = ''): string {
  const head = pwaHead(base)
  return `/* DSH mobile bridge service worker: blind-server E2EE client. */
${CRYPTO_JS}
const BRIDGE_BASE = '${base}'
// Prefixed deployments serve the relay under BRIDGE_BASE while the desktop
// Harness stays at root; strip the prefix from relayed request paths.
function stripBridgeBase(pathname) {
  if (!BRIDGE_BASE) return pathname
  if (pathname === BRIDGE_BASE) return '/'
  if (pathname.startsWith(BRIDGE_BASE + '/')) return pathname.slice(BRIDGE_BASE.length)
  return pathname
}
function relayUrlFor(url) {
  if (!BRIDGE_BASE) return url
  const pathname = stripBridgeBase(url.pathname)
  if (pathname === url.pathname) return url
  const next = new URL(url.href)
  next.pathname = pathname
  return next
}
function relaySocketPath(path) {
  if (!BRIDGE_BASE) return path
  const parsed = new URL(path, location.origin)
  const pathname = stripBridgeBase(parsed.pathname)
  return pathname === parsed.pathname ? path : pathname + parsed.search
}
// Per-evaluation id: a restarted worker gets a new id, so a page that pings it
// can tell termination/restart apart from a live worker. The sw-eval warning is
// the device-log evidence that the worker global was re-created.
const SW_INSTANCE_ID = 'sw-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36)
console.warn('[dsh-mobile-bridge] sw-eval', Date.now())
let pairValue = null
let pairWaiters = []
let keyPromise = null
let revoked = false
const PAIR_CACHE = 'dsh-mobile-bridge-pair-v1'
const PAIR_CACHE_KEY = '${base}/bridge/.pair-state'
// Decrypted static assets live in a per-pair CacheStorage bucket. The bucket
// name carries a short digest of the pair key material (never the raw secret),
// so a key rotation renames the bucket and the old decrypted bytes are pruned.
const ASSET_CACHE_PREFIX = 'dshmb-assets-'
const ASSET_EXT = /\\.(m?js|css|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|eot|wasm)$/i
let assetCachePromise = null
// Encrypted read-only session snapshots live in a second per-pair bucket.
// The key is HKDF-derived from the same pairing material as the tunnel key
// (different label); revocation deletes every bucket through the same owner.
const SESSION_CACHE_PREFIX = 'dshmb-session-'
const SESSION_READ_PATHS = new Set(['/api/session/list', '/api/session/page', '/api/session/events'])
let sessionCachePromise = null
let sessionCacheKeyPromise = null
let cacheConfig = { enabled: true, sessions: 5, messages: 50, ttlDays: 7 }
let heartbeatConfig = { wifi: 30000, cellular: 50000, jitter: 10000 }
let networkType = 'wifi'
let heartbeatTimer = null
let lastAckAt = 0
let pairingRequired = false
let offline = false
async function pairKeyId(pair) {
  const material = new TextEncoder().encode('dsh-mobile-bridge/assets/v1:' + (pair.k ?? '') + ':' + pair.s)
  const digest = await crypto.subtle.digest('SHA-256', material)
  return Array.from(new Uint8Array(digest)).slice(0, 8).map(byte => byte.toString(16).padStart(2, '0')).join('')
}
function assetCache() {
  if (!assetCachePromise) {
    assetCachePromise = (async () => {
      const name = ASSET_CACHE_PREFIX + await pairKeyId(pairValue)
      const stale = (await caches.keys()).filter(key => key.startsWith(ASSET_CACHE_PREFIX) && key !== name)
      await Promise.all(stale.map(key => caches.delete(key)))
      return caches.open(name)
    })().catch(error => { assetCachePromise = null; throw error })
  }
  return assetCachePromise
}
function sessionCache() {
  if (!sessionCachePromise) {
    sessionCachePromise = (async () => {
      const name = SESSION_CACHE_PREFIX + await pairKeyId(pairValue)
      const stale = (await caches.keys()).filter(key => key.startsWith(SESSION_CACHE_PREFIX) && key !== name)
      await Promise.all(stale.map(key => caches.delete(key)))
      return caches.open(name)
    })().catch(error => { sessionCachePromise = null; throw error })
  }
  return sessionCachePromise
}
function sessionCacheKey() {
  if (!sessionCacheKeyPromise) {
    sessionCacheKeyPromise = (async () => {
      const material = await crypto.subtle.importKey('raw', new TextEncoder().encode('dsh-mobile-bridge/session-cache/v1:' + (pairValue.k ?? '') + ':' + pairValue.s), 'HKDF', false, ['deriveKey'])
      return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('dsh-mobile-bridge'), info: new Uint8Array(0) }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    })().catch(error => { sessionCacheKeyPromise = null; throw error })
  }
  return sessionCacheKeyPromise
}
// 配对下发配置的唯一解析点：缺字段按设计默认值落定（旧 QR 兼容）。
function resolvePhoneConfig(pair) {
  cacheConfig = {
    enabled: pair.oc !== false,
    sessions: typeof pair.ocn === 'number' ? pair.ocn : 5,
    messages: typeof pair.ocm === 'number' ? pair.ocm : 50,
    ttlDays: typeof pair.oct === 'number' ? pair.oct : 7,
  }
  heartbeatConfig = {
    wifi: typeof pair.hw === 'number' ? pair.hw : 30000,
    cellular: typeof pair.hc === 'number' ? pair.hc : 50000,
    jitter: typeof pair.hj === 'number' ? pair.hj : 10000,
  }
}
function sessionCacheKeyFor(pathname, bodyText) {
  if (pathname === '/api/session/list') return pathname
  let sessionId = ''
  try {
    const request = JSON.parse(bodyText)
    const address = request && request.payload && request.payload.address
    sessionId = address ? String(address.sessionId ?? address.childSessionId ?? '') : ''
  } catch (error) {
    console.error('[dsh-mobile-bridge] session cache request parse failed', error)
  }
  return pathname + '#' + sessionId
}
// 请求语义指纹（剔除 rpcId），只有同一请求才能复用上一份 ETag 缓存。
function requestFingerprint(bodyText) {
  try {
    const request = JSON.parse(bodyText)
    if (request && typeof request === 'object') delete request.rpcId
    const text = JSON.stringify(request)
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (digest) {
      return Array.from(new Uint8Array(digest)).slice(0, 8).map(function (byte) { return byte.toString(16).padStart(2, '0') }).join('')
    })
  } catch (error) {
    return Promise.resolve('')
  }
}
function setOffline(value) {
  if (offline === value) return
  offline = value
  void self.clients.matchAll({ type: 'window' }).then(clients => {
    for (const client of clients) client.postMessage({ type: 'dsh-mobile-bridge:offline', offline: value })
  }).catch(error => { console.error('[dsh-mobile-bridge] offline state notification failed', error) })
}
function heartbeatBase() {
  return networkType === 'cellular' ? heartbeatConfig.cellular : heartbeatConfig.wifi
}
function stopHeartbeat() {
  if (heartbeatTimer != null) { clearTimeout(heartbeatTimer); heartbeatTimer = null }
}
// 分级心跳：Wi-Fi 30s / 蜂窝 45-60s+抖动 / 离线暂停；回前台由 page-visible 急切重连。
function scheduleHeartbeat() {
  stopHeartbeat()
  if (revoked || pairingRequired || !pairValue || networkType === 'offline') return
  const interval = heartbeatBase() + Math.floor(Math.random() * (heartbeatConfig.jitter + 1))
  heartbeatTimer = setTimeout(heartbeatTick, interval)
}
function heartbeatTick() {
  heartbeatTimer = null
  if (revoked || pairingRequired || !pairValue || networkType === 'offline') return
  const ws = wsValue
  if (ws && ws.readyState === WebSocket.OPEN) {
    // 蜂窝静默死亡检测：两个心跳周期无 ack 即视为断连，主动关闭触发重连。
    const staleAfter = 2 * (heartbeatBase() + heartbeatConfig.jitter)
    if (lastAckAt > 0 && Date.now() - lastAckAt > staleAfter) {
      ws.close()
      return
    }
    ws.send(JSON.stringify({ heartbeat: true }))
  } else if (!ws || ws.readyState === WebSocket.CLOSED) {
    void wsReady().catch(error => { console.error('[dsh-mobile-bridge] heartbeat reconnect failed', error) })
  }
  scheduleHeartbeat()
}
async function precacheCoreAssets() {
  const pair = pairValue
  if (!pair || revoked) return
  const cache = await assetCache()
  const shellUrl = new URL('${base}/', location.origin)
  const shellRelayUrl = relayUrlFor(shellUrl)
  // Request 构造器禁止 navigate mode；accept: text/html 让资产缓存计划按 HTML 壳处理。
  const shellRequest = new Request(shellUrl.href, { headers: { accept: 'text/html' } })
  const plan = assetCachePlan(shellRequest, shellRelayUrl)
  const response = await relayFetch(shellRequest, shellRelayUrl, pair, plan, cache)
  if (!response.ok) return
  const html = await response.text()
  const refs = [...html.matchAll(/<(?:script[^>]+src|link[^>]+href)="([^"]+)"/gu)].map(match => match[1])
  for (const ref of refs) {
    const url = new URL(ref, shellUrl)
    if (url.origin !== location.origin) continue
    const relayUrl = relayUrlFor(url)
    // Bridge scripts/icons are served by the bridge server itself, not the
    // desktop relay; the static-script fetch handler caches them on page load.
    if (relayUrl.pathname.startsWith('/bridge/')) continue
    const request = new Request(url.href)
    const assetPlan = assetCachePlan(request, relayUrl)
    if (!assetPlan) continue
    const hit = await cache.match(assetPlan.key)
    if (hit) continue
    await relayFetch(request, relayUrl, pair, assetPlan, cache).catch(error => { console.error('[dsh-mobile-bridge] core asset precache failed', error) })
  }
}
async function snapshotSessionResponse(read, status, headers, bodyBytes) {
  const contentType = (headers && headers['content-type']) || ''
  if (!contentType.includes('application/json')) return
  const response = JSON.parse(new TextDecoder().decode(bodyBytes))
  if (!response || response.type !== 'server-response' || !response.result || response.result.ok !== true) return
  const value = response.result.value
  if (read.pathname !== '/api/session/list' && value && Array.isArray(value.records)) {
    value.records = value.records.slice(-cacheConfig.messages)
  }
  const cache = await sessionCache()
  const envelope = await encryptJSON(await sessionCacheKey(), {
    status,
    headers,
    body: bytesToBase64(new TextEncoder().encode(JSON.stringify(response))),
  })
  const etag = headers && typeof headers.etag === 'string' && headers.etag !== '' ? headers.etag : undefined
  await cache.put(read.cacheKey, new Response(JSON.stringify({ storedAt: Date.now(), fingerprint: read.fingerprint || '', etag, envelope }), { headers: { 'content-type': 'application/json' } }))
  // 只保留最近 N 个会话快照；list 是单键侧栏快照，不参与会话计数。
  const entries = []
  for (const request of await cache.keys()) {
    if (request.url.endsWith('/api/session/list')) continue
    const stored = await (await cache.match(request)).json()
    entries.push({ request, storedAt: stored.storedAt })
  }
  entries.sort((left, right) => right.storedAt - left.storedAt)
  for (const entry of entries.slice(cacheConfig.sessions)) await cache.delete(entry.request)
}
async function serveCachedSession(read) {
  if (!cacheConfig.enabled || !pairValue) return null
  const cache = await sessionCache()
  const hit = await cache.match(read.cacheKey)
  if (!hit) return null
  const stored = await hit.clone().json()
  if (Date.now() - stored.storedAt > cacheConfig.ttlDays * 86400000) {
    await cache.delete(read.cacheKey)
    return null
  }
  const plain = await decryptJSON(await sessionCacheKey(), stored.envelope)
  const response = JSON.parse(new TextDecoder().decode(base64ToBytes(plain.body)))
  // 缓存响应携带产生它的请求 rpcId；离线回放或 304 复用时改写为当前请求的关联 id。
  response.rpcId = JSON.parse(read.bodyText).rpcId
  return new Response(JSON.stringify(response), { status: plain.status, headers: plain.headers })
}
async function offlineResponse(url, sessionRead) {
  setOffline(true)
  if (sessionRead) {
    try {
      const cached = await serveCachedSession(sessionRead)
      if (cached) return cached
    } catch (error) {
      console.error('[dsh-mobile-bridge] offline cache serve failed', error)
    }
  }
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    return new Response(JSON.stringify({ error: '离线模式：仅可查看缓存内容，写操作暂不可用' }), { status: 503, headers: { 'content-type': 'application/json' } })
  }
  return new Response('Mobile Bridge connection failed', { status: 502 })
}
async function consumeNotify(frame) {
  if (typeof frame.blob !== 'string' || !pairValue) return
  try {
    if (!keyPromise) keyPromise = deriveKey(pairValue.k ?? '', pairValue.s)
    const payload = await decryptJSON(await keyPromise, frame.blob)
    if (!payload || !payload.notify || typeof payload.notify.kind !== 'string') return
    // 完成通知已停用：兼容旧桌面插件发来的 turn-done 帧，不向页面广播。
    if (payload.notify.kind === 'turn-done') return
    const clients = await self.clients.matchAll({ type: 'window' })
    for (const client of clients) client.postMessage({ type: 'dsh-mobile-bridge:push', payload: payload.notify })
  } catch (error) {
    console.error('[dsh-mobile-bridge] notify frame failed', error)
  }
}
function htmlHasRev(url) {
  return /[?&](rev|v|hash|version)=/i.test(url.search) || /[.-][0-9a-f]{8,}\\.html?$/i.test(url.pathname)
}
// Only GET static assets and the HTML shell are cacheable. API paths, SSE,
// range requests, no-store and every non-GET method stay on the live relay.
function assetCachePlan(request, url) {
  if (request.method !== 'GET') return null
  if (request.cache === 'no-store') return null
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return null
  const accept = request.headers.get('accept') ?? ''
  if (accept.includes('text/event-stream')) return null
  if (request.headers.get('range') !== null) return null
  // Plugin bundles (including ?? combo URLs whose path does not end in .js)
  // carry a rev fingerprint and are immutable; the modules bootstrap bundle
  // rides this route, so offline cold start needs it cached.
  if (url.pathname.startsWith('/plugins/')) return { key: url.href, mode: 'first' }
  if (request.mode === 'navigate' || accept.includes('text/html') || /\\.html?$/i.test(url.pathname)) {
    return { key: url.href, mode: htmlHasRev(url) ? 'first' : 'swr' }
  }
  if (ASSET_EXT.test(url.pathname)) return { key: url.href, mode: 'first' }
  return null
}
async function waitForPair() {
  if (pairValue) return pairValue
  const cache = await caches.open(PAIR_CACHE)
  const stored = await cache.match(PAIR_CACHE_KEY)
  if (stored) {
    const state = await stored.json()
    if (state.revoked) { revoked = true; return null }
    pairValue = state.pair
    return pairValue
  }
  return new Promise(resolve => { pairWaiters.push(resolve) })
}
self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', event => { event.waitUntil(self.clients.claim()) })
self.addEventListener('message', event => {
  if (!event.data) return
  if (event.data.type === 'dshmb-keepalive') {
    // Page-side liveness ping: receiving the message resets the browser's SW
    // idle timer; reply on the transferred port so the page notices death.
    const reply = { type: 'dshmb-keepalive-ack', ok: true, instanceId: SW_INSTANCE_ID }
    const port = event.ports && event.ports[0]
    try {
      if (port && typeof port.postMessage === 'function') port.postMessage(reply)
      else if (event.source && typeof event.source.postMessage === 'function') event.source.postMessage(reply)
    } catch (error) {
      console.error('[dsh-mobile-bridge] keepalive reply failed', error)
    }
    return
  }
  if (event.data.type === 'pair') {
    if (wsValue) wsValue.close(1000, 'pair replaced')
    wsValue = null
    wsPromise = null
    if (!revoked) {
      const replacedError = new Error('pair replaced')
      for (const [id, entry] of pending) failPending(id, entry, replacedError)
    }
    pending.clear()
    pairValue = event.data.pair
    keyPromise = null
    assetCachePromise = null
    sessionCachePromise = null
    sessionCacheKeyPromise = null
    revoked = false
    pairingRequired = false
    resolvePhoneConfig(pairValue)
    for (const resolve of pairWaiters) resolve(pairValue)
    pairWaiters = []
    const persist = caches.open(PAIR_CACHE).then(cache => cache.put(PAIR_CACHE_KEY, new Response(JSON.stringify({ pair: pairValue }), { headers: { 'content-type': 'application/json' } })))
    event.waitUntil(persist.then(() => { event.ports[0].postMessage({ ready: true }) }))
    // Rotation: open the new per-pair bucket and delete every older one.
    event.waitUntil(assetCache().catch(error => { console.error('[dsh-mobile-bridge] asset cache rotation failed', error) }))
    if (cacheConfig.enabled) {
      event.waitUntil(sessionCache().catch(error => { console.error('[dsh-mobile-bridge] session cache rotation failed', error) }))
    }
    scheduleHeartbeat()
    return
  }
  if (event.data.type === 'pair-confirmed') {
    // 登录 cookie 已建立：清掉未认证 WS 留下的 pairingRequired，重置 WS 状态后再预取与心跳。
    if (wsValue) {
      const previous = wsValue
      wsValue = null
      wsPromise = null
      previous.close(1000, 'pair confirmed')
    }
    pairingRequired = false
    if (event.ports[0]) event.ports[0].postMessage({ ready: true })
    // 配对成功后预取核心资产清单（HTML 壳与其声明的脚本/样式），冷启动/弱网秒开。
    event.waitUntil(precacheCoreAssets().catch(error => { console.error('[dsh-mobile-bridge] core asset precache failed', error) }))
    scheduleHeartbeat()
    return
  }
  if (event.data.type === 'network-state') {
    const state = event.data.state
    if (state === 'wifi' || state === 'cellular' || state === 'offline') {
      networkType = state
      scheduleHeartbeat()
    }
    return
  }
  if (event.data.type === 'page-visible') {
    // 回前台急切重连：不等心跳周期。
    if (!revoked && !pairingRequired && pairValue && (!wsValue || wsValue.readyState === WebSocket.CLOSED)) {
      void wsReady().catch(error => { console.error('[dsh-mobile-bridge] foreground reconnect failed', error) })
    }
    scheduleHeartbeat()
    return
  }
  if (event.data.type === 'application-websocket') {
    const port = event.ports[0]
    if (revoked) {
      port.start()
      pending.set('q' + (++counter), { websocketPort: port })
      return
    }
    event.waitUntil(openApplicationSocket(event.data, port).catch(error => {
      console.error('[dsh-mobile-bridge] application websocket setup failed', error)
      // 应用 WS 建连失败与 HTTP 中继失败同属离线证据：置离线态供 guard 横幅。
      if (!revoked) setOffline(true)
      port.postMessage({ kind: 'websocket-error', message: error.message })
    }))
  }
})

let wsPromise = null
let wsValue = null
let counter = 0
const pending = new Map()

// Pending relay request deadline: an HTTP/SSE request the desktop never answers
// (dead desktop, half-open relay) must fail the page fetch instead of hanging
// it forever.
const RELAY_REQUEST_TIMEOUT_MS = 30000
function clearPendingTimers(entry) {
  if (entry.timer != null) { clearTimeout(entry.timer); entry.timer = null }
  if (entry.openTimer != null) { clearTimeout(entry.openTimer); entry.openTimer = null }
}
function completePending(id, entry) {
  clearPendingTimers(entry)
  if (pending.get(id) === entry) pending.delete(id)
}
function failPending(id, entry, error) {
  completePending(id, entry)
  if (entry.websocketPort) {
    entry.websocketPort.postMessage({ kind: 'websocket-error', message: error && error.message ? error.message : String(error) })
    entry.websocketPort.close()
    return
  }
  if (entry.controller) entry.controller.error(error)
  if (typeof entry.reject === 'function') entry.reject(error)
}
function armRequestTimeout(id, entry) {
  entry.timer = setTimeout(() => {
    if (pending.get(id) !== entry) return
    console.error('[dsh-mobile-bridge] relay request timed out')
    failPending(id, entry, new Error('relay request timed out'))
  }, RELAY_REQUEST_TIMEOUT_MS)
}

function wsReady() {
  if (wsPromise) return wsPromise
  wsPromise = new Promise((resolve, reject) => {
    const ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '${base}/ws/client')
    wsValue = ws
    ws.onopen = () => {
      lastAckAt = Date.now()
      setOffline(false)
      scheduleHeartbeat()
      resolve(ws)
    }
    ws.onerror = () => {
      const error = new Error('bridge socket failed')
      console.error('[dsh-mobile-bridge] bridge socket failed', error)
      reject(error)
    }
    ws.onclose = event => {
      const isCurrent = wsValue === ws
      if (!isCurrent) return
      wsValue = null
      wsPromise = null
      stopHeartbeat()
      const error = new Error('bridge socket closed')
      // 普通传输断开结算请求并触发重连；4003 定向下线保留现有请求为静默终态，直到用户离开 modal。
      const settlePending = () => {
        for (const [id, entry] of pending) failPending(id, entry, error)
        pending.clear()
      }
      if (event.code === 4003 && isCurrent) {
        // 4003 保留现有请求为静默终态：只摘掉兜底计时器，不让它们稍后超时反转结果。
        for (const entry of pending.values()) clearPendingTimers(entry)
        pairValue = null
        keyPromise = null
        assetCachePromise = null
        sessionCachePromise = null
        sessionCacheKeyPromise = null
        revoked = true
        void caches.open(PAIR_CACHE).then(cache => cache.put(PAIR_CACHE_KEY, new Response(JSON.stringify({ revoked: true }), { headers: { 'content-type': 'application/json' } }))).catch(error => { console.error('[dsh-mobile-bridge] revoked pair persistence failed', error) })
        // 撤销即清：全部 per-pair 资产桶与加密会话快照桶一并删除。
        void caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(ASSET_CACHE_PREFIX) || key.startsWith(SESSION_CACHE_PREFIX)).map(key => caches.delete(key)))).catch(error => { console.error('[dsh-mobile-bridge] revoked cache clear failed', error) })
        void self.clients.matchAll({ type: 'window' })
          .then(clients => {
            for (const client of clients) client.postMessage({ type: 'dsh-mobile-bridge:revoked' })
          })
          .catch(error => { console.error('[dsh-mobile-bridge] revoked client notification failed', error) })
        return
      }
      if (event.code === 4004) {
        // 需要重新配对：心跳重试无意义，等新扫码。
        pairingRequired = true
        settlePending()
        return
      }
      settlePending()
      scheduleHeartbeat()
    }
    // 帧必须按到达顺序解密/投递：解密是异步的，逐帧并发会让大帧（快照）被后面的小帧插队。
    let inbound = Promise.resolve()
    ws.onmessage = event => {
      inbound = inbound.then(async () => {
        const frame = JSON.parse(event.data)
        if (frame.heartbeat === true) { lastAckAt = Date.now(); return }
        const entry = pending.get(frame.id)
        if (!entry) { await consumeNotify(frame); return }
        try {
          if (entry.websocketPort) {
            const payload = await decryptJSON(entry.key, frame.blob)
            if (payload.kind === 'websocket-open' && entry.openTimer != null) { clearTimeout(entry.openTimer); entry.openTimer = null }
            entry.websocketPort.postMessage(payload)
            if (payload.kind === 'websocket-close') { entry.websocketPort.close(); completePending(frame.id, entry) }
            return
          }
          if (frame.end) { entry.controller.close(); completePending(frame.id, entry); return }
          if (frame.stream) {
            const head = await decryptJSON(entry.key, frame.blob)
            entry.status = head.status; entry.headers = head.headers
            if (entry.timer != null) { clearTimeout(entry.timer); entry.timer = null }
            entry.resolve()
            return
          }
          if (frame.chunk !== undefined) { const payload = await decryptJSON(entry.key, frame.chunk); const bytes = base64ToBytes(payload.d); entry.controller.enqueue(bytes); return }
          const full = await decryptJSON(entry.key, frame.blob)
          let body = base64ToBytes(full.body ?? '')
          if (full.compression === 'gzip') {
            const decompressed = new Blob([body]).stream().pipeThrough(new DecompressionStream('gzip'))
            body = new Uint8Array(await new Response(decompressed).arrayBuffer())
          }
          setOffline(false)
          if (entry.sessionRead && full.status === 304) {
            let replayed = null
            try {
              replayed = await serveCachedSession(entry.sessionRead)
            } catch (error) {
              console.error('[dsh-mobile-bridge] session cache revalidation replay failed', error)
            }
            if (replayed) {
              completePending(frame.id, entry)
              entry.resolve(replayed)
              return
            }
          }
          if (entry.sessionRead && full.status === 200) {
            void snapshotSessionResponse(entry.sessionRead, full.status, full.headers, body).catch(error => { console.error('[dsh-mobile-bridge] session cache snapshot failed', error) })
          }
          if ((full.headers?.['content-type'] ?? '').includes('text/html')) {
            let html = new TextDecoder().decode(body)
            if (!html.includes('${base}/bridge/socket-client.js')) html = html.replace('</head>', '${head}' + '<script src="${base}/bridge/socket-client.js?v=${BRIDGE_SCRIPT_VERSION}"></script><script src="${base}/bridge/shell-guard.js?v=${BRIDGE_SCRIPT_VERSION}"></script></head>')
            else if (!html.includes('${base}/bridge/manifest.webmanifest')) html = html.replace('</head>', '${head}' + '</head>')
            body = new TextEncoder().encode(html)
          }
          completePending(frame.id, entry)
          const response = new Response(body, { status: full.status, headers: full.headers })
          if (entry.cache && entry.cacheKey && full.status === 200) {
            void entry.cache.put(entry.cacheKey, response.clone()).catch(error => { console.error('[dsh-mobile-bridge] asset cache put failed', error) })
          }
          entry.resolve(response)
        } catch (error) {
          console.error('[dsh-mobile-bridge] response decrypt failed', error)
          failPending(frame.id, entry, error)
        }
      }).catch(error => { console.error('[dsh-mobile-bridge] relay frame handling failed', error) })
    }
  })
  return wsPromise
}

// Application-WS open handshake deadline. Slow mobile links used to hang the
// app's stream open forever; a generous configurable default fails fast into a
// retry instead. Page localStorage override wins over pair config, then 15s.
const STREAM_OPEN_TIMEOUT_DEFAULT = 15000
function resolveStreamOpenTimeout(command, pair) {
  const candidates = [command && command.streamOpenTimeoutMs, pair && pair.streamOpenTimeoutMs]
  for (const value of candidates) {
    const parsed = typeof value === 'string' ? parseInt(value, 10) : value
    if (typeof parsed === 'number' && Number.isFinite(parsed) && parsed >= 1000 && parsed <= 120000) return parsed
  }
  return STREAM_OPEN_TIMEOUT_DEFAULT
}

async function openApplicationSocket(command, port) {
  const pair = await waitForPair()
  if (revoked) throw new Error('device revoked')
  if (!keyPromise) keyPromise = deriveKey(pair.k ?? '', pair.s)
  const key = await keyPromise
  const id = 'w' + (++counter)
  let ws
  const entry = { key, websocketPort: port, openTimer: null }
  pending.set(id, entry)
  const failOpen = message => {
    if (pending.get(id) !== entry) return
    failPending(id, entry, new Error(message))
  }
  entry.openTimer = setTimeout(() => failOpen('stream open timed out'), resolveStreamOpenTimeout(command, pair))
  let outbound = Promise.resolve()
  port.onmessage = event => {
    outbound = outbound.then(async () => {
      const message = event.data
      const blob = await encryptJSON(key, message.kind === 'websocket-message'
        ? { kind: 'websocket-message', data: message.data, binary: message.binary }
        : { kind: 'websocket-close', code: message.code, reason: message.reason })
      ws.send(JSON.stringify({ id, blob }))
    }).catch(error => {
      console.error('[dsh-mobile-bridge] application websocket request failed', error)
      port.postMessage({ kind: 'websocket-error', message: error.message })
    })
  }
  port.start()
  try {
    ws = await wsReady()
    const blob = await encryptJSON(key, { kind: 'websocket-open', path: relaySocketPath(command.path), protocols: command.protocols })
    ws.send(JSON.stringify({ id, blob }))
  } catch (error) {
    failOpen(error.message || 'stream open failed')
    throw error
  }
}

function revokedResponse() {
  const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>设备已下线</title><style>*{box-sizing:border-box}body{margin:0;padding:32px 20px;background:#0d1015;color:#f4f7fb;font:14px/1.5 system-ui,sans-serif}main{max-width:390px;margin:10vh auto;padding:8px}img{display:block;width:56px;height:56px;border-radius:14px}h1{margin:24px 0 8px;font-size:20px}p{margin:0;color:#aeb8c8}a{display:grid;height:44px;margin-top:24px;place-items:center;border-radius:8px;background:#405de6;color:white;font-weight:650;text-decoration:none}</style></head><body><main><img src="${base}/bridge/wanxiang-logo.svg" alt="万相"><h1>此设备已下线</h1><p>请在桌面端重新扫码后连接。</p><a href="${base}/bridge/?revoked=1">返回配对</a></main></body></html>'
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
}

// One live relay round trip. Cacheable GETs carry their bucket so the decrypted
// 200 response is written back after decryption; everything else is unchanged.
async function relayFetch(request, url, pair, plan, cache) {
  if (!keyPromise) keyPromise = deriveKey(pair.k ?? '', pair.s)
  const key = await keyPromise
  const bodyBytes = new Uint8Array(await request.arrayBuffer())
  const id = 'r' + (++counter)
  let sessionRead = null
  if (cacheConfig.enabled && request.method === 'POST' && SESSION_READ_PATHS.has(url.pathname)) {
    const bodyText = new TextDecoder().decode(bodyBytes)
    sessionRead = { pathname: url.pathname, bodyText, cacheKey: sessionCacheKeyFor(url.pathname, bodyText), fingerprint: await requestFingerprint(bodyText) }
    try {
      const cache = await sessionCache()
      const hit = await cache.match(sessionRead.cacheKey)
      if (hit) {
        const stored = await hit.clone().json()
        if (Date.now() - stored.storedAt > cacheConfig.ttlDays * 86400000) await cache.delete(sessionRead.cacheKey)
        else if (typeof stored.etag === 'string' && stored.etag !== '' && stored.fingerprint === sessionRead.fingerprint) sessionRead.etag = stored.etag
      }
    } catch (error) {
      console.error('[dsh-mobile-bridge] session cache metadata failed', error)
    }
  }
  const headers = { accept: request.headers.get('accept') ?? '' }
  const contentType = request.headers.get('content-type')
  if (contentType !== null) headers['content-type'] = contentType
  // 会话读取走条件请求：内容未变时桌面端回 304，SW 复用加密快照，只传少量头部。
  if (sessionRead) {
    headers['x-dsh-rpc-etag'] = '1'
    if (sessionRead.etag) headers['if-none-match'] = sessionRead.etag
  }
  const blob = await encryptJSON(key, {
    kind: 'http',
    method: request.method,
    path: url.pathname + url.search,
    headers,
    body: bytesToBase64(bodyBytes),
    bodyEncoding: 'base64',
  })
  let ws
  try {
    ws = await wsReady()
  } catch (error) {
    if (revoked) return revokedResponse()
    console.error('[dsh-mobile-bridge] bridge connection failed', error)
    return offlineResponse(url, sessionRead)
  }
  if ((request.headers.get('accept') ?? '').includes('text/event-stream')) {
    let resolveStream
    const entry = { key, controller: null, resolve: null, reject: null, status: 200, headers: {}, timer: null }
    const streamPromise = new Promise((resolve, reject) => { resolveStream = resolve; entry.reject = reject })
    const readable = new ReadableStream({
      start(value) { entry.controller = value },
      cancel() { completePending(id, entry) },
    })
    entry.resolve = () => resolveStream(new Response(readable, { headers: { 'content-type': 'text/event-stream' } }))
    pending.set(id, entry)
    armRequestTimeout(id, entry)
    ws.send(JSON.stringify({ id, blob, streamHint: true }))
    return streamPromise.catch(error => {
      if (revoked) return revokedResponse()
      console.error('[dsh-mobile-bridge] relay stream request failed', error)
      return offlineResponse(url, sessionRead)
    })
  }
  return new Promise((resolve, reject) => {
    const entry = { key, resolve, reject, cache: plan && cache ? cache : null, cacheKey: plan ? plan.key : null, sessionRead, timer: null }
    pending.set(id, entry)
    armRequestTimeout(id, entry)
    ws.send(JSON.stringify({ id, blob }))
  }).catch(error => {
    if (revoked) return revokedResponse()
    console.error('[dsh-mobile-bridge] relay request failed', error)
    return offlineResponse(url, sessionRead)
  })
}

// The relay serves these static scripts under /bridge/ (excluded from the tunnel
// below), but the offline shell needs them: the guard owns the offline banner and
// socket-client owns the application-WS facade. Fetch network-first with a
// per-pair cache fallback so deployed page-script fixes reach already-paired
// phones on their next load; the cache key is the full URL, including the ?v= query.
const BRIDGE_STATIC_PREFIX = '${base}/bridge/'
const BRIDGE_STATIC_SCRIPTS = new Set(['socket-client.js', 'shell-guard.js', 'pwa-install.js', 'client.js'])
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method === 'GET' && url.pathname.startsWith(BRIDGE_STATIC_PREFIX) && BRIDGE_STATIC_SCRIPTS.has(url.pathname.slice(BRIDGE_STATIC_PREFIX.length))) {
    event.respondWith((async () => {
      const pair = await waitForPair()
      if (!pair || revoked) return fetch(event.request, { cache: 'no-store' })
      const cache = await assetCache()
      const cacheKey = url.href
      let response
      try {
        response = await fetch(event.request, { cache: 'no-store' })
      } catch (error) {
        const hit = await cache.match(cacheKey)
        if (hit) return hit
        throw error
      }
      if (response.ok) {
        event.waitUntil(cache.put(cacheKey, response.clone()).catch(error => { console.error('[dsh-mobile-bridge] bridge script cache failed', error) }))
        return response
      }
      const cached = await cache.match(cacheKey)
      return cached || response
    })())
    return
  }
  if (url.pathname.startsWith('${base}/bridge') || url.pathname === '${base}/sw.js' || url.pathname.startsWith('${base}/ws')) return
  const relayUrl = relayUrlFor(url)
  event.respondWith((async () => {
    let pair
    try {
      pair = await waitForPair()
    } catch (error) {
      console.error('[dsh-mobile-bridge] persisted pair state failed', error)
      return new Response('Mobile Bridge pair state failed', { status: 500 })
    }
    if (revoked) {
      if (event.request.mode === 'navigate') return revokedResponse()
      return new Promise(() => {})
    }
    const request = event.request
    const plan = assetCachePlan(request, relayUrl)
    let cache = null
    if (plan) {
      try {
        cache = await assetCache()
        const hit = await cache.match(plan.key)
        if (hit) {
          // Un-versioned shell: render the cached bytes now, refresh in background.
          if (plan.mode === 'swr') {
            event.waitUntil(relayFetch(request, relayUrl, pair, plan, cache).catch(error => { console.error('[dsh-mobile-bridge] asset revalidation failed', error) }))
          }
          return hit
        }
      } catch (error) {
        console.error('[dsh-mobile-bridge] asset cache unavailable', error)
        cache = null
      }
    }
    return relayFetch(request, relayUrl, pair, plan, cache)
  })())
})
`
}

/** Default root-deployment service worker source. */
export const SW_SOURCE = swSource('')

export const SOCKET_CLIENT_SOURCE = `/* E2EE WebSocket facade for the relayed Harness application. */
(function () {
  function bytesToBase64(bytes) { var out = ''; for (var value of bytes) out += String.fromCharCode(value); return btoa(out) }
  function base64ToBytes(value) { var raw = atob(value); var out = new Uint8Array(raw.length); for (var i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i); return out }
  // Facades backed by the current service worker instance. Keepalive recovery
  // fails these sockets so the Harness ConnectionController reconnects in place.
  var bridgeSockets = new Set()
  class BridgeWebSocket extends EventTarget {
    static CONNECTING = 0
    static OPEN = 1
    static CLOSING = 2
    static CLOSED = 3
    constructor(url, protocols) {
      super()
      var target = new URL(String(url), location.href)
      var socketProtocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      if (target.protocol !== socketProtocol || target.host !== location.host) throw new DOMException('Cross-origin WebSocket is not available through Mobile Bridge', 'SecurityError')
      this.url = target.href
      this.protocol = ''
      this.extensions = ''
      this.readyState = BridgeWebSocket.CONNECTING
      this.bufferedAmount = 0
      this.binaryType = 'blob'
      this.onopen = null
      this.onmessage = null
      this.onerror = null
      this.onclose = null
      this._port = new MessageChannel()
      this._port.port1.onmessage = event => {
        var message = event.data
        if (message.kind === 'websocket-open') {
          console.info('[dsh-mobile-bridge] application websocket facade opened', target.pathname)
          this.protocol = message.protocol
          this.readyState = BridgeWebSocket.OPEN
          this._emit(new Event('open'))
          return
        }
        if (message.kind === 'websocket-message') {
          var data = message.binary
            ? (this.binaryType === 'arraybuffer' ? base64ToBytes(message.data).buffer : new Blob([base64ToBytes(message.data)]))
            : message.data
          this._emit(new MessageEvent('message', { data: data }))
          return
        }
        if (message.kind === 'websocket-close') {
          this.readyState = BridgeWebSocket.CLOSED
          bridgeSockets.delete(this)
          this._emit(new CloseEvent('close', { code: message.code, reason: message.reason, wasClean: true }))
          this._port.port1.close()
          return
        }
        this._fail(new Error(message.message || 'application websocket failed'))
      }
      this._port.port1.start()
      var protocolList = protocols === undefined ? [] : (Array.isArray(protocols) ? protocols : [protocols])
      var streamOpenTimeoutMs
      try {
        var rawTimeout = localStorage.getItem('dshmb-stream-open-timeout-ms')
        if (rawTimeout !== null) { var parsedTimeout = parseInt(rawTimeout, 10); if (isFinite(parsedTimeout) && parsedTimeout > 0) streamOpenTimeoutMs = parsedTimeout }
      } catch (err) {}
      navigator.serviceWorker.controller.postMessage({ type: 'application-websocket', path: target.pathname + target.search, protocols: protocolList, streamOpenTimeoutMs: streamOpenTimeoutMs }, [this._port.port2])
      bridgeSockets.add(this)
    }
    _emit(event) {
      this.dispatchEvent(event)
      var handler = this['on' + event.type]
      if (typeof handler === 'function') handler.call(this, event)
    }
    _fail(error) {
      if (this.readyState === BridgeWebSocket.CLOSED) return
      bridgeSockets.delete(this)
      console.error('[dsh-mobile-bridge] application websocket facade failed', error)
      this.readyState = BridgeWebSocket.CLOSED
      this._emit(new ErrorEvent('error', { error: error, message: error.message }))
      this._emit(new CloseEvent('close', { code: 1011, reason: error.message, wasClean: false }))
      this._port.port1.close()
    }
    send(data) {
      if (this.readyState !== BridgeWebSocket.OPEN) throw new DOMException('WebSocket is not open', 'InvalidStateError')
      if (typeof data === 'string') {
        this._port.port1.postMessage({ kind: 'websocket-message', data: data, binary: false })
        return
      }
      if (data instanceof Blob) {
        data.arrayBuffer().then(buffer => { if (this.readyState === BridgeWebSocket.OPEN) this.send(buffer) }).catch(error => { this._fail(error) })
        return
      }
      var bytes = data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      this._port.port1.postMessage({ kind: 'websocket-message', data: bytesToBase64(bytes), binary: true })
    }
    close(code, reason) {
      if (this.readyState === BridgeWebSocket.CLOSING || this.readyState === BridgeWebSocket.CLOSED) return
      this.readyState = BridgeWebSocket.CLOSING
      this._port.port1.postMessage({ kind: 'websocket-close', code: code === undefined ? 1000 : code, reason: reason === undefined ? '' : String(reason) })
    }
  }
  BridgeWebSocket.prototype.CONNECTING = BridgeWebSocket.CONNECTING
  BridgeWebSocket.prototype.OPEN = BridgeWebSocket.OPEN
  BridgeWebSocket.prototype.CLOSING = BridgeWebSocket.CLOSING
  BridgeWebSocket.prototype.CLOSED = BridgeWebSocket.CLOSED
  globalThis.WebSocket = BridgeWebSocket

  // Keep the service worker alive and recover from its death without replacing
  // the page. Gecko terminates idle workers (timers and sockets inside the
  // worker do not count as page activity), which closes the tunnel and leaves
  // this facade stuck OPEN on a dead MessageChannel port. Ping the controller
  // and expect an ack; a missing ack, missing controller, or changed worker
  // instance fails the affected facades so the Harness client's
  // ConnectionController reconnects them through the live worker in place.
  ;(function () {
    if (!navigator.serviceWorker) return
    var PING_INTERVAL_MS = 20000
    var ACK_TIMEOUT_MS = 6000
    var pendingPing = null
    var workerInstance = null

    function failSockets(reason) {
      console.warn('[dsh-mobile-bridge] service worker keepalive failed: ' + reason)
      var error = new Error('service worker connection lost (' + reason + ')')
      for (var socket of Array.from(bridgeSockets)) {
        try { socket._fail(error) } catch (err) {}
      }
    }
    function ping() {
      if (pendingPing !== null) return
      var controller = navigator.serviceWorker.controller
      if (!controller) {
        workerInstance = null
        failSockets('no-controller')
        return
      }
      var channel = new MessageChannel()
      var attempt = { channel: channel, timer: null, settled: false }
      pendingPing = attempt
      function finish(ok, reply) {
        if (attempt.settled) return
        attempt.settled = true
        if (attempt.timer !== null) { clearTimeout(attempt.timer); attempt.timer = null }
        if (pendingPing === attempt) pendingPing = null
        try { channel.port1.close() } catch (err) {}
        if (!ok) { failSockets('ack-timeout'); return }
        if (reply && typeof reply.instanceId === 'string') {
          if (workerInstance === null) workerInstance = reply.instanceId
          else if (workerInstance !== reply.instanceId) {
            workerInstance = reply.instanceId
            failSockets('worker-restarted')
          }
        }
      }
      channel.port1.onmessage = function (event) {
        var reply = event && event.data
        if (reply && reply.ok === true) finish(true, reply)
        else finish(false, reply)
      }
      attempt.timer = setTimeout(function () { finish(false, null) }, ACK_TIMEOUT_MS)
      try {
        controller.postMessage({ type: 'dshmb-keepalive' }, [channel.port2])
      } catch (err) {
        finish(false, null)
      }
    }
    function cancelPendingPing() {
      if (pendingPing === null) return
      var attempt = pendingPing
      pendingPing = null
      attempt.settled = true
      if (attempt.timer !== null) { clearTimeout(attempt.timer); attempt.timer = null }
      try { attempt.channel.port1.close() } catch (err) {}
    }
    setInterval(ping, PING_INTERVAL_MS)
    setTimeout(ping, 0)
    if (typeof navigator.serviceWorker.addEventListener === 'function') {
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        cancelPendingPing()
        ping()
      })
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible') return
        // A ping started before background suspension targets the old worker
        // and will never be answered; replace it with a fresh ping on the live controller.
        cancelPendingPing()
        ping()
      })
    }
  })()
})()
`

/**
 * Shell guard injected into every relayed page and the landing page: the
 * biometric local-access lock, push token registration on relayed pages,
 * kind-level notify/offline banners, and native network-state forwarding to
 * the SW. Without window.dshNative (plain browser) every native surface
 * degrades to the current behavior: no lock, no native push, WS notify only.
 */
/**
 * Build the shell guard script for one relay base path prefix.
 * @param base - Normalized relay base path prefix ('' for root).
 * @returns The shell guard JavaScript source.
 */
export function shellGuardSource(base = ''): string {
  return `/* DSH mobile bridge shell guard: biometric lock, push registration, banners, network forwarding. */
(function () {
  var COPY = {
    zh: {
      approvalNeeded: '需要你的审批', turnFailed: '任务失败', open: '查看',
      offline: '离线模式：只读缓存，写操作暂不可用',
      locked: '已锁定', unlock: '生物识别解锁', unlockReason: '解锁万相',
      denied: '识别被拒绝，请重试', unlockFailed: '解锁失败，请重试'
    },
    en: {
      approvalNeeded: 'Approval needed', turnFailed: 'Task failed', open: 'Open',
      offline: 'Offline: read-only cache, writes unavailable',
      locked: 'Locked', unlock: 'Unlock with biometrics', unlockReason: 'Unlock Wanxiang',
      denied: 'Denied. Try again.', unlockFailed: 'Unlock failed. Try again.'
    }
  }
  var language = (navigator.language || 'zh').toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en'
  function tr(key) { return COPY[language][key] }
  var KIND_KEY = { 'approval-needed': 'approvalNeeded', 'turn-failed': 'turnFailed' }
  var LOCK_KEY = 'dshmb-unlocked-at'
  var ACTIVE_KEY = 'dshmb-last-active'
  // 生物锁默认关闭（0）；仅当壳上报 biometricIdleLockSeconds > 0 时才启用。
  var idleSeconds = 0
  var locked = false
  var lockOverlay = null

  function postToSw(message) {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage(message)
  }

  function onBody(fn) {
    if (document.body) fn()
    else document.addEventListener('DOMContentLoaded', fn, { once: true })
  }

  function makeBanner(id) {
    var existing = document.getElementById(id)
    if (existing) existing.remove()
    var bar = document.createElement('div')
    bar.id = id
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483645;display:flex;align-items:center;gap:12px;padding:calc(8px + env(safe-area-inset-top)) 16px 8px;background:#1b2330;color:#f4f7fb;font:600 14px/1.4 system-ui,sans-serif;box-shadow:0 2px 12px rgba(0,0,0,.35)'
    onBody(function () { document.body.appendChild(bar) })
    return bar
  }

  function showPushBanner(payload) {
    // 完成通知已停用：兼容旧桌面插件/壳发来的 turn-done，直接忽略。
    if (!payload || payload.kind === 'turn-done') return
    var key = KIND_KEY[payload.kind]
    if (!key) return
    var bar = makeBanner('dshmb-push-banner')
    var text = document.createElement('span')
    text.textContent = tr(key)
    text.style.cssText = 'flex:1;min-width:0'
    var action = document.createElement('button')
    action.textContent = tr('open')
    action.style.cssText = 'min-height:44px;padding:0 18px;border:0;border-radius:8px;background:#405de6;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer'
    action.onclick = function () { location.assign('${base}/') }
    bar.appendChild(text)
    bar.appendChild(action)
    setTimeout(function () { if (bar.parentNode) bar.remove() }, 8000)
  }

  function showOfflineBanner(offline) {
    var existing = document.getElementById('dshmb-offline-banner')
    if (existing) existing.remove()
    if (!offline) return
    var bar = makeBanner('dshmb-offline-banner')
    var text = document.createElement('span')
    text.textContent = tr('offline')
    bar.appendChild(text)
  }

  function idleExceeded() {
    if (!(idleSeconds > 0)) return false
    var lastActive = Number(localStorage.getItem(ACTIVE_KEY) || 0)
    return lastActive > 0 && Date.now() - lastActive > idleSeconds * 1000
  }

  function engageLock(bridge) {
    if (locked) return
    locked = true
    lockOverlay = document.createElement('div')
    lockOverlay.id = 'dshmb-lock'
    lockOverlay.style.cssText = 'position:fixed;inset:0;z-index:2147483646;display:grid;place-items:center;background:#0d1015;color:#f4f7fb;font:14px/1.6 system-ui,sans-serif;text-align:center;padding:24px'
    var card = document.createElement('div')
    var title = document.createElement('p')
    title.textContent = tr('locked')
    title.style.cssText = 'font-size:18px;font-weight:650;margin:0 0 16px'
    var status = document.createElement('p')
    status.textContent = ''
    status.style.cssText = 'min-height:22px;margin:0 0 16px;color:#aeb8c8'
    var button = document.createElement('button')
    button.textContent = tr('unlock')
    button.style.cssText = 'min-height:44px;padding:0 24px;border:0;border-radius:8px;background:#405de6;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer'
    var attempt = function () {
      button.disabled = true
      status.textContent = ''
      bridge.request('biometric.unlock', { reason: tr('unlockReason') }).then(function () {
        locked = false
        localStorage.setItem(LOCK_KEY, String(Date.now()))
        localStorage.setItem(ACTIVE_KEY, String(Date.now()))
        if (lockOverlay) { lockOverlay.remove(); lockOverlay = null }
      }).catch(function (error) {
        button.disabled = false
        status.textContent = error && error.code === 'denied' ? tr('denied') : tr('unlockFailed')
        console.error('[dsh-mobile-bridge] biometric unlock failed', error)
      })
    }
    button.onclick = attempt
    card.appendChild(title)
    card.appendChild(status)
    card.appendChild(button)
    lockOverlay.appendChild(card)
    onBody(function () { document.body.appendChild(lockOverlay) })
    attempt()
  }

  function whenNative(timeoutMs) {
    return new Promise(function (resolve) {
      if (window.dshNative) { resolve(window.dshNative); return }
      var started = Date.now()
      var timer = setInterval(function () {
        if (window.dshNative) { clearInterval(timer); resolve(window.dshNative) }
        else if (Date.now() - started > timeoutMs) { clearInterval(timer); resolve(null) }
      }, 50)
    })
  }

  function registerPush(bridge) {
    // landing 的注册由登录链负责；这里只覆盖已配对的中继页面（token 刷新）。
    if (location.pathname === '${base}/bridge/' || location.pathname === '${base}/bridge') return
    bridge.request('push.register').then(function (registration) {
      return fetch('${base}/bridge/api/push/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ platform: registration.platform, token: registration.token })
      })
    }).catch(function (error) {
      console.info('[dsh-mobile-bridge] push registration skipped', error)
    })
  }

  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('message', function (event) {
      var data = event.data
      if (!data) return
      if (data.type === 'dsh-mobile-bridge:push') showPushBanner(data.payload)
      if (data.type === 'dsh-mobile-bridge:offline') showOfflineBanner(data.offline)
    })
  }

  // 冷启动判定用 sessionStorage：壳进程重启即清空，页面刷新不清。
  var coldStart = sessionStorage.getItem('dshmb-alive') !== '1'
  sessionStorage.setItem('dshmb-alive', '1')

  whenNative(3000).then(function (bridge) {
    if (!bridge) return
    bridge.on('network.state', function (payload) { postToSw({ type: 'network-state', state: payload.type }) })
    bridge.on('push.event', function (payload) { showPushBanner(payload) })
    registerPush(bridge)
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        localStorage.setItem(ACTIVE_KEY, String(Date.now()))
      } else {
        postToSw({ type: 'page-visible' })
        if (idleExceeded()) engageLock(bridge)
      }
    })
    window.addEventListener('pagehide', function () { localStorage.setItem(ACTIVE_KEY, String(Date.now())) })
    return bridge.request('app.getInfo').then(function (info) {
      if (typeof info.biometricIdleLockSeconds === 'number' && info.biometricIdleLockSeconds >= 0) idleSeconds = info.biometricIdleLockSeconds
      return bridge.request('biometric.status')
    }).then(function (status) {
      // 生物锁默认关闭（idleSeconds = 0）：只有显式开启（>0）且设备有已录入生物识别时才上锁。
      if (!(idleSeconds > 0)) return
      // 无生物能力/未录入：公开版降级为无本地锁（现状）；警官设备口令路径在私有 overlay。
      if (!status.available || !status.enrolled) return
      if (coldStart || idleExceeded()) engageLock(bridge)
    }).catch(function (error) {
      console.info('[dsh-mobile-bridge] biometric lock unavailable', error)
    })
  })
})()
`
}

/** Default root-deployment shell guard source. */
export const SHELL_GUARD_SOURCE = shellGuardSource('')

/**
 * Build the landing-page client bootstrap script for one relay base path prefix.
 * @param base - Normalized relay base path prefix ('' for root).
 * @returns The client bootstrap JavaScript source.
 */
export function clientSource(base = ''): string {
  return `/* DSH mobile bridge client bootstrap: login, pairing, preferences, and SW registration. */
(function () {
${CRYPTO_JS}
  var $ = function (id) { return document.getElementById(id) }
  var COPY = {
    zh: {
      preferences: '显示偏好', title: '移动连接', scanFirst: '扫描桌面端显示的配对二维码', openScanner: '打开相机扫码', scannerTitle: '扫描配对二维码', closeScanner: '关闭相机', cameraStarting: '正在打开相机', cameraReady: '将二维码放入扫描框', cameraFocused: '正在连续对焦，请将二维码放入扫描框', cameraAdjusting: '正在自动调焦', cameraLocked: '已锁定清晰焦点，请将二维码放入扫描框', qrDetected: '已识别，正在连接', cameraUnavailable: '无法使用相机，请检查浏览器相机权限。', invalidPairQr: '请扫描桌面端显示的 Mobile Bridge 配对二维码。', email: '邮箱', emailPlaceholder: 'name@example.com',
      code: '验证码', codePlaceholder: '6 位验证码', send: '发送', sending: '发送中', sent: '验证码已发送',
      pairingCode: '配对码', pairingPlaceholder: '6 位字符', connect: '登录并连接', connecting: '正在连接', light: '浅色', dark: '深色',
      ownerCode: '桌面所有者邮箱收到验证码，请输入', passphrase: '输入桌面端设置的加密口令', cancelled: '已取消',
      serviceWorkerUnsupported: '此浏览器不支持 Service Worker。', serviceWorkerTimeout: '移动连接初始化超时，请重新扫描最新二维码或输入最新配对码。', serviceWorkerUpdateFailed: '移动连接更新失败，请刷新页面后重新配对。',
      unknownPair: '配对码无效或桌面端已离线，请扫描最新二维码或输入最新配对码。', expiredPair: '配对码已过期，请扫描最新二维码或输入最新配对码。',
      usedPair: '配对码已使用，请扫描最新二维码或输入最新配对码。', invalidCode: '验证码无效或已过期。',
      service: '桥接服务', serviceDefault: 'tokensfree（https://www.tokensfree.eu.cc）', serviceCustom: '自定义服务…', serviceUrlPlaceholder: 'https://example.com', serviceSwitch: '使用此服务',
      serviceCurrent: '当前服务：', serviceDefaultName: 'tokensfree', serviceCustomName: '自定义服务', serviceSame: '当前已使用此服务。', serviceSwitching: '正在切换桥接服务…',
      serviceInvalid: '请输入合法的 http(s) 服务地址，例如 https://www.tokensfree.eu.cc。',
      orPairCode: '或输入配对码', pairingCodePlaceholder: '6 位配对码', pairConnect: '用配对码连接', pairConnecting: '正在配对', pairCodeHint: '输入桌面端显示的 6 位配对码即可配对，无需扫码。',
      pairCodeInvalid: '请输入桌面端显示的 6 位配对码。', qrRequired: '该配对码暂不支持直接输入，请扫描桌面端二维码。', sealedInvalid: '配对信息无效，请重新输入配对码。'
    },
    en: {
      preferences: 'Display preferences', title: 'Mobile connection', scanFirst: 'Scan the pairing QR shown on the desktop', openScanner: 'Open camera scanner', scannerTitle: 'Scan pairing QR', closeScanner: 'Close camera', cameraStarting: 'Opening camera', cameraReady: 'Place the QR code inside the frame', cameraFocused: 'Continuous focus active. Place the QR code inside the frame', cameraAdjusting: 'Adjusting focus automatically', cameraLocked: 'Sharpest focus locked. Place the QR code inside the frame', qrDetected: 'QR recognized. Connecting', cameraUnavailable: 'The camera is unavailable. Check this browser’s camera permission.', invalidPairQr: 'Scan the Mobile Bridge pairing QR shown on the desktop.', email: 'Email', emailPlaceholder: 'name@example.com',
      code: 'Verification code', codePlaceholder: '6-digit code', send: 'Send', sending: 'Sending', sent: 'Code sent',
      pairingCode: 'Pairing code', pairingPlaceholder: '6 characters', connect: 'Sign in and connect', connecting: 'Connecting', light: 'Light', dark: 'Dark',
      ownerCode: 'Enter the code sent to the desktop owner email', passphrase: 'Enter the passphrase configured on the desktop', cancelled: 'Cancelled',
      serviceWorkerUnsupported: 'This browser does not support Service Workers.', serviceWorkerTimeout: 'Mobile connection setup timed out. Scan the latest QR code or enter the latest pairing code.', serviceWorkerUpdateFailed: 'Mobile connection update failed. Refresh the page and pair again.',
      unknownPair: 'The pairing code is invalid or the desktop is offline. Scan the latest QR code or enter the latest pairing code.', expiredPair: 'The pairing code expired. Scan the latest QR code or enter the latest pairing code.',
      usedPair: 'The pairing code was already used. Scan the latest QR code or enter the latest pairing code.', invalidCode: 'The verification code is invalid or expired.',
      service: 'Bridge service', serviceDefault: 'tokensfree (https://www.tokensfree.eu.cc)', serviceCustom: 'Custom service…', serviceUrlPlaceholder: 'https://example.com', serviceSwitch: 'Use this service',
      serviceCurrent: 'Current service:', serviceDefaultName: 'tokensfree', serviceCustomName: 'Custom service', serviceSame: 'This service is already active.', serviceSwitching: 'Switching bridge service…',
      serviceInvalid: 'Enter a valid http(s) service URL, for example https://www.tokensfree.eu.cc.',
      orPairCode: 'Or enter a pairing code', pairingCodePlaceholder: '6-character pairing code', pairConnect: 'Connect with pairing code', pairConnecting: 'Pairing', pairCodeHint: 'Enter the 6-character pairing code shown on the desktop to pair without scanning a QR code.',
      pairCodeInvalid: 'Enter the 6-character pairing code shown on the desktop.', qrRequired: 'This pairing code does not support direct entry yet. Scan the desktop QR code instead.', sealedInvalid: 'The pairing data is invalid. Enter the pairing code again.'
    }
  }
  var language = localStorage.getItem('dshmb-language') || (navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en')
  var theme = localStorage.getItem('dshmb-theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
  function tr(key) { return COPY[language][key] }
  function applyLanguage() {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
    document.querySelector('.preferences').setAttribute('aria-label', tr('preferences'))
    document.querySelectorAll('[data-i18n]').forEach(function (node) { node.textContent = tr(node.getAttribute('data-i18n')) })
    document.querySelectorAll('[data-i18n-placeholder]').forEach(function (node) { node.placeholder = tr(node.getAttribute('data-i18n-placeholder')) })
    document.querySelectorAll('[data-i18n-aria-label]').forEach(function (node) { node.setAttribute('aria-label', tr(node.getAttribute('data-i18n-aria-label'))) })
    $('langZh').setAttribute('aria-pressed', String(language === 'zh'))
    $('langEn').setAttribute('aria-pressed', String(language === 'en'))
    renderServiceHint()
  }
  function applyTheme() {
    document.documentElement.dataset.theme = theme
    $('themeLight').setAttribute('aria-pressed', String(theme === 'light'))
    $('themeDark').setAttribute('aria-pressed', String(theme === 'dark'))
  }
  $('langZh').onclick = function () { language = 'zh'; localStorage.setItem('dshmb-language', language); applyLanguage() }
  $('langEn').onclick = function () { language = 'en'; localStorage.setItem('dshmb-language', language); applyLanguage() }
  $('themeLight').onclick = function () { theme = 'light'; localStorage.setItem('dshmb-theme', theme); applyTheme() }
  $('themeDark').onclick = function () { theme = 'dark'; localStorage.setItem('dshmb-theme', theme); applyTheme() }

  var DEFAULT_BRIDGE_URL = 'https://www.tokensfree.eu.cc'
  // 外部输入只接受 http(s) 地址（可带配置的路径前缀与可选的 /bridge 后缀），拒绝凭据、查询串和其他路径。
  var BRIDGE_BASE = '${base}'
  function bridgeOriginOf(raw) {
    var value = String(raw || '').trim()
    if (!value) return ''
    var parsed
    try { parsed = new URL(value) } catch (error) { return '' }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return ''
    if (!parsed.hostname || parsed.username || parsed.password) return ''
    var path = parsed.pathname
    while (path.length > 1 && path.charAt(path.length - 1) === '/') path = path.slice(0, -1)
    if (path === '/') path = ''
    if (path.slice(-7) === '/bridge') path = path.slice(0, -7)
    if (path !== '' && path !== BRIDGE_BASE) return ''
    return parsed.origin + path
  }
  var currentBridgeOrigin = bridgeOriginOf(location.href) || (location.origin + BRIDGE_BASE)
  var storedBridgeUrl = ''
  try { storedBridgeUrl = bridgeOriginOf(localStorage.getItem('dshmb-bridge-url')) } catch (error) {}
  function renderServiceHint() {
    var target = $('serviceHint')
    if (!target) return
    var isDefault = currentBridgeOrigin === DEFAULT_BRIDGE_URL
    target.textContent = tr('serviceCurrent') + ' ' + (isDefault ? tr('serviceDefaultName') : tr('serviceCustomName')) + ' · ' + currentBridgeOrigin
  }
  function syncServiceOption() {
    var isDefault = currentBridgeOrigin === DEFAULT_BRIDGE_URL
    $('serviceSelect').value = isDefault ? 'default' : 'custom'
    $('customService').hidden = isDefault
    if (!isDefault) $('serviceUrl').value = currentBridgeOrigin
    renderServiceHint()
  }
  function switchBridgeService(origin) {
    if (origin === currentBridgeOrigin) {
      $('serviceError').textContent = tr('serviceSame')
      return
    }
    $('serviceError').textContent = tr('serviceSwitching')
    try { localStorage.setItem('dshmb-bridge-url', origin) } catch (error) {}
    location.assign(origin + '/bridge/')
  }
  $('serviceSelect').onchange = function () {
    $('serviceError').textContent = ''
    if ($('serviceSelect').value === 'default') {
      if (currentBridgeOrigin !== DEFAULT_BRIDGE_URL) switchBridgeService(DEFAULT_BRIDGE_URL)
      else { $('customService').hidden = true; renderServiceHint() }
      return
    }
    $('customService').hidden = false
    if (!$('serviceUrl').value) $('serviceUrl').value = storedBridgeUrl || (currentBridgeOrigin === DEFAULT_BRIDGE_URL ? '' : currentBridgeOrigin)
    $('serviceUrl').focus()
  }
  $('serviceSwitch').onclick = function () {
    var origin = bridgeOriginOf($('serviceUrl').value)
    if (!origin) { $('serviceError').textContent = tr('serviceInvalid'); return }
    switchBridgeService(origin)
  }
  $('serviceUrl').addEventListener('keydown', function (event) {
    if (event.key === 'Enter') { event.preventDefault(); $('serviceSwitch').onclick() }
  })
  syncServiceOption()
  applyLanguage()
  applyTheme()

  if (new URLSearchParams(location.search).has('revoked')) {
    localStorage.removeItem('dshmb-pair')
    history.replaceState(null, '', '${base}/bridge/')
  }
  function api(path, options) {
    return fetch('${base}/bridge' + path, Object.assign({ credentials: 'same-origin' }, options)).then(function (response) {
      return response.json().then(function (body) { if (!response.ok) throw new Error(body.error || response.status); return body })
    })
  }
  function errorText(message) {
    if (message === 'unknown or offline pairing code') return tr('unknownPair')
    if (message === 'pairing code expired') return tr('expiredPair')
    if (message === 'pairing code already used') return tr('usedPair')
    if (message === 'invalid or expired code') return tr('invalidCode')
    if (message === 'pairing code requires QR scan') return tr('qrRequired')
    if (message === 'sealedInvalid' || message === 'invalid sealed pairing secret') return tr('sealedInvalid')
    if (message === 'pairCodeInvalid') return tr('pairCodeInvalid')
    if (message === 'serviceWorkerUnsupported') return tr('serviceWorkerUnsupported')
    if (message === 'serviceWorkerTimeout') return tr('serviceWorkerTimeout')
    if (message === 'serviceWorkerUpdateFailed') return tr('serviceWorkerUpdateFailed')
    if (message === 'cancelled') return tr('cancelled')
    return message
  }
  function showError(error) {
    console.error('[dsh-mobile-bridge] phone action failed', error)
    $('x').textContent = errorText(String(error && error.message || error))
  }
  function waitForControl() {
    if (navigator.serviceWorker.controller) return Promise.resolve()
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        navigator.serviceWorker.removeEventListener('controllerchange', controlled)
        reject(new Error('serviceWorkerTimeout'))
      }, 10000)
      function controlled() {
        clearTimeout(timer)
        resolve()
      }
      navigator.serviceWorker.addEventListener('controllerchange', controlled, { once: true })
    })
  }
  function persistPair(registration, pair) {
    return new Promise(function (resolve, reject) {
      var channel = new MessageChannel()
      var timer = setTimeout(function () { reject(new Error('serviceWorkerTimeout')) }, 10000)
      channel.port1.onmessage = function () { clearTimeout(timer); resolve() }
      channel.port1.onmessageerror = function () { clearTimeout(timer); reject(new Error('serviceWorkerTimeout')) }
      registration.active.postMessage({ type: 'pair', pair: pair }, [channel.port2])
    })
  }
  function activateLatestWorker(registration) {
    return registration.update().then(function () {
      var worker = registration.installing || registration.waiting
      if (!worker || worker.state === 'activated') return registration
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          worker.removeEventListener('statechange', changed)
          reject(new Error('serviceWorkerTimeout'))
        }, 10000)
        function changed() {
          if (worker.state === 'activated') {
            clearTimeout(timer)
            worker.removeEventListener('statechange', changed)
            resolve(registration)
          } else if (worker.state === 'redundant') {
            clearTimeout(timer)
            worker.removeEventListener('statechange', changed)
            reject(new Error('serviceWorkerUpdateFailed'))
          }
        }
        worker.addEventListener('statechange', changed)
        changed()
      })
    })
  }

  function registerSw(pair) {
    if (!('serviceWorker' in navigator)) return Promise.reject(new Error('serviceWorkerUnsupported'))
    return navigator.serviceWorker.register('${base}/sw.js', { scope: '/', updateViaCache: 'none' })
      .then(activateLatestWorker)
      .then(function () { return navigator.serviceWorker.ready })
      .then(function (registration) { return persistPair(registration, pair) })
      .then(waitForControl)
  }
  function confirmPairSw() {
    return navigator.serviceWorker.ready.then(function (registration) {
      return new Promise(function (resolve, reject) {
        var channel = new MessageChannel()
        var timer = setTimeout(function () { reject(new Error('serviceWorkerTimeout')) }, 10000)
        channel.port1.onmessage = function () { clearTimeout(timer); resolve() }
        channel.port1.onmessageerror = function () { clearTimeout(timer); reject(new Error('serviceWorkerTimeout')) }
        registration.active.postMessage({ type: 'pair-confirmed' }, [channel.port2])
      })
    })
  }
  function navigateToHarness() {
    var navigate = function () {
      history.replaceState(null, '', '${base}/')
      location.assign('${base}/')
    }
    if (document.readyState === 'loading') {
      // 先提交 landing 的 DOM 生命周期，再在下一帧切换 Harness，避免两次顶层 navigation 相互取消。
      document.addEventListener('DOMContentLoaded', function () { requestAnimationFrame(navigate) }, { once: true })
    } else navigate()
  }

  // 登录成功后注册原生推送 token；无壳/无 provider 时如实跳过（前台 WS 通知兜底）。
  function registerPush() {
    if (!window.dshNative) return Promise.resolve()
    return window.dshNative.request('push.register').then(function (registration) {
      return api('/api/push/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ platform: registration.platform, token: registration.token }) })
    }).catch(function (error) {
      console.info('[dsh-mobile-bridge] push registration skipped', error)
    })
  }

  function completePairLogin(pair) {
    $('x').textContent = tr('connecting')
    if (!pair.b && pair.c) pair.b = pair.c
    localStorage.setItem('dshmb-pair', JSON.stringify(pair))
    // 先确认 Service Worker 已持久化密钥并接管页面，再消费一次性票据。
    return registerSw(pair)
      .then(function () {
        return api('/api/login/bridge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: pair.b || pair.c }) })
      })
      .then(function (result) {
        if (result && result.challenge === 'email') {
          var mailCode = prompt(tr('ownerCode'))
          if (mailCode === null) throw new Error('cancelled')
          return api('/api/login/bridge/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: pair.b || pair.c, emailCode: mailCode }) })
        }
        return result
      })
      .then(registerPush)
      .then(confirmPairSw)
      .then(navigateToHarness)
  }

  var scannerInstance = null
  var scannerSession = 0
  var scannerStream = null
  var scannerDecodeFrame = 0
  var scannerDecodeUsesVideoCallback = false
  var scannerDecodeBusy = false
  var scannerDecodeFailed = false
  var scannerLastDecodeAt = 0
  var scannerDecodeCanvas = document.createElement('canvas')
  var scannerScriptPromises = {}
  var scannerWasmOverrides = { locateFile: function () { return '${base}/bridge/zxing-reader.wasm' } }
  var scannerResultTimer = 0
  var scannerDiagnosticSocket = null
  var scannerDiagnosticTimer = 0
  var scannerAdjustmentTimer = 0
  var scannerAnalysisCanvas = document.createElement('canvas')
  var scannerAdjustmentIndex = 0
  var scannerAttempts = 0
  var scannerOpenedAt = 0
  var scannerLastError = ''

  function reportScanner(event, detail) {
    if (!scannerDiagnosticSocket || scannerDiagnosticSocket.readyState !== WebSocket.OPEN) return
    scannerDiagnosticSocket.send(JSON.stringify(Object.assign({ event: event }, detail || {})))
  }

  function scannerTrackSettings() {
    var stream = $('scannerVideo').srcObject
    var track = stream && stream.getVideoTracks()[0]
    return track && typeof track.getSettings === 'function' ? track.getSettings() : {}
  }

  function loadScannerScript(source, globalName) {
    if (window[globalName]) return Promise.resolve(window[globalName])
    if (scannerScriptPromises[source]) return scannerScriptPromises[source]
    scannerScriptPromises[source] = new Promise(function (resolve, reject) {
      var script = document.createElement('script')
      script.src = source
      script.onload = function () { resolve(window[globalName]) }
      script.onerror = function () { reject(new Error('Failed to load scanner resource: ' + source)) }
      document.head.appendChild(script)
    })
    return scannerScriptPromises[source]
  }

  function supportsNativeQrDetector() {
    if (typeof window.BarcodeDetector !== 'function' || typeof window.BarcodeDetector.getSupportedFormats !== 'function') return Promise.resolve(false)
    return window.BarcodeDetector.getSupportedFormats()
      .then(function (formats) { return formats.includes('qr_code') })
      .catch(function (error) {
        console.info('[dsh-mobile-bridge] native BarcodeDetector capability check failed', error)
        reportScanner('error', { state: 'barcode-detector', name: error.name, message: error.message, stack: error.stack })
        return false
      })
  }

  // 诊断通道只发送 camera/decoder 结构化状态，不发送相机画面、cookie 或配对文本。
  function startScannerDiagnostics() {
    scannerAttempts = 0
    scannerLastError = ''
    scannerOpenedAt = Date.now()
    scannerDiagnosticSocket = new WebSocket(location.origin.replace(/^http/, 'ws') + '${base}/ws/scanner')
    scannerDiagnosticSocket.onopen = function () {
      reportScanner('open', { state: 'capability-pending' })
    }
    scannerDiagnosticSocket.onerror = function () {
      console.error('[dsh-mobile-bridge] scanner diagnostics socket failed', new Error('Scanner diagnostics WebSocket failed'))
    }
    scannerDiagnosticTimer = setInterval(function () {
      var settings = scannerTrackSettings()
      reportScanner('scan', {
        attempts: scannerAttempts,
        elapsedMs: Date.now() - scannerOpenedAt,
        width: settings.width,
        height: settings.height,
        frameRate: settings.frameRate,
        facingMode: settings.facingMode,
        focusMode: settings.focusMode,
        exposureMode: settings.exposureMode,
        zoom: settings.zoom,
        focusDistance: settings.focusDistance,
        exposureCompensation: settings.exposureCompensation,
        message: scannerLastError
      })
    }, 2000)
  }

  function stopScannerDiagnostics(reason) {
    clearInterval(scannerDiagnosticTimer)
    scannerDiagnosticTimer = 0
    reportScanner('close', { state: reason, attempts: scannerAttempts, elapsedMs: Date.now() - scannerOpenedAt })
    if (scannerDiagnosticSocket) scannerDiagnosticSocket.close(1000, 'scanner closed')
    scannerDiagnosticSocket = null
  }

  // 相机轨道只属于取景页；关闭、识别成功和页面离开都会销毁 scanner 并释放设备。
  function stopScanner(reason) {
    scannerSession += 1
    clearTimeout(scannerResultTimer)
    scannerResultTimer = 0
    clearTimeout(scannerAdjustmentTimer)
    scannerAdjustmentTimer = 0
    stopScannerDiagnostics(reason || 'closed')
    var video = $('scannerVideo')
    if (scannerDecodeFrame) {
      if (scannerDecodeUsesVideoCallback) video.cancelVideoFrameCallback(scannerDecodeFrame)
      else cancelAnimationFrame(scannerDecodeFrame)
    }
    scannerDecodeFrame = 0
    scannerDecodeBusy = false
    scannerDecodeFailed = false
    var activeStream = video.srcObject
    if (activeStream) activeStream.getTracks().forEach(function (track) { track.stop() })
    if (scannerInstance) scannerInstance.destroy()
    scannerInstance = null
    if (scannerStream) scannerStream.getTracks().forEach(function (track) { track.stop() })
    scannerStream = null
    video.srcObject = null
    var frame = $('scannerFrame')
    frame.className = 'scannerFrame'
    frame.removeAttribute('style')
    $('wasmOutlinePolygon').removeAttribute('points')
    $('scanner').hidden = true
    document.body.classList.remove('scannerOpen')
  }

  function setScannerStatus(key, error) {
    $('scannerStatus').textContent = tr(key)
    $('scannerStatus').classList.toggle('error', error)
  }

  function scannerRangeValue(range, ratio) {
    var step = typeof range.step === 'number' && range.step > 0 ? range.step : 0.1
    var raw = range.min + (range.max - range.min) * ratio
    return Math.min(range.max, Math.max(range.min, Math.round((raw - range.min) / step) * step + range.min))
  }

  function scannerSharpness() {
    var video = $('scannerVideo')
    var region = scannerRegion(video)
    var size = 192
    scannerAnalysisCanvas.width = size
    scannerAnalysisCanvas.height = size
    var context = scannerAnalysisCanvas.getContext('2d')
    context.drawImage(video, region.x, region.y, region.width, region.height, 0, 0, size, size)
    var pixels = context.getImageData(0, 0, size, size).data
    var edge = 0
    var clipped = 0
    var samples = 0
    for (var y = 1; y < size; y += 1) {
      for (var x = 1; x < size; x += 1) {
        var offset = (y * size + x) * 4
        var left = offset - 4
        var up = offset - size * 4
        var value = (pixels[offset] + pixels[offset + 1] * 2 + pixels[offset + 2]) / 4
        var leftValue = (pixels[left] + pixels[left + 1] * 2 + pixels[left + 2]) / 4
        var upValue = (pixels[up] + pixels[up + 1] * 2 + pixels[up + 2]) / 4
        edge += Math.abs(value - leftValue) + Math.abs(value - upValue)
        if (value > 248) clipped += 1
        samples += 1
      }
    }
    return Math.max(0, edge / (samples * 2) - clipped / samples * 80)
  }

  // 对设备真实支持的焦距各评估一次ROI清晰度，随后锁定最高分，不再无限往返调焦。
  function startScannerAdjustments(track, capabilities) {
    clearTimeout(scannerAdjustmentTimer)
    scannerAdjustmentIndex = 0
    var plans = []
    var focusModes = Array.isArray(capabilities.focusMode) ? capabilities.focusMode : []
    var zoomRange = capabilities.zoom
    var exposureRange = capabilities.exposureCompensation
    var basePlan = {}
    if (zoomRange && typeof zoomRange.min === 'number' && typeof zoomRange.max === 'number' && zoomRange.max > zoomRange.min) {
      var limitedZoom = { min: zoomRange.min, max: Math.min(zoomRange.max, Math.max(zoomRange.min, 1.5)), step: zoomRange.step }
      basePlan.zoom = scannerRangeValue(limitedZoom, 0.5)
    }
    if (exposureRange && typeof exposureRange.min === 'number' && typeof exposureRange.max === 'number' && exposureRange.min < 0) {
      var negativeExposure = { min: exposureRange.min, max: Math.min(0, exposureRange.max), step: exposureRange.step }
      basePlan.exposureCompensation = scannerRangeValue(negativeExposure, 0.45)
    }
    var focusRange = capabilities.focusDistance
    if (focusModes.includes('manual') && focusRange && typeof focusRange.min === 'number' && typeof focusRange.max === 'number' && focusRange.max > focusRange.min) {
      ;[0, 0.34, 0.67, 1].forEach(function (ratio) {
        plans.push(Object.assign({}, basePlan, { focusMode: 'manual', focusDistance: scannerRangeValue(focusRange, ratio) }))
      })
    }
    reportScanner('controls', {
      state: plans.length ? 'adjustment-ready' : 'adjustment-unavailable',
      zoomMin: zoomRange && zoomRange.min,
      zoomMax: zoomRange && zoomRange.max,
      focusMin: focusRange && focusRange.min,
      focusMax: focusRange && focusRange.max,
      exposureMin: exposureRange && exposureRange.min,
      exposureMax: exposureRange && exposureRange.max
    })
    if (plans.length === 0) return
    var best = null
    var evaluateNext = function () {
      if (!scannerInstance || scannerResultTimer) return
      if (scannerAdjustmentIndex >= plans.length) {
        if (!best) {
          reportScanner('controls', { state: 'adjustment-failed' })
          return
        }
        track.applyConstraints({ advanced: [best.plan] })
          .then(function () {
            if (!scannerInstance || scannerResultTimer) return
            var settings = scannerTrackSettings()
            setScannerStatus('cameraLocked', false)
            reportScanner('adjustment', { state: 'locked', sharpness: best.score, zoom: settings.zoom, focusDistance: settings.focusDistance, focusMode: settings.focusMode, exposureCompensation: settings.exposureCompensation })
          })
          .catch(function (error) {
            console.info('[dsh-mobile-bridge] camera focus lock failed', error)
            reportScanner('error', { state: 'focus-lock', name: error.name, message: error.message, stack: error.stack })
          })
        return
      }
      var plan = plans[scannerAdjustmentIndex]
      scannerAdjustmentIndex += 1
      track.applyConstraints({ advanced: [plan] })
        .then(function () {
          if (!scannerInstance || scannerResultTimer) return
          scannerAdjustmentTimer = setTimeout(function () {
            if (!scannerInstance || scannerResultTimer) return
            var settings = scannerTrackSettings()
            var score = Math.round(scannerSharpness() * 100) / 100
            if (!best || score > best.score) best = { plan: plan, score: score }
            var label = tr('cameraAdjusting')
            if (typeof settings.zoom === 'number') label += ' · ' + settings.zoom.toFixed(1) + '×'
            $('scannerStatus').textContent = label
            $('scannerStatus').classList.remove('error')
            reportScanner('adjustment', { state: 'sample', sharpness: score, zoom: settings.zoom, focusDistance: settings.focusDistance, focusMode: settings.focusMode, exposureCompensation: settings.exposureCompensation })
            evaluateNext()
          }, 1000)
        })
        .catch(function (error) {
          console.info('[dsh-mobile-bridge] automatic camera adjustment failed', error)
          reportScanner('error', { state: 'adjustment', name: error.name, message: error.message, stack: error.stack })
          evaluateNext()
        })
    }
    scannerAdjustmentTimer = setTimeout(evaluateNext, 1600)
  }

  // 浏览器能力是相机控制的事实源；先请求高分辨率和曝光，再启动一次性焦点评估。
  function configureScannerTrack() {
    var stream = $('scannerVideo').srcObject
    var track = stream && stream.getVideoTracks()[0]
    if (!track || typeof track.getCapabilities !== 'function' || typeof track.applyConstraints !== 'function') {
      reportScanner('controls', { state: 'capabilities-unavailable' })
      return Promise.resolve(false)
    }
    var capabilities = track.getCapabilities()
    var advanced = {}
    if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes('continuous')) advanced.focusMode = 'continuous'
    if (Array.isArray(capabilities.exposureMode) && capabilities.exposureMode.includes('continuous')) advanced.exposureMode = 'continuous'
    if (capabilities.pointsOfInterest) advanced.pointsOfInterest = [{ x: 0.5, y: 0.5 }]
    var exposureRange = capabilities.exposureCompensation
    if (exposureRange && typeof exposureRange.min === 'number' && typeof exposureRange.max === 'number' && exposureRange.min < 0) {
      var negativeExposure = { min: exposureRange.min, max: Math.min(0, exposureRange.max), step: exposureRange.step }
      advanced.exposureCompensation = scannerRangeValue(negativeExposure, 0.45)
    }
    var zoomRange = capabilities.zoom
    if (zoomRange && typeof zoomRange.min === 'number' && typeof zoomRange.max === 'number' && zoomRange.max > zoomRange.min) {
      var limitedZoom = { min: zoomRange.min, max: Math.min(zoomRange.max, Math.max(zoomRange.min, 1.5)), step: zoomRange.step }
      advanced.zoom = scannerRangeValue(limitedZoom, 0.5)
    }
    return (Object.keys(advanced).length === 0 ? Promise.resolve() : track.applyConstraints({ advanced: [advanced] }))
      .catch(function (error) {
        console.info('[dsh-mobile-bridge] initial camera controls unavailable', error)
        reportScanner('error', { state: 'controls', name: error.name, message: error.message, stack: error.stack })
      })
      .then(function () {
        var settings = scannerTrackSettings()
        reportScanner('controls', { state: 'initial-applied', focusMode: settings.focusMode, exposureMode: settings.exposureMode, zoom: settings.zoom, focusDistance: settings.focusDistance, exposureCompensation: settings.exposureCompensation })
        startScannerAdjustments(track, capabilities)
        return settings.focusMode === 'continuous'
      })
  }

  function relayHostname(hostname) {
    return hostname.startsWith('www.') ? hostname.slice(4) : hostname
  }

  // 摄像头二维码是外部输入；只允许当前 relay 的 www/apex 别名、精确配对路径和 hash。
  function parseScannedPair(value) {
    var target = new URL(value)
    var sameRelay = target.protocol === location.protocol && target.port === location.port && relayHostname(target.hostname) === relayHostname(location.hostname)
    if (!sameRelay || target.pathname !== '${base}/bridge/' || !target.hash) throw new Error('invalidPairQr')
    return target
  }

  function acceptScannedPair(target) {
    stopScanner('accepted')
    location.assign(target.href)
  }

  function onScannerResult(result) {
    if (scannerResultTimer) return
    reportScanner('decoded', { corners: result.cornerPoints.length })
    try {
      var target = parseScannedPair(result.data)
      clearTimeout(scannerAdjustmentTimer)
      scannerAdjustmentTimer = 0
      $('scannerFrame').classList.remove('invalid')
      setScannerStatus('qrDetected', false)
      reportScanner('accepted', { valid: true, corners: result.cornerPoints.length })
      scannerResultTimer = setTimeout(function () {
        scannerResultTimer = 0
        acceptScannedPair(target)
      }, 320)
    } catch (error) {
      console.info('[dsh-mobile-bridge] camera QR rejected', error)
      $('scannerFrame').classList.add('invalid')
      setScannerStatus('invalidPairQr', true)
      reportScanner('rejected', { valid: false, corners: result.cornerPoints.length, name: error.name, message: error.message, stack: error.stack })
    }
  }

  function scannerRegion(video) {
    var size = Math.round(Math.min(video.videoWidth, video.videoHeight) * 2 / 3)
    var outputSize = Math.min(size, 800)
    return {
      x: Math.round((video.videoWidth - size) / 2),
      y: Math.round((video.videoHeight - size) / 2),
      width: size,
      height: size,
      downScaledWidth: outputSize,
      downScaledHeight: outputSize
    }
  }

  function finishScannerStart(session, profile) {
    return configureScannerTrack().then(function (continuousFocus) {
      if (session !== scannerSession) return false
      var settings = scannerTrackSettings()
      setScannerStatus(continuousFocus ? 'cameraFocused' : 'cameraReady', false)
      reportScanner('camera', {
        state: 'ready',
        name: profile,
        width: settings.width,
        height: settings.height,
        frameRate: settings.frameRate,
        facingMode: settings.facingMode,
        focusMode: settings.focusMode,
        exposureMode: settings.exposureMode,
        zoom: settings.zoom,
        focusDistance: settings.focusDistance,
        exposureCompensation: settings.exposureCompensation
      })
      return true
    })
  }

  function startNativeScanner(session, QrScanner) {
    if (session !== scannerSession) return Promise.resolve()
    $('scannerFrame').classList.remove('manual')
    scannerInstance = new QrScanner($('scannerVideo'), function (result) {
      scannerAttempts += 1
      onScannerResult(result)
    }, {
      onDecodeError: function (error) {
        scannerAttempts += 1
        scannerLastError = error && error.message ? error.message : String(error)
      },
      preferredCamera: 'environment',
      maxScansPerSecond: 12,
      calculateScanRegion: scannerRegion,
      highlightScanRegion: true,
      highlightCodeOutline: true,
      overlay: $('scannerFrame'),
      returnDetailedScanResult: true
    })
    reportScanner('library', { state: 'ready', name: 'native-barcode-detector' })
    return scannerInstance.start().then(function () { return finishScannerStart(session, 'native-barcode-detector') })
  }

  function drawWasmOutline(position, size) {
    var points = [position.topLeft, position.topRight, position.bottomRight, position.bottomLeft]
      .map(function (point) { return point.x.toFixed(1) + ',' + point.y.toFixed(1) })
      .join(' ')
    $('wasmOutline').setAttribute('viewBox', '0 0 ' + size + ' ' + size)
    $('wasmOutlinePolygon').setAttribute('points', points)
  }

  function scheduleWasmScan(session) {
    if (session !== scannerSession || !scannerInstance || scannerDecodeBusy || scannerResultTimer) return
    var video = $('scannerVideo')
    if (typeof video.requestVideoFrameCallback === 'function') {
      scannerDecodeUsesVideoCallback = true
      scannerDecodeFrame = video.requestVideoFrameCallback(function (now) { scanWasmFrame(session, now) })
    } else {
      scannerDecodeUsesVideoCallback = false
      scannerDecodeFrame = requestAnimationFrame(function (now) { scanWasmFrame(session, now) })
    }
  }

  function scanWasmFrame(session, now) {
    scannerDecodeFrame = 0
    if (session !== scannerSession || !scannerInstance) return
    if (now - scannerLastDecodeAt < 140) { scheduleWasmScan(session); return }
    scannerLastDecodeAt = now
    var video = $('scannerVideo')
    var region = scannerRegion(video)
    var outputSize = Math.min(region.width, 720)
    scannerDecodeCanvas.width = outputSize
    scannerDecodeCanvas.height = outputSize
    var context = scannerDecodeCanvas.getContext('2d')
    context.drawImage(video, region.x, region.y, region.width, region.height, 0, 0, outputSize, outputSize)
    var image = context.getImageData(0, 0, outputSize, outputSize)
    scannerDecodeBusy = true
    scannerAttempts += 1
    window.ZXingWASM.readBarcodes(image, {
      formats: ['QRCode'],
      tryHarder: true,
      tryRotate: true,
      tryInvert: true,
      tryDownscale: false,
      tryDenoise: true,
      binarizer: 'LocalAverage',
      maxNumberOfSymbols: 1
    }).then(function (results) {
      if (session !== scannerSession) return
      var result = results.find(function (candidate) { return candidate.isValid })
      if (!result) {
        scannerLastError = 'No QR code found'
        return
      }
      scannerLastError = ''
      drawWasmOutline(result.position, outputSize)
      onScannerResult({
        data: result.text,
        cornerPoints: [result.position.topLeft, result.position.topRight, result.position.bottomRight, result.position.bottomLeft]
      })
    }).catch(function (error) {
      console.error('[dsh-mobile-bridge] ZXing WASM frame decode failed', error)
      if (session !== scannerSession) return
      scannerDecodeFailed = true
      setScannerStatus('cameraUnavailable', true)
      reportScanner('error', { state: 'zxing-decode', name: error.name, message: error.message, stack: error.stack })
    }).then(function () {
      scannerDecodeBusy = false
      if (session === scannerSession && scannerInstance && !scannerDecodeFailed) scheduleWasmScan(session)
    })
  }

  function startWasmScanner(session) {
    if (session !== scannerSession) return Promise.resolve()
    var video = $('scannerVideo')
    var frame = $('scannerFrame')
    frame.classList.add('manual')
    reportScanner('library', { state: 'ready', name: 'zxing-wasm' })
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1440 }, height: { ideal: 1920 } }
    }).then(function (stream) {
      if (session !== scannerSession) {
        stream.getTracks().forEach(function (track) { track.stop() })
        return false
      }
      scannerStream = stream
      scannerInstance = { destroy: function () {} }
      video.srcObject = stream
      return video.play().then(function () { return true })
    }).then(function (started) {
      if (!started || session !== scannerSession) return
      return finishScannerStart(session, 'zxing-wasm').then(function (ready) {
        if (ready) scheduleWasmScan(session)
      })
    })
  }

  function openScanner() {
    var session = scannerSession + 1
    scannerSession = session
    scannerDecodeFailed = false
    scannerLastDecodeAt = 0
    $('scanner').hidden = false
    document.body.classList.add('scannerOpen')
    setScannerStatus('cameraStarting', false)
    startScannerDiagnostics()
    supportsNativeQrDetector().then(function (nativeDetector) {
      if (session !== scannerSession) return
      if (nativeDetector) {
        reportScanner('library', { state: 'loading', name: 'qr-scanner' })
        return loadScannerScript('${base}/bridge/qr-scanner.js', 'QrScanner')
          .then(function (QrScanner) { return startNativeScanner(session, QrScanner) })
      }
      reportScanner('library', { state: 'loading', name: 'zxing-wasm' })
      return loadScannerScript('${base}/bridge/zxing-reader.js', 'ZXingWASM')
        .then(function (ZXingWASM) {
          if (session !== scannerSession) return
          return ZXingWASM.prepareZXingModule({
            overrides: scannerWasmOverrides,
            fireImmediately: true
          })
        })
        .then(function () { return startWasmScanner(session) })
    }).catch(function (error) {
      console.error('[dsh-mobile-bridge] camera start failed', error)
      if (session !== scannerSession) return
      var video = $('scannerVideo')
      var activeStream = video.srcObject
      if (activeStream) activeStream.getTracks().forEach(function (track) { track.stop() })
      if (scannerInstance) scannerInstance.destroy()
      scannerInstance = null
      scannerStream = null
      video.srcObject = null
      setScannerStatus('cameraUnavailable', true)
      reportScanner('error', { state: 'camera-start', name: error.name, message: error.message, stack: error.stack })
    })
  }

  $('openScanner').onclick = openScanner
  $('closeScanner').onclick = function () { stopScanner('closed') }
  window.addEventListener('pagehide', function () { stopScanner('pagehide') })

  var fragment = location.hash.slice(1)
  if (fragment) {
    try {
      var pair = JSON.parse(decodeURIComponent(fragment))
      var proceed = function () {
        $('b').value = pair.b || pair.c
        completePairLogin(pair).catch(function (error) { history.replaceState(null, '', '${base}/bridge/'); showError(error) })
      }
      if (pair.k === undefined) {
        var passphrase = prompt(tr('passphrase'))
        if (passphrase === null) showError(new Error('cancelled'))
        else { pair.k = passphrase; proceed() }
      } else proceed()
    } catch (error) {
      console.error('[dsh-mobile-bridge] QR payload failed', error)
    }
  }

  // 配对码直连：向中继取回用配对码封存的 E2EE 密钥，解密出与二维码相同的 pair 结构。
  $('pairConnect').onclick = function () {
    var button = $('pairConnect')
    var code = String($('pc').value || '').trim().toLowerCase()
    if (!/^[0-9a-f]{6}$/.test(code)) { $('x').textContent = tr('pairCodeInvalid'); return }
    var previousStored = null
    try { previousStored = localStorage.getItem('dshmb-pair') } catch (error) {}
    button.disabled = true
    button.textContent = tr('pairConnecting')
    $('x').textContent = ''
    var written = false
    api('/api/pair/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: code }) })
      .then(function (result) {
        if (!result || typeof result.sealedSecret !== 'string') throw new Error('sealedInvalid')
        return openPairingSecret(code, result.sealedSecret).catch(function () { throw new Error('sealedInvalid') })
      })
      .then(function (payload) {
        if (!payload || typeof payload.s !== 'string' || payload.s === '') throw new Error('sealedInvalid')
        if (typeof payload.exp === 'number' && payload.exp <= Date.now()) throw new Error('expiredPair')
        var next = { u: typeof payload.u === 'string' && payload.u ? payload.u : location.origin + BRIDGE_BASE, c: code, b: code, s: payload.s }
        if (payload.k !== undefined) next.k = String(payload.k)
        ;['oc', 'ocn', 'ocm', 'oct', 'hw', 'hc', 'hj'].forEach(function (key) { if (payload[key] !== undefined) next[key] = payload[key] })
        return next
      })
      .then(function (next) {
        if (next.k !== undefined) return next
        var passphrase = prompt(tr('passphrase'))
        if (passphrase === null) throw new Error('cancelled')
        next.k = passphrase
        return next
      })
      .then(function (next) {
        written = true
        return completePairLogin(next)
      })
      .catch(function (error) {
        if (written) {
          try {
            if (previousStored === null) localStorage.removeItem('dshmb-pair')
            else localStorage.setItem('dshmb-pair', previousStored)
          } catch (ignored) {}
        }
        showError(error)
      })
      .finally(function () { button.disabled = false; button.textContent = tr('pairConnect') })
  }

  var stored = localStorage.getItem('dshmb-pair')
  $('loginForm').hidden = !stored
  if (!fragment && stored) {
    $('x').textContent = tr('connecting')
    api('/api/me')
      .then(function () { return registerSw(JSON.parse(stored)) })
      .then(confirmPairSw)
      .then(navigateToHarness)
      .catch(showError)
  }
  $('s').onclick = function () {
    var button = $('s')
    button.disabled = true
    button.textContent = tr('sending')
    $('x').textContent = ''
    api('/api/email/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: $('e').value }) })
      .then(function () { $('x').textContent = tr('sent') })
      .catch(showError)
      .finally(function () { button.disabled = false; button.textContent = tr('send') })
  }
  $('l').onclick = function () {
    var button = $('l')
    button.disabled = true
    button.textContent = tr('connecting')
    $('x').textContent = ''
    var pair = JSON.parse(localStorage.getItem('dshmb-pair'))
    pair.b = $('b').value
    localStorage.setItem('dshmb-pair', JSON.stringify(pair))
    registerSw(pair)
      .then(function () {
        return api('/api/login/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: $('e').value, code: $('c').value, bridge: pair.b }) })
      })
      .then(registerPush)
      .then(confirmPairSw)
      .then(navigateToHarness)
      .catch(showError)
      .finally(function () { button.disabled = false; button.textContent = tr('connect') })
  }
})()
`
}

/** Default root-deployment client bootstrap source. */
export const CLIENT_SOURCE = clientSource('')
