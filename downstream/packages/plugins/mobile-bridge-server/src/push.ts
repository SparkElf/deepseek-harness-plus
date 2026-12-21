/**
 * Native push delivery providers for the relay: FCM HTTP v1, APNs p8 over
 * HTTP/2, and Huawei Push Kit REST. Each provider maps gateway rejections to
 * the closed {@link PushDeliveryOutcome} set and logs every transport failure
 * with its full error. Payloads carry only the kind-level copy below — never
 * a session id, title, or message content (the zero-session-content guarantee
 * is pinned by the contract and verified by capture).
 * @module @sparkelf/dsh-mobile-bridge-server/push
 */

import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { connect as http2Connect, type ClientHttp2Session, constants as http2Constants } from 'node:http2'
import type {
  PushDeliveryOutcome,
  PushDeliveryProvider,
  PushDeliveryRequest,
  PushEventKind,
  PushPlatform,
} from '@sparkelf/dsh-mobile-shell-contract'

/** Gateway call deadline; a hung gateway must not hold the relay's frame loop. */
const GATEWAY_TIMEOUT_MS = 15_000

/** Kind-level notification copy; completed turns are not notified on mobile. */
const PUSH_COPY: Record<Exclude<PushEventKind, 'turn-done'>, { title: string; body: string }> = {
  'approval-needed': { title: '需要你的审批', body: '智能体正在等待一个决定，打开查看详情。' },
  'turn-failed': { title: '任务失败', body: '一轮会话出错，打开查看详情。' },
}

/** Look up the copy for one deliverable kind; turn-done has no copy and is never delivered. */
function notifiableCopy(kind: PushEventKind): { title: string; body: string } | undefined {
  return kind === 'turn-done' ? undefined : PUSH_COPY[kind]
}

/** One OAuth access token with its expiry, cached until shortly before it lapses. */
interface CachedToken {
  token: string
  expiresAt: number
}

/** Refresh this many milliseconds before the token actually expires. */
const TOKEN_REFRESH_LEAD_MS = 60_000

function base64url(bytes: Buffer | string): string {
  return Buffer.from(bytes).toString('base64url')
}

/**
 * Share one in-flight token request across concurrent deliveries and cache the
 * answer until shortly before expiry; a rejected fetch clears the cache so the
 * next delivery retries instead of replaying the failure.
 */
class TokenCache {
  private cached: CachedToken | undefined
  private inFlight: Promise<string> | undefined

  constructor(private readonly fetchToken: () => Promise<CachedToken>) {}

  async get(): Promise<string> {
    if (this.cached !== undefined && this.cached.expiresAt > Date.now()) return this.cached.token
    if (this.inFlight === undefined) {
      this.inFlight = this.fetchToken()
        .then(next => {
          this.cached = { token: next.token, expiresAt: next.expiresAt - TOKEN_REFRESH_LEAD_MS }
          return next.token
        })
        .finally(() => { this.inFlight = undefined })
    }
    return this.inFlight
  }
}

/** FCM service-account fields the sender needs; the JSON file stays deployment-side. */
export interface FcmServiceAccount {
  projectId: string
  clientEmail: string
  privateKey: string
}

const FCM_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'

/**
 * FCM HTTP v1 sender: service-account JWT → OAuth access token → messages:send.
 * `404 UNREGISTERED` maps to `invalid-token`; every other rejection is `failed`.
 */
export class FcmPushProvider implements PushDeliveryProvider {
  private readonly tokens: TokenCache

