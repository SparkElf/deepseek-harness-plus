/**
 * Multi-user bridge server: phones and desktops authenticate with email
 * verification codes or WeChat and bind to a pairing code. The server is a
 * BLIND payload forwarder: the server parses only outer device route ids;
 * encrypted `blob` payloads stay opaque between the phone Service Worker and
 * desktop plugin.
 * Bridges dial OUT from the local network, so no inbound port is needed.
 * The push extension reads the outer closed `{kind}` hint to trigger a native
 * delivery, then strips it before forwarding; the hint never carries session
 * content and the blob stays opaque.
 * @module @sparkelf/dsh-mobile-bridge-server/server
 */

import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { WebSocket, WebSocketServer, type RawData } from 'ws'
import { PUSH_REGISTER_PATH, omitPushHint, parsePushRegistration, readPushHint } from '@sparkelf/dsh-mobile-shell-contract'
import type { PushDeliveryProvider, PushEventKind, PushPlatform } from '@sparkelf/dsh-mobile-shell-contract'
import { swSource, clientSource, SOCKET_CLIENT_SOURCE, shellGuardSource, pwaManifest, PWA_INSTALL_SOURCE, BRIDGE_SCRIPT_VERSION } from './phone.ts'
import { UserStore, type DeviceRecord } from './store.ts'
import type { WechatConfig } from './wechat.ts'
import { generateScheme } from './wechat-scheme.ts'

/** Verifies one external login payload and returns the stable identity. */
export type ExternalAuthVerifier = (payload: Record<string, unknown>) => Promise<string>

/** Sends one verification code email; injected so tests never touch SMTP. */
export type CodeMailer = (email: string, code: string) => Promise<void>

/**
 * Normalize the relay path prefix from `MOBILE_BRIDGE_BASE_PATH`.
 * Empty or '/' means the relay stays at the origin root; a prefix such as
 * 'YJZS_TEST' or '/YJZS_TEST/' becomes '/YJZS_TEST' (leading slash, no trailing slash).
 * @param raw - Configured prefix value, or undefined.
 * @returns The normalized base path, or '' for the root deployment.
 */
export function normalizeBasePath(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim()
  if (trimmed === '' || trimmed === '/') return ''
  const path = (trimmed.startsWith('/') ? trimmed : '/' + trimmed).replace(/\/+$/u, '')
  if (path === '') return ''
  if (!/^(?:\/[A-Za-z0-9._~-]+)+$/u.test(path) || path.split('/').some(segment => segment === '.' || segment === '..')) {
    throw new Error('MOBILE_BRIDGE_BASE_PATH must be a plain path prefix such as /YJZS_TEST')
  }
  return path
}

/** Options for the bridge server. */
export interface BridgeServerOptions {
  /** Enabled external login providers (e.g. wechat) with their verifiers. */
  externalAuth?: Record<string, ExternalAuthVerifier>
  /** Delivers email verification codes; required for email login. */
  mailer?: CodeMailer
  /** WeChat credentials enabling URL Scheme generation for mini-program QRs. */
  wechatScheme?: WechatConfig
  /** Enabled native push senders keyed by platform; a device on an absent platform stays undelivered. */
  pushProviders?: Partial<Record<PushPlatform, PushDeliveryProvider>>
  /** Directory holding latest.json and versioned APK files served under /bridge/app/; absent routes 404. */
  appDir?: string
  /** URL path prefix under which every relay route is served (e.g. '/YJZS_TEST'); empty means the origin root. */
  basePath?: string
}

const COOKIE = 'mbs'
const require = createRequire(import.meta.url)
const QR_SCANNER_SOURCE = readFileSync(require.resolve('qr-scanner'), 'utf8')
const QR_SCANNER_WORKER_SOURCE = readFileSync(require.resolve('qr-scanner/qr-scanner-worker.min.js'), 'utf8')
const ZXING_READER_ENTRY = require.resolve('zxing-wasm/reader')
const ZXING_READER_SOURCE = readFileSync(resolve(dirname(ZXING_READER_ENTRY), '../../iife/reader/index.js'), 'utf8')
const ZXING_READER_WASM = readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm'))
const WANXIANG_LOGO = readFileSync(new URL('./wanxiang-logo.svg', import.meta.url), 'utf8')
const WANXIANG_LOGO_DATA_URL = 'data:image/svg+xml;base64,' + Buffer.from(WANXIANG_LOGO).toString('base64')

/**
 * Build the phone landing page for one relay base path prefix.
 * @param base - Normalized relay base path prefix ('' for root).
 * @returns The landing page HTML.
 */
