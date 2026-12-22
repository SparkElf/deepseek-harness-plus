/**
 * Mobile bridge plugin: dials OUT to the public bridge server, serves the
 * narrow-width overlay under `/mobile`, and answers the paired phone's
 * end-to-end encrypted relay frames against the local loopback web. The
 * pairing secret and optional user passphrase never leave the desktop except
 * inside the one-time QR payload; the server only forwards ciphertext.
 * @module @sparkelf/dsh-mobile-bridge
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-client-ui-connector-account'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { AuthenticationProvider, ConnectionTrustRequest, PeerScope } from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-user-approval/types'
// Runtime-face Agent augmentation: approval payloads carry the live session handle.
import type {} from '@deepseek-ai/dsh-agent'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type SettingsForms from '@deepseek-ai/dsh-settings'
import type { SettingsNamespace } from '@deepseek-ai/dsh-settings'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import WebSocket from 'ws'
import type { PushEventKind } from '@sparkelf/dsh-mobile-shell-contract'
import { base64ToBytes, bytesToBase64, decryptJSON, deriveKey, encryptJSON, sealPairingSecret } from './crypto.ts'
import { COPY, MobileBridgeAccount, NOTICES, present } from './account.ts'

const DEFAULT_SERVER_URL = 'https://www.tokensfree.eu.cc'
const PACKAGE_NAME = '@sparkelf/dsh-mobile-bridge'
const DOM_DIAGNOSTICS_MARKER_HEADER = 'x-dsh-mobile-bridge-diagnostics'
const DOM_DIAGNOSTICS_DEVICE_HEADER = 'x-dsh-mobile-bridge-device'
const DOM_DIAGNOSTICS_MAX_BYTES = 128 * 1024
const DOM_DIAGNOSTICS_MAX_ELEMENTS = 96
/** Host-only header proving the request was vouched for by the paired-phone tunnel. */
const RELAY_AUTH_HEADER = 'x-dsh-mobile-bridge-relay'

/** 服务器配置只保存中继基址；手机入口路径由插件统一追加。 */
function normalizeServerUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/u, '')
  return trimmed.endsWith('/bridge') ? trimmed.slice(0, -'/bridge'.length) : trimmed
}

/** 在Host唯一配置边界归一化历史设置，避免连接请求重复追加 `/bridge`。 */
function normalizeConfig(value: MobileBridgeConfig): MobileBridgeConfig {
  return { ...value, serverUrl: normalizeServerUrl(value.serverUrl) }
}

/** Plugin row config rendered by the stock settings page. */
export interface MobileBridgeConfig {
  serverUrl: string
  localPort: number
  /** Optional user passphrase mixed into every session key. */
  userKey: string
  autoConnect: boolean
  autoReconnect: boolean
  /** Opt-in remote phone geometry capture for local UI diagnosis. */
  domDiagnostics: boolean
  /** Optional owner email; when set with emailTwoFactor, scans need an inbox code. */
  ownerEmail: string
  emailTwoFactor: boolean
  /** Days a paired phone remains signed in after its browser closes. */
  sessionDays: number
  /** Desktop→relay ping interval; the relay idle deadline must stay above twice the largest tier. */
  heartbeatMs: number
  /** Random extra delay added to each desktop ping interval. */
  heartbeatJitterMs: number
  /** Phone read-only offline cache; the police profile disables it so session text never rests on the phone. */
  offlineCache: boolean
  /** Sessions kept in the phone offline cache. */
  offlineCacheSessions: number
  /** Messages kept per cached session. */
  offlineCacheMessages: number
  /** Offline cache lifetime in days, aligned with sessionDays by default. */
  offlineCacheTtlDays: number
  /** Phone SW heartbeat tier on Wi-Fi. */
  phoneHeartbeatWifiMs: number
  /** Phone SW heartbeat tier on cellular. */
  phoneHeartbeatCellularMs: number
  /** Random extra delay added to each phone heartbeat interval. */
  phoneHeartbeatJitterMs: number
  /** Stable desktop identity persisted inside this plugin's Settings namespace. */
  bridgeId: string
  /** Desktop credential used only for authenticated bridge and device operations. */
  bridgeToken: string
  /** Stable E2EE secret shared only through pairing QR payloads. */
  bridgeSecret: string
}

/** Settings namespace owning the mobile bridge section. */
export const MOBILE_BRIDGE_SETTINGS_NAMESPACE = 'mobile-bridge' as SettingsNamespace

const FIBER_DISPOSED = 4
const FIBER_UNLOADING = 5

/** Settings provider卸载时恢复组合配置；Mobile Bridge自身卸载时不再触发连接变更。 */
function isUnloading(ctx: Context): boolean {
  const state: number = ctx.fiber.state
  return state === FIBER_UNLOADING || state === FIBER_DISPOSED
}

/** Schema for the settings section; secrets render masked. */
export const Config: z<MobileBridgeConfig> = z.object({
  serverUrl: z.string().default(DEFAULT_SERVER_URL),
  localPort: z.number().step(1).min(1).default(3080),
  userKey: z.string().role('secret').default(''),
  autoConnect: z.boolean().default(true),
  autoReconnect: z.boolean().default(true),
  domDiagnostics: z.boolean().default(false),
  ownerEmail: z.string().default(''),
  emailTwoFactor: z.boolean().default(false),
  sessionDays: z.number().step(1).min(1).max(365).default(7),
  heartbeatMs: z.number().step(1).min(1000).max(300000).default(30000),
  heartbeatJitterMs: z.number().step(1).min(0).max(60000).default(5000),
  offlineCache: z.boolean().default(true),
  offlineCacheSessions: z.number().step(1).min(1).max(50).default(5),
  offlineCacheMessages: z.number().step(1).min(1).max(500).default(50),
  offlineCacheTtlDays: z.number().step(1).min(1).max(365).default(7),
  phoneHeartbeatWifiMs: z.number().step(1).min(5000).max(300000).default(30000),
  phoneHeartbeatCellularMs: z.number().step(1).min(5000).max(300000).default(50000),
  phoneHeartbeatJitterMs: z.number().step(1).min(0).max(60000).default(10000),
  bridgeId: z.string().role('secret').default(''),
  bridgeToken: z.string().role('secret').default(''),
  bridgeSecret: z.string().role('secret').default(''),
})

/** 诊断开关不改变中继连接参数，切换时不应重建手机隧道。 */
function sameConnectionConfig(left: MobileBridgeConfig, right: MobileBridgeConfig): boolean {
  return left.serverUrl === right.serverUrl
    && left.localPort === right.localPort
    && left.userKey === right.userKey
    && left.autoConnect === right.autoConnect
    && left.autoReconnect === right.autoReconnect
    && left.ownerEmail === right.ownerEmail
    && left.emailTwoFactor === right.emailTwoFactor
    && left.sessionDays === right.sessionDays
    && left.bridgeId === right.bridgeId
    && left.bridgeToken === right.bridgeToken
    && left.bridgeSecret === right.bridgeSecret
}