  constructor(private readonly account: FcmServiceAccount) {
    this.tokens = new TokenCache(async () => {
      const issuedAt = Math.floor(Date.now() / 1000)
      const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
      const claims = base64url(JSON.stringify({
        iss: this.account.clientEmail,
        scope: FCM_SCOPE,
        aud: FCM_TOKEN_URL,
        iat: issuedAt,
        exp: issuedAt + 3600,
      }))
      const assertion = createSign('RSA-SHA256').update(header + '.' + claims).sign(this.account.privateKey)
      const response = await fetch(FCM_TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + encodeURIComponent(header + '.' + claims + '.' + base64url(assertion)),
        signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
      })
      if (!response.ok) throw new Error('FCM OAuth failed with ' + response.status + ': ' + await response.text())
      const body = await response.json() as { access_token: string; expires_in: number }
      return { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 }
    })
  }

  async deliver(request: PushDeliveryRequest): Promise<PushDeliveryOutcome> {
    const copy = notifiableCopy(request.kind)
    if (copy === undefined) return 'failed'
    try {
      const accessToken = await this.tokens.get()
      const response = await fetch('https://fcm.googleapis.com/v1/projects/' + this.account.projectId + '/messages:send', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + accessToken, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: request.token,
            notification: { title: copy.title, body: copy.body },
            // 点按经 intent extra 把闭集 kind 带回壳；data 只含 kind，零会话内容。
            data: { kind: request.kind },
            android: { priority: 'high' },
          },
        }),
        signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
      })
      if (response.ok) return 'accepted'
      const text = await response.text()
      if (response.status === 404) {
        console.info('[mobile-bridge push] FCM token unregistered, dropping', { status: response.status })
        return 'invalid-token'
      }
      console.error('[mobile-bridge push] FCM delivery rejected', new Error('FCM send failed with ' + response.status + ': ' + text))
      return 'failed'
    } catch (error) {
      console.error('[mobile-bridge push] FCM delivery failed', error)
      return 'failed'
    }
  }
}

/** APNs signing material and routing topic; the p8 file stays deployment-side. */
export interface ApnsConfig {
  /** PKCS#8 PEM private key from the Apple p8 file. */
  privateKey: string
  keyId: string
  teamId: string
  /** The shell app's bundle id, sent as apns-topic. */
  topic: string
  /** Route to the sandbox gateway instead of production. */
  sandbox: boolean
}

/**
 * APNs p8 sender: ES256 provider JWT over one reused HTTP/2 session.
 * `410 Unregistered` and `400 BadDeviceToken` map to `invalid-token`.
 */
export class ApnsPushProvider implements PushDeliveryProvider {
  private session: ClientHttp2Session | undefined
  private jwt: { token: string; issuedAt: number } | undefined

  constructor(private readonly config: ApnsConfig) {}

  /** APNs accepts a provider JWT for up to 60 minutes; refresh at 50. */
  private providerJwt(): string {
    const now = Date.now()
    if (this.jwt !== undefined && now - this.jwt.issuedAt < 50 * 60_000) return this.jwt.token
    const header = base64url(JSON.stringify({ alg: 'ES256', kid: this.config.keyId }))
    const claims = base64url(JSON.stringify({ iss: this.config.teamId, iat: Math.floor(now / 1000) }))
    const signature = createSign('SHA256').update(header + '.' + claims).sign({ key: this.config.privateKey, dsaEncoding: 'ieee-p1363' })
    const token = header + '.' + claims + '.' + base64url(signature)
    this.jwt = { token, issuedAt: now }
    return token
  }

  private connection(): ClientHttp2Session {
    if (this.session !== undefined && !this.session.closed && !this.session.destroyed) return this.session
    const authority = this.config.sandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com'
    const session = http2Connect(authority)
    session.on('error', error => {
      console.error('[mobile-bridge push] APNs session failed', error)
      if (this.session === session) this.session = undefined
    })
    session.on('close', () => {
      if (this.session === session) this.session = undefined
    })
    this.session = session
    return session
  }