function landingHtml(base: string): string {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="dark light"><title>万相 Harness Mobile</title><link rel="icon" type="image/svg+xml" href="${WANXIANG_LOGO_DATA_URL}">
<style>
:root{color-scheme:dark;--page:#090d13;--field:#151b25;--field-focus:#1b2330;--label:#f4f7fb;--muted:#aeb8c8;--placeholder:#768296;--primary:#4d6bfe;--primary-hover:#5a76ff;--secondary:#222a37;--secondary-hover:#2a3443;--danger:#ff7b84;--grid:rgb(105 132 255/.12)}
:root[data-theme=light]{color-scheme:light;--page:#f6f8fc;--field:#e9edf5;--field-focus:#e2e8f3;--label:#182033;--muted:#5c687b;--placeholder:#7d8899;--primary:#405de6;--primary-hover:#3452dc;--secondary:#e1e7f1;--secondary-hover:#d8e0ed;--danger:#d93d54;--grid:rgb(77 107 254/.045)}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%;background:var(--page)}
body{min-height:100dvh;margin:0;padding:max(32px,env(safe-area-inset-top)) 16px max(28px,env(safe-area-inset-bottom));background:var(--page);color:var(--label);font:14px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
body::before{position:fixed;inset:0;content:"";pointer-events:none;background-image:linear-gradient(var(--grid) 1px,transparent 1px),linear-gradient(90deg,var(--grid) 1px,transparent 1px);background-size:32px 32px}
main{position:relative;width:min(100%,390px);margin:clamp(12px,5vh,48px) auto 0;padding:0 8px}
.brand{display:flex;align-items:center;gap:10px}
.brand img{display:block;width:40px;height:40px;flex:none;border-radius:10px}
.brandName{font-size:18px;line-height:1;font-weight:700;letter-spacing:.04em}
.product{margin-left:auto;color:var(--muted);font-size:11px;font-weight:700;text-transform:uppercase}
.preferences{display:flex;justify-content:flex-end;gap:8px;margin-top:22px}
.segmented{display:flex;padding:3px;border-radius:8px;background:var(--field)}
.preferences button{width:auto;height:30px;padding:0 10px;border-radius:6px;background:transparent;color:var(--muted);font-size:12px;font-weight:650}
.preferences button:hover{background:var(--field-focus)}
.preferences button[aria-pressed=true]{background:var(--primary);color:white}
.intro{margin:30px 0 28px}
h1{margin:0;font-size:22px;line-height:1.35;font-weight:650}
.scanFirst{display:grid;gap:14px;margin:0;color:var(--muted);font-size:13px}
.scanFirst p{margin:0}
.scanButton{max-width:220px}
.scanner{position:fixed;inset:0;z-index:20;display:grid;grid-template-rows:auto minmax(0,1fr) auto;background:#05070b;color:#f4f7fb;padding:max(12px,env(safe-area-inset-top)) 0 max(16px,env(safe-area-inset-bottom))}
.scannerHeader{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:0 16px 12px}
.scannerHeader h2{margin:0;font-size:18px;line-height:40px}
.scannerClose{width:40px;height:40px;padding:0;border-radius:50%;background:rgb(255 255 255/.1);font-size:26px;font-weight:400;line-height:40px}
.scannerClose:hover{background:rgb(255 255 255/.16)}
.scannerStage{position:relative;min-height:0;overflow:hidden;background:#000}
.scanner video{display:block;width:100%;height:100%;object-fit:cover}
.scannerFrame{border:2px solid #6f89ff;border-radius:8px;box-shadow:0 0 0 200vmax rgb(0 0 0/.34)}
.scannerFrame.manual{position:absolute;top:50%;left:50%;width:min(67vw,320px);aspect-ratio:1;transform:translate(-50%,-50%)}
.wasmOutline{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.wasmOutline polygon{fill:rgb(69 196 129/.16);stroke:#45c481;stroke-width:4;vector-effect:non-scaling-stroke}
.scannerFrame.invalid .wasmOutline polygon{fill:rgb(255 104 120/.14);stroke:#ff6878}
.scannerFrame .code-outline-highlight{fill:rgb(69 196 129/.16)!important;stroke:#45c481!important;stroke-width:4!important;stroke-dasharray:none!important}
.scannerFrame.invalid .code-outline-highlight{fill:rgb(255 104 120/.14)!important;stroke:#ff6878!important}
.scannerStatus{min-height:48px;margin:0;padding:14px 20px 0;color:#c6cedb;text-align:center}
.scannerStatus.error{color:#ff9aa2}
body.scannerOpen{overflow:hidden}
[hidden]{display:none!important}
#loginForm{padding-bottom:12px}
.field{display:grid;gap:7px}
.field+.field,.codeRow+.field{margin-top:16px}
label{color:var(--muted);font-size:12px;font-weight:600}
input,button{width:100%;min-width:0;height:46px;border:0;border-radius:8px;font:inherit}
input{padding:0 13px;outline:none;background:var(--field);color:var(--label);font-size:16px}
input::placeholder{color:var(--placeholder)}
input:focus{background:var(--field-focus);box-shadow:inset 0 -2px 0 var(--primary)}
#b{text-transform:uppercase;font-variant-numeric:tabular-nums}
.codeRow{display:grid;grid-template-columns:minmax(0,1fr) 92px;align-items:end;gap:8px;margin-top:16px}
button{background:var(--primary);color:white;font-weight:650;cursor:pointer;transition:background-color .16s ease,transform .08s ease}
button:hover{background:var(--primary-hover)}
button:active{transform:translateY(1px)}
button.ghost{background:var(--secondary);color:var(--label)}
button.ghost:hover{background:var(--secondary-hover)}
button:disabled{opacity:.6;cursor:wait}
#l{margin-top:22px}
p.err{min-height:20px;margin:12px 0 0;color:var(--danger);font-size:13px;line-height:20px}
select{width:100%;min-width:0;height:46px;border:0;border-radius:8px;font:inherit;padding:0 13px;outline:none;background:var(--field);color:var(--label);font-size:15px}select:focus{background:var(--field-focus);box-shadow:inset 0 -2px 0 var(--primary)}.service{display:grid;gap:8px;margin-top:18px}.serviceHint{margin:0;color:var(--muted);font-size:12px;line-height:18px;word-break:break-all}.serviceCustom{display:grid;gap:8px}.pairOptions{display:grid;gap:12px;margin-top:26px}.pairCodeRow{display:grid;grid-template-columns:minmax(0,1fr) 118px;align-items:end;gap:8px}.pairDivider{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:12px}.pairDivider::before,.pairDivider::after{content:"";height:1px;flex:1;background:var(--secondary)}.hint{margin:0;color:var(--muted);font-size:12px;line-height:18px}@media(max-width:340px){main{padding:0 2px}.preferences{justify-content:flex-start}.preferences button{padding:0 8px}.codeRow{grid-template-columns:minmax(0,1fr) 82px}.pairCodeRow{grid-template-columns:minmax(0,1fr) 102px}}
@media(prefers-reduced-motion:reduce){button{transition:none}}
</style></head><body>
<main aria-labelledby="title"><header class="brand"><img src="${WANXIANG_LOGO_DATA_URL}" alt="万相"><span class="brandName">万相</span><span class="product">Harness Mobile</span></header><nav class="preferences" aria-label="显示偏好"><div class="segmented"><button id="langZh" type="button" aria-pressed="true">中文</button><button id="langEn" type="button" aria-pressed="false">EN</button></div><div class="segmented"><button id="themeLight" type="button" aria-pressed="false" data-i18n="light">浅色</button><button id="themeDark" type="button" aria-pressed="true" data-i18n="dark">深色</button></div></nav><div class="intro"><h1 id="title" data-i18n="title">移动连接</h1></div><section class="service" id="serviceSection" aria-labelledby="serviceLabel"><label id="serviceLabel" for="serviceSelect" data-i18n="service">桥接服务</label><select id="serviceSelect" autocomplete="off"><option value="default" data-i18n="serviceDefault">tokensfree（https://www.tokensfree.eu.cc）</option><option value="custom" data-i18n="serviceCustom">自定义服务…</option></select><p class="serviceHint" id="serviceHint"></p><div class="serviceCustom" id="customService" hidden><input id="serviceUrl" type="url" inputmode="url" autocomplete="url" placeholder="https://example.com" data-i18n-placeholder="serviceUrlPlaceholder"><button id="serviceSwitch" class="ghost" type="button" data-i18n="serviceSwitch">使用此服务</button></div><p class="err" id="serviceError" role="alert"></p></section><section class="pairOptions" id="pairOptions" aria-labelledby="pairOptionsTitle"><section class="scanFirst" id="scanFirst"><p data-i18n="scanFirst">请扫描桌面端二维码</p><button id="openScanner" class="scanButton" type="button" data-i18n="openScanner">打开相机扫码</button></section><div class="pairDivider" data-i18n="orPairCode">或输入配对码</div><div class="pairCodeRow"><div class="field"><label for="pc" data-i18n="pairingCode">配对码</label><input id="pc" autocomplete="off" autocapitalize="characters" maxlength="6" placeholder="6 位配对码" data-i18n-placeholder="pairingCodePlaceholder"></div><button id="pairConnect" type="button" data-i18n="pairConnect">用配对码连接</button></div><p class="hint" data-i18n="pairCodeHint">输入桌面端显示的 6 位配对码即可配对，无需扫码。</p></section><section id="loginForm" hidden><div class="field"><label for="e" data-i18n="email">邮箱</label><input id="e" type="email" inputmode="email" autocomplete="email" placeholder="name@example.com" data-i18n-placeholder="emailPlaceholder"></div><div class="codeRow"><div class="field"><label for="c" data-i18n="code">验证码</label><input id="c" inputmode="numeric" autocomplete="one-time-code" placeholder="6 位验证码" data-i18n-placeholder="codePlaceholder"></div><button id="s" class="ghost" type="button" data-i18n="send">发送</button></div><div class="field"><label for="b" data-i18n="pairingCode">配对码</label><input id="b" autocomplete="off" placeholder="6 位字符" data-i18n-placeholder="pairingPlaceholder"></div><button id="l" type="button" data-i18n="connect">登录并连接</button></section><p class="err" id="x" role="alert"></p></main><section id="scanner" class="scanner" role="dialog" aria-modal="true" aria-labelledby="scannerTitle" hidden><header class="scannerHeader"><h2 id="scannerTitle" data-i18n="scannerTitle">扫描配对二维码</h2><button id="closeScanner" class="scannerClose" type="button" aria-label="关闭相机" data-i18n-aria-label="closeScanner">×</button></header><div class="scannerStage"><video id="scannerVideo" autoplay muted playsinline></video><div id="scannerFrame" class="scannerFrame" aria-hidden="true"><svg id="wasmOutline" class="wasmOutline" aria-hidden="true"><polygon id="wasmOutlinePolygon"></polygon></svg></div></div><p id="scannerStatus" class="scannerStatus" role="status" data-i18n="cameraStarting">正在打开相机</p></section>
<script src="${base}/bridge/shell-guard.js?v=${BRIDGE_SCRIPT_VERSION}"></script><script src="${base}/bridge/client.js?v=${BRIDGE_SCRIPT_VERSION}"></script></body></html>`
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

/**
 * Validate one file name requested under /bridge/app/. Only latest.json and
 * *.apk rooted directly in the app directory are addressable.
 * @param pathname - Request path starting with /bridge/app/.
 * @returns The decoded file name, or null when the request is not a safe app file.
 */
function appFileName(pathname: string): string | null {
  const raw = pathname.slice('/bridge/app/'.length)
  if (raw === '') return null
  let decoded: string
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    return null
  }
  if (decoded !== 'latest.json' && !decoded.endsWith('.apk')) return null
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(decoded) || decoded.includes('..')) return null
  return decoded
}

/**
 * Serve latest.json or one versioned APK from the app directory.
 * @param req - Incoming request; only GET/HEAD are accepted.
 * @param res - Response receiving JSON or the APK stream.
 * @param pathname - Request pathname under /bridge/app/.
 * @param appDir - Configured app directory, or undefined when updates are not configured.
 */
async function serveAppFile(req: IncomingMessage, res: ServerResponse, pathname: string, appDir: string | undefined): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'content-type': 'application/json', allow: 'GET, HEAD' })
    res.end(JSON.stringify({ error: 'method not allowed' }))
    return
  }
  const name = appFileName(pathname)
  if (name === null || appDir === undefined) {
    json(res, 404, { error: 'not found' })
    return
  }
  const root = resolve(appDir)
  const file = resolve(root, name)
  if (dirname(file) !== root) {
    json(res, 404, { error: 'not found' })
    return
  }
  let info: Awaited<ReturnType<typeof stat>>
  try {
    info = await stat(file)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      json(res, 404, { error: 'not found' })
      return
    }
    throw error
  }
  if (!info.isFile()) {
    json(res, 404, { error: 'not found' })
    return
  }
  const isJson = name === 'latest.json'
  res.writeHead(200, {
    'content-type': isJson ? 'application/json; charset=utf-8' : 'application/vnd.android.package-archive',
    'content-length': String(info.size),
    'cache-control': isJson ? 'no-store' : 'public, max-age=86400',
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  await new Promise<void>(resolveDone => {
    const stream = createReadStream(file)
    stream.on('error', () => {
      res.destroy()
      resolveDone()
    })
    stream.on('end', resolveDone)
    res.on('close', resolveDone)
    stream.pipe(res)
  })
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

function sameToken(expected: string, actual: string): boolean {
  const left = Buffer.from(expected)
  const right = Buffer.from(actual)
  return left.length === right.length && timingSafeEqual(left, right)
}

function cookieToken(req: IncomingMessage): string {
  const header = req.headers.cookie ?? ''
  const match = header.match(new RegExp('(?:^|; )' + COOKIE + '=([^;]+)'))
  return match ? decodeURIComponent(match[1]) : ''
}

/** Options for the bridge server. */
export interface BridgeServerRuntimeOptions extends BridgeServerOptions {
  /** Pairing login ticket lifetime; defaults to five minutes. */
  ticketTtlMs?: number
  /**
   * Idle deadline for relay sockets, closed with 4002 when no frame or pong
   * arrives in time. Must stay at least twice the largest heartbeat tier plus
   * margin; the default covers the 60s cellular tier with jitter.
   */
  idleTimeoutMs?: number
}

/** Device fields projected to the authenticated desktop, including live relay state. */
export interface BridgeDeviceView extends DeviceRecord {
  online: boolean
}

const DEFAULT_SESSION_DAYS = 7
const MAX_SESSION_DAYS = 365

/** Default idle deadline: 2× the 60s cellular heartbeat ceiling + 30s margin. */
const DEFAULT_IDLE_TIMEOUT_MS = 150_000

// 桌面桥接请求是保活期限的唯一输入边界；配对票据只保存已验证的整天数。
function sessionDays(value: unknown): number {
  if (value === undefined) return DEFAULT_SESSION_DAYS
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_SESSION_DAYS) throw new Error('session days must be an integer from 1 to 365')
  return value
}

interface PairingTicketRecord {
  bridgeId: string
  code: string
  refreshToken: string
  expiresAt: number
  used: boolean
  sessionDays: number
  email2fa?: string
  /** E2EE pairing payload sealed under the pairing code; absent for older desktop clients. */
  sealedSecret?: string
}

function bearerToken(req: IncomingMessage): string {
  return (req.headers.authorization ?? '').replace(/^Bearer /, '')
}

function requestIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for']
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]
  return value?.trim() || req.socket.remoteAddress || 'unknown'
}

/**
 * Whether one request reached this server over TLS.
 *
 * The session cookie carries `Secure` only when it does, because a browser refuses to store or send
 * a `Secure` cookie over plain HTTP. The phone service worker authenticates its relay socket from
 * that cookie alone -- it opens `/ws/client` without a token -- so a deployment served over HTTP
 * without this check lost the cookie, and the phone could not authenticate its socket at all.
 * @param req - Request whose scheme to classify.
 * @returns True when the client used HTTPS.
 */
function requestIsSecure(req: IncomingMessage): boolean {
  const forwarded = req.headers['x-forwarded-proto']
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]
  if (value !== undefined && value.trim() !== '') return value.trim() === 'https'
  return (req.socket as { encrypted?: boolean }).encrypted === true
}

/**
 * Session cookie attributes, with `Secure` only where a browser can return the cookie.
 * @param req - Request the cookie answers.
 * @param token - Session token to store.
 * @param days - Lifetime in days.
 * @returns The `Set-Cookie` value.
 */
function sessionCookie(req: IncomingMessage, token: string, days: number): string {
  return COOKIE + '=' + encodeURIComponent(token)
    + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + String(days * 86400)
    + (requestIsSecure(req) ? '; Secure' : '')
}

function requestDeviceName(req: IncomingMessage): string {
  const userAgent = req.headers['user-agent'] ?? ''
  const platform = /iPad/u.test(userAgent)
    ? 'iPad'
    : /iPhone/u.test(userAgent)
      ? 'iPhone'
      : /Android/u.test(userAgent)
        ? 'Android'
        : /Windows/u.test(userAgent)
          ? 'Windows'
          : /Macintosh/u.test(userAgent)
            ? 'Mac'
            : 'Mobile browser'
  const browser = /Edg\//u.test(userAgent)
    ? 'Edge'
    : /Firefox\//u.test(userAgent)
      ? 'Firefox'
      : /(?:Chrome|CriOS)\//u.test(userAgent)
        ? 'Chrome'
        : /Safari\//u.test(userAgent)
          ? 'Safari'
          : ''
  return browser === '' ? platform : platform + ' · ' + browser
}

const SCANNER_DIAGNOSTIC_EVENTS = new Set(['open', 'library', 'controls', 'camera', 'scan', 'adjustment', 'decoded', 'accepted', 'rejected', 'error', 'close'])
const SCANNER_STRING_FIELDS = new Map([['state', 80], ['name', 80], ['message', 320], ['facingMode', 80], ['focusMode', 80], ['exposureMode', 80]])
const SCANNER_NUMBER_FIELDS = new Set(['attempts', 'elapsedMs', 'width', 'height', 'frameRate', 'corners', 'zoom', 'focusDistance', 'zoomMin', 'zoomMax', 'focusMin', 'focusMax', 'sharpness'])
const SCANNER_SIGNED_NUMBER_FIELDS = new Set(['exposureMin', 'exposureMax', 'exposureCompensation'])

function rawDataByteLength(raw: RawData): number {
  return Array.isArray(raw) ? raw.reduce((total, part) => total + part.byteLength, 0) : raw.byteLength
}

// Scanner diagnostics are an unauthenticated public ingress; only bounded, non-secret telemetry fields reach the server log.
function scannerDiagnostic(value: unknown): Record<string, string | number | boolean> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('scanner diagnostic must be an object')
  const input = value as Record<string, unknown>
  if (typeof input.event !== 'string' || !SCANNER_DIAGNOSTIC_EVENTS.has(input.event)) throw new Error('scanner diagnostic event is invalid')
  const output: Record<string, string | number | boolean> = { event: input.event }
  for (const [field, maxLength] of SCANNER_STRING_FIELDS) {
    const fieldValue = input[field]
    if (fieldValue === undefined) continue
    if (typeof fieldValue !== 'string') throw new Error('scanner diagnostic ' + field + ' must be a string')
    output[field] = fieldValue.slice(0, maxLength)
  }
  if (input.stack !== undefined) {
    if (typeof input.stack !== 'string') throw new Error('scanner diagnostic stack must be a string')
    output.stack = input.stack
  }
  for (const field of SCANNER_NUMBER_FIELDS) {
    const fieldValue = input[field]
    if (fieldValue === undefined) continue
    if (typeof fieldValue !== 'number' || !Number.isFinite(fieldValue) || fieldValue < 0) throw new Error('scanner diagnostic ' + field + ' must be a non-negative number')
    output[field] = fieldValue
  }
  for (const field of SCANNER_SIGNED_NUMBER_FIELDS) {
    const fieldValue = input[field]
    if (fieldValue === undefined) continue
    if (typeof fieldValue !== 'number' || !Number.isFinite(fieldValue)) throw new Error('scanner diagnostic ' + field + ' must be a finite number')
    output[field] = fieldValue
  }
  if (input.valid !== undefined) {
    if (typeof input.valid !== 'boolean') throw new Error('scanner diagnostic valid must be a boolean')
    output.valid = input.valid
  }
  return output
}

/**
 * Build the public bridge, pairing-ticket lifecycle, device registry, and
 * ciphertext relay around stable desktop identities.
 * @param store - durable identity, bridge, token, and device owner.
 * @param options - mail and external authentication providers.
 * @returns the Node HTTP server; its caller owns listen and close.
 */
export function createBridgeServer(store: UserStore, options: BridgeServerRuntimeOptions = {}) {
  const externalAuth = options.externalAuth ?? {}
  const mailer = options.mailer
  const ticketTtlMs = options.ticketTtlMs ?? 5 * 60_000
  const pushProviders = options.pushProviders ?? {}
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS
  const base = normalizeBasePath(options.basePath)
  const stripBase = (pathname: string): string | null => {
    if (base === '') return pathname
    if (pathname === base) return '/'
    if (pathname.startsWith(base + '/')) return pathname.slice(base.length)
    return null
  }
  const landing = landingHtml(base)
  const manifest = pwaManifest(base)
  const sw = swSource(base)
  const client = clientSource(base)
  const shellGuard = shellGuardSource(base)
  const bridges = new Map<string, WebSocket>()
  const tickets = new Map<string, PairingTicketRecord>()
  const bridgeTickets = new Map<string, string>()
  const clientsByDevice = new Map<string, Set<WebSocket>>()
  // Relay 诊断默认关闭，只记录外层传输元数据；密文、身份和请求路径不得进入日志。
  const relayDiagnostics = process.env.MOBILE_BRIDGE_RELAY_DIAGNOSTICS === '1'
  const relayDiagnostic = (event: string, fields: Record<string, unknown>): void => {
    if (relayDiagnostics) console.info('[mobile-bridge relay] ' + JSON.stringify({ event, ...fields }))
  }

  // 持久设备记录是事实源，在线状态只由当前 WebSocket 集合投影。
  const deviceViews = (bridgeId: string): BridgeDeviceView[] => store.devicesForBridge(bridgeId).map(device => ({
    ...device,
    online: [...(clientsByDevice.get(device.id) ?? [])].some(socket => socket.readyState === WebSocket.OPEN),
  }))

  const notifyDevices = (bridgeId: string): void => {
    const socket = bridges.get(bridgeId)
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ control: 'devices', devices: deviceViews(bridgeId) }))
  }

  /**
   * Close every phone relay socket of one bridge when its desktop endpoint is
   * gone (disconnected or replaced). The phone service worker settles its
   * pending requests on this close and the page retries instead of waiting
   * forever for a reply that the old desktop socket can no longer send.
   */
  const closeBridgeClients = (bridgeId: string, reason: string): void => {
    for (const device of store.devicesForBridge(bridgeId)) {
      const connections = clientsByDevice.get(device.id)
      if (connections === undefined) continue
      for (const client of connections) client.close(1012, reason)
    }
  }

  /**
   * Trigger one native push beside the blind forward. The gateway answer only
   * affects the stored token (invalid-token drops it through the store owner);
   * it never blocks or alters the frame path. A device without a registered
   * token or without an enabled platform provider is silently undelivered —
   * the foreground WS notify frame still reaches it.
   */
  const deliverPush = (deviceId: string, kind: PushEventKind): void => {
    // 完成通知已停用：旧桌面插件仍可能带 turn-done 提示，中继不再触发原生推送。
    if (kind === 'turn-done') return
    const device = store.device(deviceId)
    if (device?.pushToken === undefined || device.pushPlatform === undefined) return
    const provider = pushProviders[device.pushPlatform]
    if (provider === undefined) return
    void provider.deliver({ platform: device.pushPlatform, token: device.pushToken, kind }).then(outcome => {
      if (outcome === 'invalid-token') store.clearPushToken(deviceId)
    }).catch(error => {
      console.error('[mobile-bridge push] delivery failed', error)
    })
  }

  /** Arm the idle deadline for one relay socket; every frame or pong rearms it. */
  const armIdle = (socket: WebSocket): { reset: () => void; dispose: () => void } => {
    let timer = setTimeout(() => socket.close(4002, 'idle timeout'), idleTimeoutMs)
    return {
      reset: () => {
        clearTimeout(timer)
        timer = setTimeout(() => socket.close(4002, 'idle timeout'), idleTimeoutMs)
      },
      dispose: () => clearTimeout(timer),
    }
  }

  const issueTicket = (bridgeId: string, cookieDays: number, email2fa?: string): PairingTicketRecord => {
    const previousCode = bridgeTickets.get(bridgeId)
    if (previousCode !== undefined) tickets.delete(previousCode)
    const createdAt = Date.now()
    const ticket: PairingTicketRecord = {
      bridgeId,
      code: randomBytes(3).toString('hex'),
      refreshToken: randomBytes(24).toString('hex'),
      expiresAt: createdAt + ticketTtlMs,
      used: false,
      sessionDays: cookieDays,
      ...email2fa ? { email2fa } : {},
    }
    tickets.set(ticket.code, ticket)
    bridgeTickets.set(bridgeId, ticket.code)
    return ticket
  }

  const publicTicket = ({ code, refreshToken, expiresAt }: PairingTicketRecord) => ({ code, refreshToken, expiresAt })

  const liveTicket = (code: string): PairingTicketRecord => {
    const ticket = tickets.get(code)
    const socket = ticket === undefined ? undefined : bridges.get(ticket.bridgeId)
    if (ticket === undefined || socket?.readyState !== WebSocket.OPEN) throw new Error('unknown or offline pairing code')
    if (ticket.used) throw new Error('pairing code already used')
    if (ticket.expiresAt <= Date.now()) throw new Error('pairing code expired')
    return ticket
  }

  const pairDevice = (req: IncomingMessage, ticket: PairingTicketRecord, provider: string, externalId: string) => {
    const priorToken = cookieToken(req)
    const priorDevice = store.deviceFor(priorToken)
    const token = store.loginExternal(provider, externalId)
    const device = store.bindDevice(token, ticket.bridgeId, {
      name: requestDeviceName(req),
      ip: requestIp(req),
    }, priorDevice?.bridgeId === ticket.bridgeId ? priorDevice.id : undefined)
    ticket.used = true
    notifyDevices(ticket.bridgeId)
    const socket = bridges.get(ticket.bridgeId)
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ control: 'paired', devices: deviceViews(ticket.bridgeId) }))
    return { token, device }
  }

  const respondLogin = (req: IncomingMessage, res: ServerResponse, token: string, days: number): void => {
    res.writeHead(200, {
      'content-type': 'application/json',
      'set-cookie': [sessionCookie(req, token, days)],
    })
    res.end(JSON.stringify({ token }))
  }

  const fail = (res: ServerResponse, status: number, label: string, error: unknown): void => {
    console.error('[dsh-mobile-bridge-server] ' + label, error)
    json(res, status, { error: error instanceof Error ? error.message : String(error) })
  }

  const http = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const pathname = stripBase(url.pathname)
      if (pathname === null) {
        json(res, 404, { error: 'not found' })
        return
      }
      if (pathname === '/bridge' || pathname === '/bridge/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        res.end(landing)
        return
      }
      if (pathname === '/bridge/wanxiang-logo.svg') {
        res.writeHead(200, { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=86400' })
        res.end(WANXIANG_LOGO)
        return
      }
      if (pathname === '/bridge/qr-scanner.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
        res.end(QR_SCANNER_SOURCE)
        return
      }
      if (pathname === '/bridge/qr-scanner-worker.min.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
        res.end(QR_SCANNER_WORKER_SOURCE)
        return
      }
      if (pathname === '/bridge/zxing-reader.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
        res.end(ZXING_READER_SOURCE)
        return
      }
      if (pathname === '/bridge/zxing-reader.wasm') {
        res.writeHead(200, { 'content-type': 'application/wasm', 'cache-control': 'no-store' })
        res.end(ZXING_READER_WASM)
        return
      }
      if (pathname === '/bridge/client.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
        res.end(client)
        return
      }
      if (pathname === '/bridge/socket-client.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
        res.end(SOCKET_CLIENT_SOURCE)
        return
      }
      if (pathname === '/bridge/shell-guard.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
        res.end(shellGuard)
        return
      }
      if (pathname === '/sw.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'service-worker-allowed': '/' })
        res.end(sw)
        return
      }
      if (pathname === '/bridge/sw.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'service-worker-allowed': base + '/bridge/' })
        res.end(sw)
        return
      }
      if (pathname === '/bridge/manifest.webmanifest') {
        res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(manifest)
        return
      }
      if (pathname === '/bridge/pwa-install.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
        res.end(PWA_INSTALL_SOURCE)
        return
      }
      if (pathname === '/bridge/icon-192.png' || pathname === '/bridge/icon-512.png' || pathname === '/bridge/icon-maskable-512.png' || pathname === '/bridge/apple-touch-icon.png') {
        const file = pathname.slice('/bridge/'.length)
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' })
        res.end(readFileSync(new URL('./assets/' + file, import.meta.url)))
        return
      }
      if (pathname === '/bridge/app/latest.json' || pathname.startsWith('/bridge/app/')) {
        await serveAppFile(req, res, pathname, options.appDir)
        return
      }
      if (req.method === 'POST' && pathname === '/bridge/api/email/code') {
        if (mailer === undefined) { json(res, 503, { error: 'email login not configured' }); return }
        try {
          const { email } = JSON.parse(await readBody(req)) as { email: string }
          const code = store.issueEmailCode(email)
          await mailer(email, code)
          json(res, 200, { sent: true })
        } catch (error) { fail(res, 400, 'email code request failed', error) }
        return
      }
      if (req.method === 'POST' && pathname === '/bridge/api/login/email') {
        try {
          const { email, code, bridge } = JSON.parse(await readBody(req)) as { email: string; code: string; bridge?: string }
          let days = DEFAULT_SESSION_DAYS
          store.consumeEmailCode(email, code)
          const token = store.loginExternal('email', email.trim().toLowerCase())
          if (typeof bridge === 'string' && bridge.trim() !== '') {
            const ticket = liveTicket(bridge.trim())
            days = ticket.sessionDays
            const priorDevice = store.deviceFor(cookieToken(req))
            store.bindDevice(token, ticket.bridgeId, { name: requestDeviceName(req), ip: requestIp(req) }, priorDevice?.bridgeId === ticket.bridgeId ? priorDevice.id : undefined)
            ticket.used = true
            const socket = bridges.get(ticket.bridgeId)
            if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ control: 'paired', devices: deviceViews(ticket.bridgeId) }))
          } else {
            const priorDevice = store.deviceFor(cookieToken(req))
            if (priorDevice === undefined) throw new Error('scan a desktop pairing QR first')
            store.bindDevice(token, priorDevice.bridgeId, { name: requestDeviceName(req), ip: requestIp(req) }, priorDevice.id)
          }
          respondLogin(req, res, token, days)
        } catch (error) { fail(res, 401, 'email login failed', error) }
        return
      }
      if (req.method === 'POST' && pathname === '/bridge/api/login/external') {
        try {
          const { provider, payload } = JSON.parse(await readBody(req)) as { provider: string; payload: Record<string, unknown> }
          const verify = externalAuth[provider]
          if (verify === undefined) throw new Error('unknown provider')
          const externalId = await verify(payload)
          respondLogin(req, res, store.loginExternal(provider, externalId), DEFAULT_SESSION_DAYS)
        } catch (error) { fail(res, 401, 'external login failed', error) }
        return
      }
      if (req.method === 'POST' && pathname === '/bridge/api/login/bridge') {
        try {
          const { code } = JSON.parse(await readBody(req)) as { code: string }
          const ticket = liveTicket(code)
          if (ticket.email2fa !== undefined) {
            if (mailer === undefined) throw new Error('email login not configured')
            await mailer(ticket.email2fa, store.issueEmailCode(ticket.email2fa))
            json(res, 200, { challenge: 'email' })
            return
          }
          const { token } = pairDevice(req, ticket, 'bridge', randomBytes(12).toString('hex'))
          respondLogin(req, res, token, ticket.sessionDays)
        } catch (error) { fail(res, 401, 'pairing login failed', error) }
        return
      }
      if (req.method === 'POST' && pathname === '/bridge/api/login/bridge/verify') {
        try {
          const { code, emailCode } = JSON.parse(await readBody(req)) as { code: string; emailCode: string }
          const ticket = liveTicket(code)
          if (ticket.email2fa === undefined) throw new Error('no pending challenge')
          store.consumeEmailCode(ticket.email2fa, emailCode)
          const { token } = pairDevice(req, ticket, 'bridge', randomBytes(12).toString('hex'))
          respondLogin(req, res, token, ticket.sessionDays)
        } catch (error) { fail(res, 401, 'pairing verification failed', error) }
        return
      }
      if (req.method === 'POST' && pathname === '/bridge/api/pair/code') {
        try {
          const { code } = JSON.parse(await readBody(req)) as { code: string }
          const ticket = liveTicket(code)
          if (ticket.sealedSecret === undefined) throw new Error('pairing code requires QR scan')
          json(res, 200, { sealedSecret: ticket.sealedSecret, expiresAt: ticket.expiresAt })
        } catch (error) { fail(res, 401, 'pairing code secret read failed', error) }
        return
      }
      const token = cookieToken(req) || bearerToken(req)
      if (req.method === 'POST' && pathname === PUSH_REGISTER_PATH) {
        try {
          const device = store.deviceFor(token)
          if (device === undefined) { json(res, 401, { error: 'pairing required' }); return }
          const registration = parsePushRegistration(JSON.parse(await readBody(req)))
          store.registerPushToken(device.id, registration)
          json(res, 200, { registered: true })
        } catch (error) { fail(res, 400, 'push registration failed', error) }
        return
      }
      if (req.method === 'GET' && pathname === '/bridge/api/me') {
        const name = store.userFor(token)
        if (name === undefined) { json(res, 401, { error: 'unknown token' }); return }
        json(res, 200, { name, bridge: store.bridgeFor(token), device: store.deviceFor(token) })
        return
      }
      if (req.method === 'GET' && pathname === '/bridge/api/bridge/devices') {
        try {
          const bridgeId = url.searchParams.get('bridgeId') ?? ''
          store.verifyBridge(bridgeId, bearerToken(req))
          json(res, 200, { devices: deviceViews(bridgeId) })
        } catch (error) { fail(res, 401, 'device list failed', error) }
        return
      }
      if (req.method === 'DELETE' && pathname.startsWith('/bridge/api/bridge/devices/')) {
        try {
          const bridgeId = url.searchParams.get('bridgeId') ?? ''
          const deviceId = decodeURIComponent(pathname.slice('/bridge/api/bridge/devices/'.length))
          store.verifyBridge(bridgeId, bearerToken(req))
          const sockets = clientsByDevice.get(deviceId)
          if (sockets !== undefined) for (const socket of sockets) socket.close(4003, 'device revoked')
          clientsByDevice.delete(deviceId)
          store.revokeDevice(bridgeId, deviceId)
          notifyDevices(bridgeId)
          json(res, 200, { devices: deviceViews(bridgeId) })
        } catch (error) { fail(res, 400, 'device revoke failed', error) }
        return
      }
      if (req.method === 'GET' && pathname === '/bridge/wxauth') {
        const code = url.searchParams.get('code') ?? ''
        const pair = url.searchParams.get('pair') ?? ''
        const verify = externalAuth.wechat
        if (verify === undefined) { json(res, 503, { error: 'wechat not configured' }); return }
        try {
          const externalId = await verify({ code })
          const token = store.loginExternal('wechat', externalId)
          let days = DEFAULT_SESSION_DAYS
          if (pair !== '') {
            const ticket = liveTicket(pair)
            days = ticket.sessionDays
            const priorDevice = store.deviceFor(cookieToken(req))
            store.bindDevice(token, ticket.bridgeId, { name: requestDeviceName(req), ip: requestIp(req) }, priorDevice?.bridgeId === ticket.bridgeId ? priorDevice.id : undefined)
            ticket.used = true
            const socket = bridges.get(ticket.bridgeId)
            if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ control: 'paired', devices: deviceViews(ticket.bridgeId) }))
          }
          res.writeHead(302, {
            'set-cookie': [sessionCookie(req, token, days)],
            location: base + '/',
          })
          res.end()
        } catch (error) { fail(res, 401, 'wechat login failed', error) }
        return
      }
      if (req.method === 'POST' && pathname === '/bridge/api/scheme') {
        if (options.wechatScheme === undefined) { json(res, 503, { error: 'wechat not configured' }); return }
        try {
          const { query } = JSON.parse(await readBody(req)) as { query: string }
          const openlink = await generateScheme(options.wechatScheme, query.slice(0, 512))
          json(res, 200, { openlink })
        } catch (error) { fail(res, 502, 'wechat scheme failed', error) }
        return
      }
      if (req.method === 'POST' && pathname === '/bridge/api/bridge/secret') {
        try {
          const { bridgeId, bridgeToken, code, sealedSecret } = JSON.parse(await readBody(req)) as { bridgeId: string; bridgeToken: string; code: string; sealedSecret: string }
          if (!/^[a-f0-9]{32}$/u.test(bridgeId) || typeof bridgeToken !== 'string') throw new Error('invalid bridge credentials')
          store.verifyBridge(bridgeId, bridgeToken)
          if (typeof code !== 'string' || !/^[a-f0-9]{6}$/u.test(code)) throw new Error('invalid pairing code')
          const ticket = tickets.get(code)
          if (ticket === undefined || ticket.bridgeId !== bridgeId) throw new Error('unknown pairing code')
          if (ticket.used) throw new Error('pairing code already used')
          if (ticket.expiresAt <= Date.now()) throw new Error('pairing code expired')
          if (typeof sealedSecret !== 'string' || sealedSecret.length < 16 || sealedSecret.length > 4096 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(sealedSecret)) throw new Error('invalid sealed pairing secret')
          ticket.sealedSecret = sealedSecret
          json(res, 200, { stored: true })
        } catch (error) { fail(res, 401, 'pairing secret upload failed', error) }
        return
      }
      if (req.method === 'POST' && pathname === '/bridge/api/bridge/start') {
        try {
          const { bridgeId, bridgeToken, email2fa, sessionDays: requestedDays } = JSON.parse(await readBody(req)) as { bridgeId: string; bridgeToken: string; email2fa?: string; sessionDays?: number }
          if (!/^[a-f0-9]{32}$/u.test(bridgeId) || !/^[a-f0-9]{64}$/u.test(bridgeToken)) throw new Error('invalid bridge credentials')
          const days = sessionDays(requestedDays)
          store.authenticateBridge(bridgeId, bridgeToken)
          const ticket = issueTicket(bridgeId, days, typeof email2fa === 'string' && email2fa !== '' ? email2fa : undefined)
          json(res, 200, publicTicket(ticket))
        } catch (error) { fail(res, 401, 'bridge start failed', error) }
        return
      }
      if (req.method === 'POST' && pathname === '/bridge/api/bridge/rotate') {
        try {
          const { bridgeId, code, refreshToken } = JSON.parse(await readBody(req)) as { bridgeId: string; code: string; refreshToken: string }
          const ticket = tickets.get(code)
          if (ticket === undefined || ticket.bridgeId !== bridgeId || !sameToken(ticket.refreshToken, refreshToken)) throw new Error('invalid pairing refresh token')
          const socket = bridges.get(bridgeId)
          if (socket?.readyState !== WebSocket.OPEN) throw new Error('bridge is offline')
          json(res, 200, publicTicket(issueTicket(bridgeId, ticket.sessionDays, ticket.email2fa)))
        } catch (error) { fail(res, 401, 'pairing rotation failed', error) }
        return
      }
      json(res, 404, { error: 'not found' })
    })().catch(error => { fail(res, 500, 'request failed', error) })
  })

  const wss = new WebSocketServer({ noServer: true })
  http.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const pathname = stripBase(url.pathname)
    if (pathname === null) {
      socket.destroy()
      return
    }
    if (pathname === '/ws/scanner') {
      const origin = req.headers.origin
      const host = req.headers.host ?? ''
      if (typeof origin !== 'string' || (origin !== 'https://' + host && origin !== 'http://' + host)) { socket.destroy(); return }
      wss.handleUpgrade(req, socket, head, scanner => {
        const id = randomBytes(4).toString('hex')
        let messages = 0
        const lifetime = setTimeout(() => { scanner.close(1000, 'scanner timeout') }, 10 * 60_000)
        console.info('[mobile-bridge scanner]', { id, event: 'connected', ip: requestIp(req), device: requestDeviceName(req) })
        scanner.on('message', (raw, isBinary) => {
          try {
            if (isBinary) { scanner.close(1003, 'binary scanner diagnostic unsupported'); return }
            if (rawDataByteLength(raw) > 8192) { scanner.close(1009, 'scanner diagnostic too large'); return }
            messages += 1
            if (messages > 180) { scanner.close(1008, 'scanner diagnostic limit reached'); return }
            console.info('[mobile-bridge scanner]', { id, ...scannerDiagnostic(JSON.parse(String(raw))) })
          } catch (error) {
            console.warn('[mobile-bridge scanner]', { id, event: 'invalid', error })
            scanner.close(1003, 'invalid scanner diagnostic')
          }
        })
        scanner.on('close', (code, reason) => {
          clearTimeout(lifetime)
          console.info('[mobile-bridge scanner]', { id, event: 'disconnected', code, reason: String(reason).slice(0, 123), messages })
        })
      })
      return
    }
    if (pathname === '/ws/bridge') {
      const bridgeId = url.searchParams.get('bridgeId') ?? ''
      const code = bridgeTickets.get(bridgeId)
      const ticket = code === undefined ? undefined : tickets.get(code)
      const credential = bearerToken(req)
      if (ticket === undefined || !sameToken(ticket.refreshToken, credential)) { socket.destroy(); return }
      wss.handleUpgrade(req, socket, head, ws => {
        const connectionId = randomBytes(4).toString('hex')
        relayDiagnostic('desktop-connected', { connectionId })
        const previous = bridges.get(bridgeId)
        bridges.set(bridgeId, ws)
        if (previous !== undefined && previous !== ws) {
          previous.close(4001, 'desktop reconnected')
          closeBridgeClients(bridgeId, 'desktop reconnected')
        }
        const idle = armIdle(ws)
        ws.on('pong', idle.reset)
        // 桌面心跳是 WS 协议 ping：ws 库自动回 pong，ping 本身即活跃信号。
        ws.on('ping', idle.reset)
        ws.on('message', raw => {
          idle.reset()
          try {
            const frame = JSON.parse(String(raw)) as Record<string, unknown>
            if (typeof frame.id !== 'string') throw new Error('relay response is missing id')
            // 服务端只解析外层设备前缀，E2EE blob 始终保持不透明。
            const separator = frame.id.indexOf(':')
            if (separator <= 0) throw new Error('relay response has an invalid route id')
            const deviceId = frame.id.slice(0, separator)
            const requestId = frame.id.slice(separator + 1)
            // 外层 push 提示触发原生投递后剥离；其余字段（含密文 blob）原样盲转发。
            if (frame.push !== undefined) deliverPush(deviceId, readPushHint(frame.push).kind)
            const outgoing = JSON.stringify({ ...omitPushHint(frame), id: requestId })
            const clients = [...(clientsByDevice.get(deviceId) ?? [])].filter(client => client.readyState === WebSocket.OPEN)
            relayDiagnostic('desktop-frame', { connectionId, requestId, bytes: Buffer.byteLength(outgoing), clients: clients.length, desktopBuffered: ws.bufferedAmount })
            for (const client of clients) {
              const bufferedBefore = client.bufferedAmount
              client.send(outgoing, error => {
                if (error) {
                  console.error('[mobile-bridge relay] desktop frame send failed', { connectionId, requestId, bytes: Buffer.byteLength(outgoing), bufferedBefore }, error)
                  return
                }
                relayDiagnostic('desktop-frame-sent', { connectionId, requestId, bufferedBefore, bufferedAfter: client.bufferedAmount })
              })
            }
          } catch (error) {
            console.error('[dsh-mobile-bridge-server] desktop relay frame failed', error)
          }
        })
        ws.on('close', (code, reason) => {
          idle.dispose()
          relayDiagnostic('desktop-closed', { connectionId, code, reason: String(reason).slice(0, 123) })
          if (bridges.get(bridgeId) === ws) {
            bridges.delete(bridgeId)
            closeBridgeClients(bridgeId, 'desktop offline')
          }
        })
        notifyDevices(bridgeId)
      })
      return
    }
    if (pathname === '/ws/client') {
      const token = url.searchParams.get('token') ?? cookieToken(req)
      const device = store.deviceFor(token)
      const bridgeId = device?.bridgeId
      if (device === undefined || bridgeId === undefined) {
        // 4003 means the desktop revoked this device, and the phone treats it as terminal: it clears
        // the pairing and stops reconnecting. A request that simply arrived without a usable session
        // is not that, and reporting it as a revocation left a phone whose cookie was missing with a
        // dead pairing it never got told to renew. 4004 keeps the two apart.
        wss.handleUpgrade(req, socket, head, client => { client.close(4004, 'pairing required') })
        return
      }
      if (bridges.get(bridgeId)?.readyState !== WebSocket.OPEN) {
        wss.handleUpgrade(req, socket, head, client => { client.close(1012, 'desktop offline') })
        return
      }
      wss.handleUpgrade(req, socket, head, client => {
        const connectionId = randomBytes(4).toString('hex')
        relayDiagnostic('phone-connected', { connectionId })
        let connections = clientsByDevice.get(device.id)
        if (connections === undefined) {
          connections = new Set()
          clientsByDevice.set(device.id, connections)
        }
        connections.add(client)
        store.touchDevice(device.id, requestIp(req))
        notifyDevices(bridgeId)
        const idle = armIdle(client)
        client.on('pong', idle.reset)
        client.on('ping', idle.reset)
        client.on('message', raw => {
          idle.reset()
          try {
            const frame = JSON.parse(String(raw)) as Record<string, unknown>
            // 手机 SW 的应用层心跳：确认存活即可，不进路由也不触桌面。
            if (frame.heartbeat === true) { client.send(JSON.stringify({ heartbeat: true })); return }
            if (typeof frame.id !== 'string') throw new Error('relay request is missing id')
            const desktop = bridges.get(bridgeId)
            if (desktop?.readyState !== WebSocket.OPEN) { client.close(1012, 'desktop offline'); return }
            const outgoing = JSON.stringify({ ...frame, id: device.id + ':' + frame.id })
            const bufferedBefore = desktop.bufferedAmount
            relayDiagnostic('phone-frame', { connectionId, requestId: frame.id, bytes: Buffer.byteLength(outgoing), bufferedBefore })
            desktop.send(outgoing, error => {
              if (error) {
                console.error('[mobile-bridge relay] phone frame send failed', { connectionId, requestId: frame.id, bytes: Buffer.byteLength(outgoing), bufferedBefore }, error)
                return
              }
              relayDiagnostic('phone-frame-sent', { connectionId, requestId: frame.id, bufferedBefore, bufferedAfter: desktop.bufferedAmount })
            })
          } catch (error) {
            console.error('[dsh-mobile-bridge-server] phone relay frame failed', error)
            client.close(1003, 'invalid relay frame')
          }
        })
        client.on('close', (code, reason) => {
          idle.dispose()
          relayDiagnostic('phone-closed', { connectionId, code, reason: String(reason).slice(0, 123) })
          connections.delete(client)
          if (connections.size === 0 && clientsByDevice.get(device.id) === connections) clientsByDevice.delete(device.id)
          notifyDevices(bridgeId)
        })
      })
      return
    }
    socket.destroy()
  })

  return http
}