/** Cordis 装配必须先提供 WebServer，插件才可注册移动端路由。 */
export const inject = ['webServer']

/** One relayed request, decrypted from the phone. */
export interface RelayRequest {
  id: string
  kind?: 'http'
  method: string
  path: string
  headers: Record<string, string>
  body: string
  bodyEncoding?: 'text' | 'base64'
}

interface RelaySocketOpenRequest {
  kind: 'websocket-open'
  path: string
  protocols: string[]
}

interface RelaySocketMessageRequest {
  kind: 'websocket-message'
  data: string
  binary: boolean
}

interface RelaySocketCloseRequest {
  kind: 'websocket-close'
  code: number
  reason: string
}

type IncomingRelayRequest = Omit<RelayRequest, 'id'> | RelaySocketOpenRequest | RelaySocketMessageRequest | RelaySocketCloseRequest

/** One outbound relay frame before encryption. */
export interface RelayFrame {
  id: string
  status?: number
  headers?: Record<string, string>
  stream?: boolean
  chunk?: string
  bodyEncoding?: 'text' | 'base64'
  compression?: 'gzip'
  end?: boolean
  body?: string
}

const TEXTUAL = /^(text\/|application\/(javascript|json|.*\+json))/

/**
 * Credential verifier for requests the paired-phone tunnel vouched for.
 * Decrypting the E2EE frame is the single trust boundary; the Host web
 * admission relies on this marker instead of a browser cookie the phone
 * can never hold for the loopback authority.
 * @param marker - per-activation secret attached only to tunnel-originated local requests.
 * @param peer - owner Peer the relayed phone speaks for.
 * @returns provider accepting exactly the marker-bearing requests.
 */
export function relayAuthenticator(marker: string, peer: PeerScope): AuthenticationProvider {
  const expected = Buffer.from(marker)
  return {
    authenticate(request: ConnectionTrustRequest): PeerScope | undefined {
      const raw = request.headers instanceof Headers ? request.headers.get(RELAY_AUTH_HEADER) : request.headers[RELAY_AUTH_HEADER]
      const value = Array.isArray(raw) ? raw[0] : raw
      if (typeof value !== 'string') return undefined
      const actual = Buffer.from(value)
      return actual.length === expected.length && timingSafeEqual(actual, expected) ? peer : undefined
    },
  }
}

/**
 * Handle one decrypted relayed request against the local loopback web,
 * binary-safe and stream-aware.
 * @param request - decrypted relay request.
 * @param localPort - local Harness web port.
 * @param send - outbound plaintext frame sink (caller encrypts).
 * @param fetchImpl - fetch seam for tests.
 * @param relayHeaders - Host-only headers proving the request traversed a paired phone tunnel.
 * @returns resolves when the local response completes.
 */
export async function relayToLocalWeb(
  request: RelayRequest,
  localPort: number,
  send: (frame: RelayFrame) => void = () => {},
  fetchImpl: typeof fetch = fetch,
  relayHeaders: Record<string, string> = {},
): Promise<RelayFrame> {
  try {
    const decoded = request.bodyEncoding === 'base64' ? Buffer.from(request.body, 'base64') : Buffer.from(request.body, 'utf8')
    const response = await fetchImpl(`http://127.0.0.1:${localPort}${request.path}`, {
      method: request.method,
      headers: { ...request.headers, ...relayHeaders, host: `127.0.0.1:${localPort}` },
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : decoded,
    })
    const contentType = response.headers.get('content-type') ?? ''
    if (contentType.includes('text/event-stream') && response.body) {
      send({ id: request.id, stream: true, status: response.status, headers: { 'content-type': contentType } })
      const reader = response.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        send({ id: request.id, chunk: Buffer.from(value).toString('base64'), bodyEncoding: 'base64' })
      }
      send({ id: request.id, end: true })
      return { id: request.id, end: true }
    }
    const bytes = Buffer.from(await response.arrayBuffer())
    const compressed = TEXTUAL.test(contentType)
    const body = compressed ? gzipSync(bytes) : bytes
    const etag = response.headers.get('etag')
    const frame: RelayFrame = {
      id: request.id,
      status: response.status,
      headers: { 'content-type': contentType, ...(etag === null ? {} : { etag }) },
      body: body.toString('base64'),
      bodyEncoding: 'base64',
      ...(compressed ? { compression: 'gzip' as const } : {}),
    }
    send(frame)
    return frame
  } catch (error) {
    console.error('[dsh-mobile-bridge] local HTTP relay failed', error)
    const frame: RelayFrame = { id: request.id, status: 502, headers: {}, body: Buffer.from(error instanceof Error ? error.message : String(error)).toString('base64'), bodyEncoding: 'base64' }
    send(frame)
    return frame
  }
}

interface PairingTicket {
  code: string
  refreshToken: string
  expiresAt: number
}

/** One phone paired to this desktop bridge. */
export interface MobileBridgeDevice {
  id: string
  bridgeId: string
  name: string
  ip: string
  pairedAt: number
  lastSeenAt: number
  online: boolean
}

interface MobileDomDiagnosticRect {
  x: number
  y: number
  width: number
  height: number
}

interface MobileDomDiagnosticElement {
  locator: string
  tag: string
  role: string
  label: string
  classes: string[]
  dataAttributes: string[]
  rect: MobileDomDiagnosticRect
  styles: Record<string, string>
}

interface MobileDomDiagnosticSnapshotPayload {
  path: string
  viewport: { width: number; height: number; dpr: number }
  elements: MobileDomDiagnosticElement[]
}

interface MobileDomDiagnosticSnapshot extends MobileDomDiagnosticSnapshotPayload {
  deviceId: string
  capturedAt: number
}

interface MobileDomDiagnosticSummary {
  deviceId: string
  capturedAt: number
  viewport: MobileDomDiagnosticSnapshotPayload['viewport']
  elementCount: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`mobile DOM diagnostics: ${field} must be a finite number`)
  return value
}

function readBoundedString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string' || value.length > maxLength) throw new Error(`mobile DOM diagnostics: ${field} must be a string no longer than ${maxLength}`)
  return value
}

function readStringArray(value: unknown, field: string, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value) || value.length > maxItems) throw new Error(`mobile DOM diagnostics: ${field} must contain at most ${maxItems} strings`)
  return value.map((item, index) => readBoundedString(item, `${field}[${index}]`, maxLength))
}