  async deliver(request: PushDeliveryRequest): Promise<PushDeliveryOutcome> {
    const copy = notifiableCopy(request.kind)
    if (copy === undefined) return 'failed'
    try {
      const session = this.connection()
      return await new Promise<PushDeliveryOutcome>((resolve, reject) => {
        const stream = session.request({
          ':method': 'POST',
          ':path': '/3/device/' + request.token,
          authorization: 'Bearer ' + this.providerJwt(),
          'apns-topic': this.config.topic,
          'apns-push-type': 'alert',
          'content-type': 'application/json',
        })
        const timer = setTimeout(() => {
          stream.close(http2Constants.NGHTTP2_CANCEL)
          reject(new Error('APNs delivery timed out'))
        }, GATEWAY_TIMEOUT_MS)
        const chunks: Buffer[] = []
        let status = 0
        stream.on('response', headers => { status = Number(headers[':status'] ?? 0) })
        stream.on('data', (chunk: Buffer) => chunks.push(chunk))
        stream.on('error', error => {
          clearTimeout(timer)
          reject(error)
        })
        stream.on('end', () => {
          clearTimeout(timer)
          if (status === 200) { resolve('accepted'); return }
          const text = Buffer.concat(chunks).toString('utf8')
          if (status === 410 || (status === 400 && text.includes('BadDeviceToken'))) {
            console.info('[mobile-bridge push] APNs token unregistered, dropping', { status })
            resolve('invalid-token')
            return
          }
          console.error('[mobile-bridge push] APNs delivery rejected', new Error('APNs send failed with ' + status + ': ' + text))
          resolve('failed')
        })
        stream.end(JSON.stringify({ aps: { alert: { title: copy.title, body: copy.body }, sound: 'default' }, kind: request.kind }))
      })
    } catch (error) {
      console.error('[mobile-bridge push] APNs delivery failed', error)
      return 'failed'
    }
  }
}

/** Push Kit AGC fields the sender needs; agconnect-services.json stays deployment-side. */
export interface PushKitConfig {
  clientId: string
  clientSecret: string
  /** AGC app id addressing the messages:send route; 真机可达性待实测（设计 §5.3）. */
  appId: string
}

const PUSHKIT_TOKEN_URL = 'https://oauth-login.cloud.huawei.com/oauth2/v3/token'
const PUSHKIT_SEND_BASE = 'https://push-api.cloud.huawei.com/v1/'

/**
 * Huawei Push Kit REST sender: AGC client_credentials → OAuth token →
 * messages:send. Gateway code `80300007` (token invalid) maps to
 * `invalid-token`; the click action opens the shell's launcher activity
 * （点击行为待真机实测，设计 §5.3）.
 */
export class PushKitPushProvider implements PushDeliveryProvider {
  private readonly tokens: TokenCache

  constructor(private readonly config: PushKitConfig) {
    this.tokens = new TokenCache(async () => {
      const response = await fetch(PUSHKIT_TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=client_credentials&client_id=' + encodeURIComponent(this.config.clientId) + '&client_secret=' + encodeURIComponent(this.config.clientSecret),
        signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
      })
      if (!response.ok) throw new Error('Push Kit OAuth failed with ' + response.status + ': ' + await response.text())
      const body = await response.json() as { access_token: string; expires_in: number }
      return { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 }
    })
  }

  async deliver(request: PushDeliveryRequest): Promise<PushDeliveryOutcome> {
    const copy = notifiableCopy(request.kind)
    if (copy === undefined) return 'failed'
    try {
      const accessToken = await this.tokens.get()
      const response = await fetch(PUSHKIT_SEND_BASE + this.config.appId + '/messages:send', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + accessToken, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: [request.token],
            notification: { title: copy.title, body: copy.body },
            // 点按经 want.parameters 把闭集 kind 带回壳（待真机实测）。
            data: JSON.stringify({ kind: request.kind }),
            android: {
              notification: { title: copy.title, body: copy.body, click_action: { type: 1 } },
            },
          },
        }),
        signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
      })
      const text = await response.text()
      if (!response.ok) {
        console.error('[mobile-bridge push] Push Kit delivery rejected', new Error('Push Kit send failed with ' + response.status + ': ' + text))
        return 'failed'
      }
      const body = JSON.parse(text) as { code?: string; msg?: string }
      if (body.code === '80000000') return 'accepted'
      if (body.code === '80300007') {
        console.info('[mobile-bridge push] Push Kit token invalid, dropping', { code: body.code })
        return 'invalid-token'
      }
      console.error('[mobile-bridge push] Push Kit delivery rejected', new Error('Push Kit send answered ' + String(body.code) + ': ' + String(body.msg)))
      return 'failed'
    } catch (error) {
      console.error('[mobile-bridge push] Push Kit delivery failed', error)
      return 'failed'
    }
  }
}