/** 在Host唯一不可信JSON入口校验有界几何快照；下游只消费该函数返回的字段。 */
function parseMobileDomDiagnosticSnapshot(raw: string, deviceId: string): MobileDomDiagnosticSnapshot {
  const value: unknown = JSON.parse(raw)
  if (!isRecord(value) || !isRecord(value.viewport) || !Array.isArray(value.elements) || value.elements.length > DOM_DIAGNOSTICS_MAX_ELEMENTS) {
    throw new Error('mobile DOM diagnostics: invalid snapshot')
  }
  const elements = value.elements.map((entry, index): MobileDomDiagnosticElement => {
    if (!isRecord(entry) || !isRecord(entry.rect) || !isRecord(entry.styles)) throw new Error(`mobile DOM diagnostics: elements[${index}] is invalid`)
    const styleEntries = Object.entries(entry.styles)
    if (styleEntries.length > 20) throw new Error(`mobile DOM diagnostics: elements[${index}].styles has too many entries`)
    return {
      locator: readBoundedString(entry.locator, `elements[${index}].locator`, 240),
      tag: readBoundedString(entry.tag, `elements[${index}].tag`, 32),
      role: readBoundedString(entry.role, `elements[${index}].role`, 80),
      label: readBoundedString(entry.label, `elements[${index}].label`, 160),
      classes: readStringArray(entry.classes, `elements[${index}].classes`, 8, 120),
      dataAttributes: readStringArray(entry.dataAttributes, `elements[${index}].dataAttributes`, 12, 120),
      rect: {
        x: readFiniteNumber(entry.rect.x, `elements[${index}].rect.x`),
        y: readFiniteNumber(entry.rect.y, `elements[${index}].rect.y`),
        width: readFiniteNumber(entry.rect.width, `elements[${index}].rect.width`),
        height: readFiniteNumber(entry.rect.height, `elements[${index}].rect.height`),
      },
      styles: Object.fromEntries(styleEntries.map(([key, item]) => [
        readBoundedString(key, `elements[${index}].styles key`, 64),
        readBoundedString(item, `elements[${index}].styles.${key}`, 160),
      ])),
    }
  })
  return {
    deviceId,
    capturedAt: Date.now(),
    path: readBoundedString(value.path, 'path', 2048),
    viewport: {
      width: readFiniteNumber(value.viewport.width, 'viewport.width'),
      height: readFiniteNumber(value.viewport.height, 'viewport.height'),
      dpr: readFiniteNumber(value.viewport.dpr, 'viewport.dpr'),
    },
    elements,
  }
}

const PAIRING_ROTATE_LEAD_MS = 60_000
const PAIRING_ROTATE_RETRY_MS = 5_000

/**
 * The relay's authoritative statement that the tunnel is gone: rotate verified
 * the ticket but the registry holds no live bridge socket, so it answers
 * 401 `{"error":"bridge is offline"}`. Only that exact body counts; other
 * rotation failures keep the retry schedule.
 * @param body - rotate error response text.
 * @returns whether the relay declared the bridge offline.
 */
function isBridgeOfflineError(body: string): boolean {
  try {
    const parsed: unknown = JSON.parse(body)
    return isRecord(parsed) && parsed.error === 'bridge is offline'
  } catch {
    return false
  }
}

/**
 * Phone-side cache and heartbeat configuration riding the pairing QR payload.
 * The desktop Config is the single owner; the phone SW resolves these fields
 * once at pairing and applies them until the next pairing.
 */
interface PhonePairConfig {
  oc: boolean
  ocn: number
  ocm: number
  oct: number
  hw: number
  hc: number
  hj: number
}

/** Project the phone-side fields from the composed desktop configuration. */
function phonePairConfig(config: MobileBridgeConfig): PhonePairConfig {
  return {
    oc: config.offlineCache,
    ocn: config.offlineCacheSessions,
    ocm: config.offlineCacheMessages,
    oct: config.offlineCacheTtlDays,
    hw: config.phoneHeartbeatWifiMs,
    hc: config.phoneHeartbeatCellularMs,
    hj: config.phoneHeartbeatJitterMs,
  }
}

interface MobileRequest {
  url?: string
  method?: string
  headers?: Record<string, string | string[] | undefined>
  on(event: 'close', listener: () => void): void
  [Symbol.asyncIterator](): AsyncIterator<string | Uint8Array>
}

interface MobileResponse {
  writeHead(code: number, headers: Record<string, string>): void
  write(chunk: string): void
  end(body?: string): void
}

interface MobileWebServer {
  register(route: {
    kind: 'prefix'
    path: string
    handler: (req: MobileRequest, res: MobileResponse) => void
  }): () => void
}

interface MobileBridgeStatusView {
  connected: boolean
  serverUrl: string
  qrUrl: string
  pairingCode: string
  pairingRefreshing: boolean
  devices: MobileBridgeDevice[]
  domDiagnosticsEnabled: boolean
  domDiagnostics: MobileDomDiagnosticSummary[]
}

/** Register local routes and maintain the stable outbound encrypted bridge. */
export function apply(ctx: Context, config: MobileBridgeConfig): void {
  const tunnelMarker = randomBytes(32).toString('hex')
  let current: () => MobileBridgeConfig = () => normalizeConfig(config)
  let lastConnectionConfig = current()
  let connectionRequested = current().autoConnect
  // 用户动作和设置提交都可能终止一次尚未完成的取票请求；代次只用于丢弃这次旧尝试。
  let connectionGeneration = 0
  let reconnectImmediately = false
  let restartConnection = (): void => {}
  let handleSettingsChange = (): void => { restartConnection() }
  let connectNow = (): MobileBridgeStatusView => statusView()
  let disconnectNow = (): MobileBridgeStatusView => statusView()
  // The bridge's own identity has to exist before the tunnel can start, and it must not depend on
  // a service that may be absent: when 'settings' is not composed (a runtime without
  // config-editor/profileContext disables it, and every namespace then fails to register) this
  // callback never ran, so the identity was never minted, the status read as
  // "mobile-bridge settings namespace is unavailable", and the phone had no ticket to scan.
  //
  // Identity is therefore resolved from config first — which the profile already carries — and only
  // falls back to the settings scope for live edits when that service is present. The composed
  // config is the same document the settings page writes, so both paths see one value.
  /**
   * Where a minted identity is remembered, so a paired phone survives a restart.
   *
   * The settings form cannot carry it: `mutate` refuses an entry with no volatile field, and this
   * plugin declares none -- the write-back therefore failed every restart, a fresh identity was
   * minted, and the relay no longer knew the bridge the phone had paired with. The file lives
   * under the Harness home, beside the other per-deployment state this plugin reads.
   * @returns The absolute path of the identity document.
   */
  const identityPath = (): string => {
    const home = process.env.DSH_HOME?.trim()
    return join(home === undefined || home === '' ? process.cwd() : home, 'mobile-bridge-identity.json')
  }

  /**
   * Read the remembered identity, or an empty shape when none is stored or it is unreadable.
   * A malformed file is treated as absent so a bad write cannot wedge the bridge: minting anew is
   * the same outcome as a first run, and the file is rewritten on the next connection.
   * @returns The stored identity fields, any of which may be empty.
   */
  const readStoredIdentity = (): { bridgeId: string; bridgeToken: string; bridgeSecret: string } => {
    const empty = { bridgeId: '', bridgeToken: '', bridgeSecret: '' }
    try {
      const parsed: unknown = JSON.parse(readFileSync(identityPath(), 'utf8'))
      if (typeof parsed !== 'object' || parsed === null) return empty
      const record = parsed as Record<string, unknown>
      const field = (key: string): string => (typeof record[key] === 'string' ? (record[key] as string) : '')
      return { bridgeId: field('bridgeId'), bridgeToken: field('bridgeToken'), bridgeSecret: field('bridgeSecret') }
    } catch {
      return empty
    }
  }

  /**
   * Remember the identity for the next start. Written to a sibling and renamed so a crash mid-write
   * leaves the previous identity intact rather than a truncated file.
   * @param value - The identity to store.
   */
  const writeStoredIdentity = (value: { bridgeId: string; bridgeToken: string; bridgeSecret: string }): void => {
    try {
      const path = identityPath()
      mkdirSync(dirname(path), { recursive: true })
      const temporary = `${path}.tmp`
      writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
      renameSync(temporary, path)
    } catch (error: unknown) {
      console.error('[dsh-mobile-bridge] identity persistence failed', error)
    }
  }

  const identityFrom = (value: MobileBridgeConfig): MobileBridgeConfig => {
    const withIdentity = { ...value }
    if (withIdentity.bridgeId === '') withIdentity.bridgeId = randomBytes(16).toString('hex')
    if (withIdentity.bridgeToken === '') withIdentity.bridgeToken = randomBytes(32).toString('hex')
    if (withIdentity.bridgeSecret === '') withIdentity.bridgeSecret = randomBytes(16).toString('hex')
    return withIdentity
  }
  // The minted identity is what the server knows, so it has to outlive the call that minted it.
  // Reading the composed config again would see its empty defaults and produce a different
  // identity every time, leaving each paired phone attached to a bridgeId the server had already
  // replaced — its frames then failed, and a phone already paired had to pair again.
  let mintedIdentity = identityFrom({ ...config, ...readStoredIdentity() })
  writeStoredIdentity({
    bridgeId: mintedIdentity.bridgeId,
    bridgeToken: mintedIdentity.bridgeToken,
    bridgeSecret: mintedIdentity.bridgeSecret,
  })
  let runtimeConfig = mintedIdentity
  current = () => runtimeConfig
  lastConnectionConfig = current()
  connectionRequested = current().autoConnect

  let settingsServiceAvailable = false
  ctx.inject(['settings'], settingsCtx => {
    settingsServiceAvailable = true
    const settings = (settingsCtx as Context & { settings: SettingsForms }).settings
    // settings 服务已不再是"每插件 scope"模型：配置由 apply(ctx, config) 直接接收，
    // 表单服务只按 profile entry id 描述与写入。这里据此把当前配置作为事实源。
    //
    // 事实源是已铸造并写回的身份，而不是重新读一遍 config：config 是装配期对象，它的
    // bridgeId 永远是 schema 默认的空串，于是每次读都铸出新身份，服务器上旧 bridgeId 的
    // 配对随之失效——已配对的手机就这样掉线。
    current = () => identityFrom({ ...normalizeConfig(config), ...mintedIdentity })
    runtimeConfig = current()
    lastConnectionConfig = current()
    settingsCtx.effect(() => () => {
      if (isUnloading(ctx)) return
      current = () => runtimeConfig
      handleSettingsChange()
    })
    handleSettingsChange()

  })
  // Without the settings service the minted identity still has to reach connect(); announce it as
  // though a setting had changed so the tunnel starts on the config path.
  handleSettingsChange()

  const state = {
    socket: undefined as WebSocket | undefined,
    connected: false,
    pairing: undefined as PairingTicket | undefined,
    lastQrUrl: '',
    pairingRefreshing: false,
    devices: [] as MobileBridgeDevice[],
    domDiagnostics: new Map<string, MobileDomDiagnosticSnapshot>(),
    key: undefined as CryptoKey | undefined,
  }
  const statusStreams = new Set<MobileResponse>()
  const accountListeners = new Set<() => void>()
  const localSockets = new Map<string, WebSocket>()
  let disposed = false
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let pairingTimer: ReturnType<typeof setTimeout> | undefined
  // 正在取票/建连的代次：连接建立前 state.socket 还是 undefined，
  // 多个触发器同时调用 connect() 会并发开出两条隧道并互相覆盖，导致状态假在线、断开后不再重连。
  let connectingGeneration: number | undefined

  const statusView = (): MobileBridgeStatusView => ({
    connected: state.connected && state.socket !== undefined && state.socket.readyState === WebSocket.OPEN,
    serverUrl: current().serverUrl,
    qrUrl: state.lastQrUrl,
    pairingCode: state.pairing?.code ?? '',
    pairingRefreshing: state.pairingRefreshing,
    devices: state.devices,
    domDiagnosticsEnabled: current().domDiagnostics,
    domDiagnostics: [...state.domDiagnostics.values()].map(snapshot => ({
      deviceId: snapshot.deviceId,
      capturedAt: snapshot.capturedAt,
      viewport: snapshot.viewport,
      elementCount: snapshot.elements.length,
    })),
  })

  const emitStatus = (): void => {
    const event = 'data: ' + JSON.stringify(statusView()) + '\n\n'
    for (const stream of statusStreams) stream.write(event)
    for (const listener of accountListeners) listener()
  }

  handleSettingsChange = (): void => {
    const next = current()
    const connectionChanged = !sameConnectionConfig(lastConnectionConfig, next)
    lastConnectionConfig = next
    if (!next.domDiagnostics) state.domDiagnostics.clear()
    // 手机侧缓存/心跳配置随配对 QR 下发；刷新 QR 但不重建隧道。
    if (state.pairing !== undefined) {
      state.lastQrUrl = pairingUrl(next, state.pairing)
      if (!connectionChanged) void publishPairingSecret(next, state.pairing).catch(error => { console.error('[dsh-mobile-bridge] pairing secret upload failed', error) })
    }
    emitStatus()
    if (connectionChanged) restartConnection()
  }

  const retainDiagnosticsForDevices = (): void => {
    const retained = new Set(state.devices.map(device => device.id))
    for (const deviceId of state.domDiagnostics.keys()) {
      if (!retained.has(deviceId)) state.domDiagnostics.delete(deviceId)
    }
  }

  const scheduleConnect = (delayMs: number): void => {
    if (disposed || !connectionRequested) return
    if (retryTimer !== undefined) clearTimeout(retryTimer)
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      void connect()
    }, delayMs)
  }

  const clearPairingTimer = (): void => {
    if (pairingTimer === undefined) return
    clearTimeout(pairingTimer)
    pairingTimer = undefined
  }

  /** 清理桌面连接及其派生状态；主动断开和Socket关闭共用这一状态投影。 */
  const clearConnectionState = (): void => {
    state.socket = undefined
    state.connected = false
    state.key = undefined
    state.pairing = undefined
    state.lastQrUrl = ''
    state.pairingRefreshing = false
    state.devices = state.devices.map(device => ({ ...device, online: false }))
    for (const local of localSockets.values()) local.close(1012, 'bridge offline')
    localSockets.clear()
    clearPairingTimer()
    emitStatus()
  }

  const schedulePairingRotation = (delayMs: number): void => {
    if (disposed) return
    clearPairingTimer()
    emitStatus()
    pairingTimer = setTimeout(() => {
      pairingTimer = undefined
      void rotatePairing()
    }, delayMs)
  }

  // The QR payload and the sealed code-pairing payload carry the same phone-side facts.
  const phonePairPayload = (live: MobileBridgeConfig, code: string, expiresAt: number) => ({
    u: live.serverUrl,
    c: code,
    s: live.bridgeSecret,
    ...(live.userKey ? {} : { k: '' }),
    b: code,
    ...phonePairConfig(live),
    exp: expiresAt,
  })

  const pairingUrl = (live: MobileBridgeConfig, ticket: { code: string; expiresAt: number }): string => {
    const payload = encodeURIComponent(JSON.stringify(phonePairPayload(live, ticket.code, ticket.expiresAt)))
    return live.serverUrl + '/bridge/#' + payload
  }

  // Relay 只保存密文；旧中继没有该路由时二维码配对仍然可用，所以上传失败不阻断隧道连接。
  const publishPairingSecret = async (live: MobileBridgeConfig, ticket: { code: string; expiresAt: number }): Promise<void> => {
    const sealedSecret = await sealPairingSecret(ticket.code, phonePairPayload(live, ticket.code, ticket.expiresAt))
    const response = await fetch(live.serverUrl + '/bridge/api/bridge/secret', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bridgeId: live.bridgeId, bridgeToken: live.bridgeToken, code: ticket.code, sealedSecret }),
    })
    if (!response.ok) throw new Error('pairing secret upload failed with ' + response.status + ': ' + await response.text())
  }

  const loadDevices = async (): Promise<void> => {
    const live = current()
    const response = await fetch(live.serverUrl + '/bridge/api/bridge/devices?bridgeId=' + encodeURIComponent(live.bridgeId), {
      headers: { authorization: 'Bearer ' + live.bridgeToken },
    })
    if (!response.ok) throw new Error('device list failed with ' + response.status + ': ' + await response.text())
    const body = await response.json() as { devices: MobileBridgeDevice[] }
    state.devices = body.devices
    retainDiagnosticsForDevices()
    emitStatus()
  }

  const disconnectDevice = async (deviceId: string): Promise<MobileBridgeStatusView> => {
    const live = current()
    const response = await fetch(live.serverUrl + '/bridge/api/bridge/devices/' + encodeURIComponent(deviceId) + '?bridgeId=' + encodeURIComponent(live.bridgeId), {
      method: 'DELETE',
      headers: { authorization: 'Bearer ' + live.bridgeToken },
    })
    if (!response.ok) throw new Error('device disconnect failed with ' + response.status + ': ' + await response.text())
    const body = await response.json() as { devices: MobileBridgeDevice[] }
    state.devices = body.devices
    retainDiagnosticsForDevices()
    emitStatus()
    return statusView()
  }

  // 配对票据只负责新设备准入；请求期间隐藏旧票据并发布刷新进度，轮换不得改变稳定桌面身份或现有设备密钥。
  async function rotatePairing(): Promise<void> {
    const pairing = state.pairing
    const socket = state.socket
    if (disposed || pairing === undefined || socket === undefined || socket.readyState !== WebSocket.OPEN) return
    state.pairingRefreshing = true
    emitStatus()
    try {
      const live = current()
      const response = await fetch(live.serverUrl + '/bridge/api/bridge/rotate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bridgeId: live.bridgeId, code: pairing.code, refreshToken: pairing.refreshToken }),
      })
      if (!response.ok) {
        const body = await response.text()
        // 中继权威宣告隧道已不存在：立即重注册，而不是按普通失败重试到票据过期（≤5min 功能离线）。
        if (response.status === 401 && isBridgeOfflineError(body)) {
          if (state.pairing !== pairing) return
          reconnectImmediately = true
          socket.close()
          return
        }
        throw new Error('pairing rotation failed with ' + response.status + ': ' + body)
      }
      const next = await response.json() as PairingTicket
      if (state.pairing !== pairing) return
      state.pairing = next
      state.lastQrUrl = pairingUrl(live, next)
      await publishPairingSecret(live, next).catch(error => { console.error('[dsh-mobile-bridge] pairing secret upload failed', error) })
      if (state.pairing !== next) return
      state.pairingRefreshing = false
      schedulePairingRotation(Math.max(0, next.expiresAt - Date.now() - PAIRING_ROTATE_LEAD_MS))
    } catch (error) {
      console.error('[dsh-mobile-bridge] pairing rotation failed', error)
      if (state.pairing !== pairing) return
      if (Date.now() >= pairing.expiresAt) {
        reconnectImmediately = true
        socket.close()
        return
      }
      state.pairingRefreshing = false
      schedulePairingRotation(PAIRING_ROTATE_RETRY_MS)
    }
  }

  // 应用 WebSocket 与 HTTP 共用同一 E2EE 桌面连接，外层 id 只承担设备路由。
  const relayApplicationSocket = (request: RelaySocketOpenRequest | RelaySocketMessageRequest | RelaySocketCloseRequest, id: string, localPort: number, desktop: WebSocket, key: CryptoKey, extraHeaders: Record<string, string>, queueFrame: (build: () => Promise<string>) => void): void => {
    const sendSocketEvent = (payload: Record<string, unknown>): void => {
      queueFrame(async () => JSON.stringify({ id, blob: await encryptJSON(key, payload) }))
    }
    if (request.kind === 'websocket-open') {
      if (!request.path.startsWith('/') || localSockets.has(id)) throw new Error('application websocket open frame is invalid')
      const local = new WebSocket('ws://127.0.0.1:' + localPort + request.path, request.protocols, { headers: extraHeaders })
      localSockets.set(id, local)
      local.on('open', () => {
        console.info('[dsh-mobile-bridge] application websocket opened', { id, path: request.path })
        sendSocketEvent({ kind: 'websocket-open', protocol: local.protocol })
      })
      local.on('message', (data, isBinary) => {
        const bytes = Array.isArray(data)
          ? Buffer.concat(data)
          : data instanceof ArrayBuffer ? Buffer.from(new Uint8Array(data)) : Buffer.from(data)
        const payload = isBinary
          ? { kind: 'websocket-message', data: bytes.toString('base64'), binary: true }
          : { kind: 'websocket-message', data: bytes.toString('utf8'), binary: false }
        sendSocketEvent(payload)
      })
      local.on('close', (code, reason) => {
        console.info('[dsh-mobile-bridge] application websocket closed', { id, path: request.path, code, reason: reason.toString('utf8') })
        localSockets.delete(id)
        if (desktop.readyState !== WebSocket.OPEN) return
        sendSocketEvent({ kind: 'websocket-close', code, reason: reason.toString('utf8') })
      })
      local.on('error', error => {
        console.error('[dsh-mobile-bridge] local application websocket failed', error)
        local.close()
      })
      return
    }
    const local = localSockets.get(id)
    if (local === undefined) throw new Error('application websocket is not open')
    if (request.kind === 'websocket-message') {
      local.send(request.binary ? Buffer.from(request.data, 'base64') : request.data)
      return
    }
    local.close(request.code, request.reason)
  }

  // 连接动作复用持久化身份；取票和Socket建立期间只更新状态，不阻塞设置保存。
  async function connect(): Promise<void> {
    if (disposed || !connectionRequested || state.socket !== undefined) return
    const generation = connectionGeneration
    if (connectingGeneration === generation) return
    connectingGeneration = generation
    const live = current()
    if (!live.serverUrl || !live.bridgeId || !live.bridgeToken || !live.bridgeSecret) {
      connectingGeneration = undefined
      return
    }
    state.pairingRefreshing = true
    emitStatus()
    try {
      const response = await fetch(live.serverUrl + '/bridge/api/bridge/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          bridgeId: live.bridgeId,
          bridgeToken: live.bridgeToken,
          sessionDays: live.sessionDays,
          ...live.emailTwoFactor && live.ownerEmail ? { email2fa: live.ownerEmail } : {},
        }),
      })
      if (!response.ok) throw new Error('pairing start failed with ' + response.status + ': ' + await response.text())
      const started = await response.json() as PairingTicket
      if (generation !== connectionGeneration || !connectionRequested) return
      await publishPairingSecret(live, started).catch(error => { console.error('[dsh-mobile-bridge] pairing secret upload failed', error) })
      if (generation !== connectionGeneration || !connectionRequested) return
      state.pairing = started
      state.lastQrUrl = ''
      const key = await deriveKey(live.userKey, live.bridgeSecret)
      if (generation !== connectionGeneration || !connectionRequested || state.socket !== undefined) return
      state.key = key
      const wsUrl = live.serverUrl.replace(/^http/u, 'ws') + '/ws/bridge?bridgeId=' + encodeURIComponent(live.bridgeId)
      const socket = new WebSocket(wsUrl, { headers: { authorization: 'Bearer ' + started.refreshToken } })
      // 帧顺序必须与来源事件顺序一致：加密/解密都是异步的，逐帧并发会让大帧（快照/长片段）被后面的小帧插队。
      let receiveQueue: Promise<void> = Promise.resolve()
      let sendQueue: Promise<void> = Promise.resolve()
      const queueFrame = (build: () => Promise<string>): void => {
        sendQueue = sendQueue.then(build).then((text) => {
          if (socket.readyState === WebSocket.OPEN) socket.send(text)
        }).catch(error => { console.error('[dsh-mobile-bridge] relay frame failed', error) })
      }
      let heartbeat: ReturnType<typeof setTimeout> | undefined
      let lastPongAt = Date.now()
      socket.on('pong', () => { lastPongAt = Date.now() })
      state.socket = socket
      socket.on('open', () => {
        if (state.socket !== socket || generation !== connectionGeneration || !connectionRequested) {
          socket.close()
          return
        }
        lastPongAt = Date.now()
        // 心跳间隔每次现读 Config：设置提交后无需重建隧道即可生效。
        const ping = (): void => {
          if (socket.readyState !== WebSocket.OPEN) return
          const live = current()
          const pongDeadlineMs = 2 * (live.heartbeatMs + live.heartbeatJitterMs)
          const sincePongMs = Date.now() - lastPongAt
          // 半开隧道（本端 OPEN、对端已摘除）不会回 pong：超过期限即 terminate，走既有 close→autoReconnect 重连。
          if (sincePongMs > pongDeadlineMs) {
            console.warn('[dsh-mobile-bridge] bridge websocket pong deadline exceeded', { sincePongMs, pongDeadlineMs })
            socket.terminate()
            return
          }
          socket.ping()
          const intervalMs = live.heartbeatMs + Math.floor(Math.random() * (live.heartbeatJitterMs + 1))
          // 健康时 pong 随 ping 即回，期限余量不小于下一间隔，节奏不变；缺 pong 时下一跳收敛到期限时刻判定。
          heartbeat = setTimeout(ping, Math.min(intervalMs, pongDeadlineMs - sincePongMs))
        }
        heartbeat = setTimeout(ping, current().heartbeatMs)
        state.connected = true
        state.lastQrUrl = pairingUrl(live, started)
        state.pairingRefreshing = false
        schedulePairingRotation(Math.max(0, started.expiresAt - Date.now() - PAIRING_ROTATE_LEAD_MS))
        void loadDevices().catch(error => { console.error('[dsh-mobile-bridge] device list refresh failed', error) })
      })
      socket.on('message', raw => {
        receiveQueue = receiveQueue.then(async () => {
          const wire = JSON.parse(String(raw)) as { id?: unknown; blob?: unknown; control?: unknown; devices?: unknown }
          if (wire.control === 'paired' || wire.control === 'devices') {
            if (!Array.isArray(wire.devices)) throw new Error('device control frame is missing devices')
            state.devices = wire.devices as MobileBridgeDevice[]
            retainDiagnosticsForDevices()
            const onlineDevices = new Set(state.devices.filter(device => device.online).map(device => device.id))
            for (const [id, local] of localSockets) {
              const separator = id.indexOf(':')
              if (separator !== -1 && !onlineDevices.has(id.slice(0, separator))) local.close(1001, 'device offline')
            }
            emitStatus()
            if (wire.control === 'paired') void rotatePairing()
            return
          }
          if (typeof wire.id !== 'string' || typeof wire.blob !== 'string') throw new Error('relay request frame is invalid')
          const request = await decryptJSON<IncomingRelayRequest>(key, wire.blob)
          if (request.kind === 'websocket-open' || request.kind === 'websocket-message' || request.kind === 'websocket-close') {
            relayApplicationSocket(request, wire.id, live.localPort, socket, key, { [RELAY_AUTH_HEADER]: tunnelMarker }, queueFrame)
            return
          }
          const separator = wire.id.indexOf(':')
          const deviceId = separator === -1 ? '' : wire.id.slice(0, separator)
          const diagnosticsHeaders: Record<string, string> = {}
          if (deviceId !== '') {
            diagnosticsHeaders[DOM_DIAGNOSTICS_MARKER_HEADER] = tunnelMarker
            diagnosticsHeaders[DOM_DIAGNOSTICS_DEVICE_HEADER] = deviceId
          }
          void relayToLocalWeb({ ...request, id: wire.id }, live.localPort, frame => {
            queueFrame(async () => {
              if (frame.end) return JSON.stringify({ id: frame.id, end: true })
              if (frame.stream) return JSON.stringify({ id: frame.id, stream: true, blob: await encryptJSON(key, { stream: true, status: frame.status, headers: frame.headers }) })
              if (frame.chunk !== undefined) return JSON.stringify({ id: frame.id, chunk: await encryptJSON(key, { d: frame.chunk }) })
              return JSON.stringify({ id: frame.id, blob: await encryptJSON(key, { status: frame.status, headers: frame.headers, body: frame.body, bodyEncoding: 'base64', compression: frame.compression }) })
            })
          }, fetch, { ...diagnosticsHeaders, [RELAY_AUTH_HEADER]: tunnelMarker }).catch(error => { console.error('[dsh-mobile-bridge] relay request failed', error) })
        }).catch(error => { console.error('[dsh-mobile-bridge] relay request failed', error) })
      })
      socket.on('close', (code, reason) => {
        if (heartbeat !== undefined) clearTimeout(heartbeat)
        const reasonText = reason.toString('utf8')
        console.info('[dsh-mobile-bridge] bridge websocket closed', { code, reason: reasonText })
        if (state.socket !== socket) return
        const immediate = reconnectImmediately
        reconnectImmediately = false
        clearConnectionState()
        // 4001 表示同一持久化桌面身份已被另一实例接管；当前实例重连只会让两端互相下线。
        const displaced = code === 4001 && reasonText === 'desktop reconnected'
        if (!displaced && connectionRequested && (immediate || current().autoReconnect)) scheduleConnect(immediate ? 0 : 5000)
      })
      socket.on('error', error => {
        console.error('[dsh-mobile-bridge] websocket failed', error)
        socket.close()
      })
    } catch (error) {
      if (generation !== connectionGeneration || !connectionRequested) return
      console.error('[dsh-mobile-bridge] connection failed', error)
      const socket = state.socket
      clearConnectionState()
      socket?.close()
      if (current().autoReconnect) scheduleConnect(5000)
    } finally {
      if (connectingGeneration === generation) connectingGeneration = undefined
    }
  }

  /** 设置提交后按启动策略重建唯一桌面连接。 */
  restartConnection = () => {
    connectionGeneration += 1
    connectionRequested = current().autoConnect
    reconnectImmediately = false
    if (retryTimer !== undefined) {
      clearTimeout(retryTimer)
      retryTimer = undefined
    }
    const socket = state.socket
    clearConnectionState()
    socket?.close()
    if (connectionRequested) scheduleConnect(0)
  }

  /** 用户明确要求连接时启动一次连接尝试，不修改自动重连策略。 */
  connectNow = () => {
    connectionRequested = true
    if (state.connected || state.socket !== undefined) return statusView()
    connectionGeneration += 1
    scheduleConnect(0)
    return statusView()
  }

  /** 用户明确断开时取消重试并关闭当前Socket。 */
  disconnectNow = () => {
    connectionRequested = false
    connectionGeneration += 1
    reconnectImmediately = false
    if (retryTimer !== undefined) {
      clearTimeout(retryTimer)
      retryTimer = undefined
    }
    const socket = state.socket
    clearConnectionState()
    socket?.close()
    return statusView()
  }

  // The phone can never hold a browser cookie for the loopback authority, so the
  // stock Host admission would answer every relayed page with the login shell.
  // The tunnel's E2EE decryption already authenticated the device; vouch for its
  // requests with the per-activation marker and let the Host admit them as owner.
  ctx.inject(['connection', 'connection.authentication'], (authCtx) => {
    const peer = authCtx.connection.createPeer({ principal: { kind: 'owner' } })
    authCtx.effect(() => {
      const withdraw = authCtx['connection.authentication'].register(relayAuthenticator(tunnelMarker, peer))
      return () => { void withdraw() }
    }, 'dsh-mobile-bridge: relay authentication')
  })

  /**
   * Send one kind-only push notify frame per paired device: the outer closed
   * `{kind}` hint triggers the relay's native delivery, the E2EE blob carries
   * the full event for the foreground in-app view. Offline devices still get
   * the native push; the frame reaches their SW when they next connect.
   */
  let notifyCounter = 0
  const pushNotify = (kind: PushEventKind, event: Record<string, unknown>): void => {
    const socket = state.socket
    const key = state.key
    if (socket?.readyState !== WebSocket.OPEN || key === undefined) return
    for (const device of state.devices) {
      const id = device.id + ':n' + String(++notifyCounter)
      void encryptJSON(key, { notify: { kind, ...event } }).then(blob => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id, push: { kind }, blob }))
      }).catch(error => {
        console.error('[dsh-mobile-bridge] push notify frame failed', error)
      })
    }
  }

  // 两事件源：审批请求挂 approval/request 瀑布观察员（allow/never 策略在瀑布前裁决，
  // 自动批准不产生通知）；turn 结束只在 error 时推失败，completed 与其他原因不推。
  // subagent 子会话不推，避免一次用户任务内的委派轮次刷屏。
  ctx.effect(() => {
    const offSession = ctx.on('session/event', (session: Session, event: SessionEvent) => {
      if (session.header.origin === 'subagent') return
      if (event.type !== 'turn/end') return
      const reason = event.data.reason.kind
      if (reason === 'error') pushNotify('turn-failed', { sessionId: String(session.id), turn: event.data.turn, reason })
    })
    // 瀑布观察员必须前置且全局：SDK 应答者会 claim 请求（不调 next()）短路后续监听，
    // 普通注册排在其后则收不到；prepend+global 保证通知先于裁决发出。
    const offApproval = ctx.on('approval/request', (request, next) => {
      if (request.agent.session.header.origin !== 'subagent') {
        pushNotify('approval-needed', {
          sessionId: String(request.agent.session.id),
          toolName: request.toolName,
          ...request.reason === undefined ? {} : { reason: request.reason },
        })
      }
      return next()
    }, { prepend: true, global: true })
    return () => {
      offSession()
      offApproval()
    }
  }, 'dsh-mobile-bridge: push event sources')

  // The official connector account registry shows the tunnel on the Plugins / Connectors pages and drives the
  // same connect/disconnect actions the settings section uses; the relay stays the only transport.
  ctx.inject(['connectorAccounts'], (scope) => {
    const account = new MobileBridgeAccount({
      read: () => ({
        connected: state.connected,
        connecting: connectionRequested && !state.connected
          && (state.pairingRefreshing || state.socket !== undefined || retryTimer !== undefined),
        serverUrl: current().serverUrl,
        deviceCount: state.devices.length,
        onlineCount: state.devices.filter(device => device.online).length,
      }),
      subscribe: (listener) => {
        accountListeners.add(listener)
        return () => { accountListeners.delete(listener) }
      },
      connect: () => { connectNow() },
      disconnect: () => { disconnectNow() },
    })
    scope.effect(() => {
      const withdraw = scope.connectorAccounts.register({
        key: PACKAGE_NAME,
        packageName: PACKAGE_NAME,
        source: account,
        operations: [
          { kind: 'connect', notice: NOTICES.connected },
          { kind: 'disconnect', notice: NOTICES.disconnected },
        ],
        copy: COPY,
        present,
      })
      return () => { withdraw(); account.dispose() }
    }, 'dsh-mobile-bridge: connector account')
  })

  const headerValue = (req: MobileRequest, name: string): string => {
    const value = req.headers?.[name]
    return Array.isArray(value) ? (value[0] ?? '') : (value ?? '')
  }

  const isDiagnosticRelay = (req: MobileRequest): boolean =>
    headerValue(req, DOM_DIAGNOSTICS_MARKER_HEADER) === tunnelMarker

  const diagnosticDeviceId = (req: MobileRequest): string | null => {
    if (!isDiagnosticRelay(req)) return null
    const deviceId = headerValue(req, DOM_DIAGNOSTICS_DEVICE_HEADER)
    return deviceId === '' ? null : deviceId
  }

  /** 在paired relay入口限制body字节数，避免debug开关扩大手机请求的内存占用。 */
  const readDiagnosticBody = async (req: MobileRequest): Promise<string> => {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk)
      size += buffer.length
      if (size > DOM_DIAGNOSTICS_MAX_BYTES) throw new Error('mobile DOM diagnostics: payload too large')
      chunks.push(buffer)
    }
    return Buffer.concat(chunks).toString('utf8')
  }

  ctx.effect(function* () {
    const web = (ctx as Context & { webServer: MobileWebServer }).webServer
    const dispose = web.register({
      kind: 'prefix',
      path: '/mobile',
      handler: (req, res) => {
        const path = String(req.url ?? '/mobile/')
        const routePath = path.split('?')[0]
        if (req.method === 'GET' && routePath === '/mobile/bridge/diagnostics/capability') {
          const deviceId = diagnosticDeviceId(req)
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
          res.end(JSON.stringify({ mobile: deviceId !== null, enabled: deviceId !== null && current().domDiagnostics }))
          return
        }
        if (routePath === '/mobile/bridge/diagnostics') {
          const deviceId = diagnosticDeviceId(req)
          if (req.method === 'POST') {
            if (deviceId === null) {
              res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify({ error: 'paired mobile diagnostics are required' }))
              return
            }
            if (!current().domDiagnostics) {
              res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
              res.end(JSON.stringify({ stored: false }))
              return
            }
            void readDiagnosticBody(req).then(body => {
              state.domDiagnostics.set(deviceId, parseMobileDomDiagnosticSnapshot(body, deviceId))
              emitStatus()
              res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
              res.end(JSON.stringify({ stored: true }))
            }).catch(error => {
              console.error('[dsh-mobile-bridge] mobile DOM diagnostic capture failed', error)
              res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
            })
            return
          }
          if (isDiagnosticRelay(req)) {
            res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'diagnostic snapshots are available only to the local Harness' }))
            return
          }
          if (req.method === 'DELETE') {
            state.domDiagnostics.clear()
            emitStatus()
            res.writeHead(204, { 'cache-control': 'no-store' })
            res.end()
            return
          }
          if (req.method === 'GET') {
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
            res.end(JSON.stringify({ enabled: current().domDiagnostics, snapshots: [...state.domDiagnostics.values()] }))
            return
          }
          res.writeHead(405, { allow: 'GET, DELETE, POST' })
          res.end()
          return
        }
        if (path.startsWith('/mobile/bridge/events')) {
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-store',
            connection: 'keep-alive',
          })
          statusStreams.add(res)
          res.write('data: ' + JSON.stringify(statusView()) + '\n\n')
          req.on('close', () => { statusStreams.delete(res) })
          return
        }
        if (req.method === 'POST' && path === '/mobile/bridge/connect') {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify(connectNow()))
          return
        }
        if (req.method === 'POST' && path === '/mobile/bridge/disconnect') {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify(disconnectNow()))
          return
        }
        // The composed configuration, read from the same snapshot connect() uses.
        //
        // The settings page normally reads this through the settings service, but that service is
        // absent on a runtime without config-editor/profileContext — every namespace then fails to
        // register and the page shows "读取移动连接配置失败" while the tunnel itself is fine. This
        // endpoint is the one authority on what the bridge actually runs with.
        if (req.method === 'POST' && path.startsWith('/mobile/bridge/config')) {
          // MobileRequest exposes the body as an async iterator of chunks, not a decoded field.
          void (async () => {
          try {
            const chunks: Buffer[] = []
            for await (const chunk of req as AsyncIterable<string | Uint8Array>) {
              chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk))
            }
            const decoded = Buffer.concat(chunks).toString('utf8')
            const parsed = JSON.parse(decoded === '' ? '{}' : decoded) as Partial<MobileBridgeConfig>
            runtimeConfig = identityFrom({ ...runtimeConfig, ...parsed })
            current = () => runtimeConfig
            handleSettingsChange()
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ ok: true }))
          } catch (error) {
            res.writeHead(400, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: String(error) }))
          }
          })()
          return
        }
        if (path.startsWith('/mobile/bridge/config')) {
          const resolved = current()
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({
            serverUrl: resolved.serverUrl,
            localPort: resolved.localPort,
            ownerEmail: resolved.ownerEmail,
            emailTwoFactor: resolved.emailTwoFactor,
            sessionDays: resolved.sessionDays,
            autoConnect: resolved.autoConnect,
            autoReconnect: resolved.autoReconnect,
            domDiagnostics: resolved.domDiagnostics,
            heartbeatMs: resolved.heartbeatMs,
            heartbeatJitterMs: resolved.heartbeatJitterMs,
            offlineCache: resolved.offlineCache,
            offlineCacheSessions: resolved.offlineCacheSessions,
            offlineCacheMessages: resolved.offlineCacheMessages,
            offlineCacheTtlDays: resolved.offlineCacheTtlDays,
            phoneHeartbeatWifiMs: resolved.phoneHeartbeatWifiMs,
            phoneHeartbeatCellularMs: resolved.phoneHeartbeatCellularMs,
            phoneHeartbeatJitterMs: resolved.phoneHeartbeatJitterMs,
            userKeySet: resolved.userKey !== '',
            settingsAvailable: settingsServiceAvailable,
          }))
          return
        }
        if (path.startsWith('/mobile/bridge/status')) {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify(statusView()))
          return
        }
        if (path.startsWith('/mobile/bridge/style.css')) {
          res.writeHead(200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'no-store' })
          res.end('')
          return
        }
        if (req.method === 'DELETE' && path.startsWith('/mobile/bridge/devices/')) {
          const deviceId = decodeURIComponent(path.slice('/mobile/bridge/devices/'.length).split('?')[0])
          void disconnectDevice(deviceId).then(next => {
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify(next))
          }).catch(error => {
            console.error('[dsh-mobile-bridge] device disconnect failed', error)
            res.writeHead(502, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
          })
          return
        }
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
        res.end('not found')
      },
    })
    connectionRequested = current().autoConnect
    if (connectionRequested) void connect()
    yield () => {
      disposed = true
      connectionRequested = false
      connectionGeneration += 1
      if (retryTimer !== undefined) clearTimeout(retryTimer)
      clearPairingTimer()
      state.socket?.close()
      for (const local of localSockets.values()) local.close(1001, 'bridge disposed')
      localSockets.clear()
      for (const stream of statusStreams) stream.end()
      statusStreams.clear()
      state.domDiagnostics.clear()
      dispose()
    }
  }, 'dsh-mobile-bridge lifecycle')
}

export { base64ToBytes, bytesToBase64, decryptJSON, deriveKey, encryptJSON }