/**
 * Build the enabled push providers from deployment environment variables,
 * following the SMTP/WeChat pattern: an absent group stays disabled and is
 * announced; a present but malformed configuration fails loud at startup.
 * @param env - process environment carrying the provider configuration paths.
 * @returns providers keyed by the closed platform set; absent platforms are missing.
 */
export function pushProvidersFromEnv(env: NodeJS.ProcessEnv = process.env): Partial<Record<PushPlatform, PushDeliveryProvider>> {
  const providers: Partial<Record<PushPlatform, PushDeliveryProvider>> = {}

  const fcmPath = (env.MOBILE_BRIDGE_FCM_SERVICE_ACCOUNT ?? '').trim()
  if (fcmPath !== '') {
    const account = JSON.parse(readFileSync(fcmPath, 'utf8')) as { project_id?: unknown; client_email?: unknown; private_key?: unknown }
    if (typeof account.project_id !== 'string' || typeof account.client_email !== 'string' || typeof account.private_key !== 'string') {
      throw new Error('MOBILE_BRIDGE_FCM_SERVICE_ACCOUNT must name a service-account JSON with project_id, client_email, private_key')
    }
    providers.fcm = new FcmPushProvider({ projectId: account.project_id, clientEmail: account.client_email, privateKey: account.private_key })
  } else {
    console.log('[mobile-bridge] FCM push disabled (no MOBILE_BRIDGE_FCM_SERVICE_ACCOUNT)')
  }

  const apnsP8 = (env.MOBILE_BRIDGE_APNS_P8 ?? '').trim()
  if (apnsP8 !== '') {
    const keyId = (env.MOBILE_BRIDGE_APNS_KEY_ID ?? '').trim()
    const teamId = (env.MOBILE_BRIDGE_APNS_TEAM_ID ?? '').trim()
    const topic = (env.MOBILE_BRIDGE_APNS_TOPIC ?? '').trim()
    if (keyId === '' || teamId === '' || topic === '') throw new Error('APNs push needs MOBILE_BRIDGE_APNS_KEY_ID, MOBILE_BRIDGE_APNS_TEAM_ID, and MOBILE_BRIDGE_APNS_TOPIC beside MOBILE_BRIDGE_APNS_P8')
    providers.apns = new ApnsPushProvider({
      privateKey: readFileSync(apnsP8, 'utf8'),
      keyId,
      teamId,
      topic,
      sandbox: (env.MOBILE_BRIDGE_APNS_SANDBOX ?? '').trim() === '1',
    })
  } else {
    console.log('[mobile-bridge] APNs push disabled (no MOBILE_BRIDGE_APNS_P8)')
  }

  const agcPath = (env.MOBILE_BRIDGE_PUSHKIT_AGC ?? '').trim()
  if (agcPath !== '') {
    const agc = JSON.parse(readFileSync(agcPath, 'utf8')) as { client?: { client_id?: unknown; client_secret?: unknown; app_id?: unknown } }
    const clientId = agc.client?.client_id
    const clientSecret = agc.client?.client_secret
    const appId = agc.client?.app_id
    if (typeof clientId !== 'string' || typeof clientSecret !== 'string' || typeof appId !== 'string') {
      throw new Error('MOBILE_BRIDGE_PUSHKIT_AGC must name an agconnect-services.json with client.client_id, client.client_secret, client.app_id')
    }
    providers['push-kit'] = new PushKitPushProvider({ clientId, clientSecret, appId })
  } else {
    console.log('[mobile-bridge] Push Kit push disabled (no MOBILE_BRIDGE_PUSHKIT_AGC)')
  }

  return providers
}
