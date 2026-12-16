/**
 * The standalone DataOps connector account as the official connector account
 * registry shows it. The plugin owns the DataOps OAuth lifecycle (PKCE pending
 * transaction, browser authorization, delegated-token exchange, userinfo, and
 * revocation) and the single DataOps JWT principal; the shared MCP manager owns
 * the DataOps MCP child transport through a credential-template bearer header.
 * This source maps that state to the registry's display and routes the page's
 * connect / sign-out / retry operations, so the Plugins and Connectors pages
 * drive the connector without a self-built settings card.
 */
import { createHash, randomBytes } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { CredentialRef } from '@deepseek-ai/dsh-credentials'
import type {
  ConnectorAccountButton, ConnectorAccountCopy, ConnectorAccountDisplay, ConnectorAccountSource,
  ConnectorAccountView, ConnectorOperationId, ConnectorOperationResult,
} from '@deepseek-ai/dsh-client-ui-connector-account/types'
import type {} from '@deepseek-ai/dsh-mcp-manager'
import type { McpManagedServerView } from '@deepseek-ai/dsh-mcp-manager/types'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'

/** The page operations: authorize DataOps, sign out of it, and restart its MCP server. */
export type DataOpsAccountKind = 'connect' | 'sign-out' | 'retry'

/** The phases of a connect operation that has not finished. */
export type DataOpsAccountPhase = 'waiting-browser' | 'exchanging'

/** The DataOps account state the source last published. */
export interface DataOpsAccountState {
  /** Whether the delegated access credential is stored and whether its source is writable. */
  readonly credential: { readonly configured: boolean; readonly writable: boolean }
  /** Whether signing out rotates the connection target (a writable standalone target). */
  readonly targetWritable: boolean
  /** The DataOps userinfo identity, or null when no grant exists or userinfo rejected it. */
  readonly account: DataOpsIdentity | null
  /** The managed MCP server view, absent until the manager lists it. */
  readonly server: McpManagedServerView | undefined
}

/** One DataOps userinfo identity. */
export interface DataOpsIdentity {
  readonly username: string
  readonly displayName: string
  readonly email: string
}

/** The complete account view: the state, a running operation, and the latest finished operation. */
export type DataOpsAccountView = ConnectorAccountView<DataOpsAccountState, DataOpsAccountKind, DataOpsAccountPhase>

const CLIENT_ID = 'deepseek-harness-plus'
const SCOPE = 'openid dataops.mcp'
const PENDING_TTL_MS = 10 * 60 * 1000
const TARGET_REF_PATTERN = /^[A-Za-z0-9_-]{32,128}$/u

interface PendingAuthorization {
  readonly verifier: string
  readonly redirectUri: string
  readonly createdAt: number
}

interface TokenResponse {
  readonly access_token: string
  readonly token_type: 'Bearer'
  readonly expires_in: number
  readonly scope: typeof SCOPE
}

/** Options the plugin passes to the account source. */
export interface DataOpsAccountOptions {
  /** The MCP server name registered with the manager. */
  readonly serverName: string
  /** The delegated access credential reference. */
  readonly accessRef: CredentialRef
  /** The connection target credential reference. */
  readonly targetRefKey: CredentialRef
  /** Whether the target source is writable (sign-out rotates it). */
  readonly targetWritable: boolean
  /** Unified DataOps browser and API origin. */
  readonly baseUrl: string
  /** Explicit DSH browser origin for non-loopback deployments; otherwise the web server's own origin. */
  readonly callbackOrigin?: string
  /** The callback path the DataOps authorize redirect targets. */
  readonly callbackPath: string
}

function operationId(id: string): ConnectorOperationId {
  return brandString<ConnectorOperationId>(id)
}

function parseTargetRef(value: string): string {
  if (!TARGET_REF_PATTERN.test(value)) {
    throw new Error('dataops-integration: target credential must contain a 32-128 character base64url identifier')
  }
  return value
}

function parseTokenResponse(value: unknown): TokenResponse {
  if (!value || typeof value !== 'object') throw new Error('DataOps token endpoint returned an invalid response')
  const record = value as Record<string, unknown>
  if (typeof record.access_token !== 'string' || record.access_token.length === 0
    || record.token_type !== 'Bearer'
    || typeof record.expires_in !== 'number' || !Number.isInteger(record.expires_in) || record.expires_in <= 0
    || record.scope !== SCOPE) {
    throw new Error('DataOps token endpoint returned an invalid response')
  }
  return record as unknown as TokenResponse
}

function parseIdentity(value: unknown): DataOpsIdentity {
  if (!value || typeof value !== 'object') throw new Error('DataOps userinfo endpoint returned an invalid response')
  const record = value as Record<string, unknown>
  if (typeof record.preferred_username !== 'string' || typeof record.name !== 'string' || typeof record.email !== 'string') {
    throw new Error('DataOps userinfo endpoint returned an invalid response')
  }
  return { username: record.preferred_username, displayName: record.name, email: record.email }
}

/**
 * Reads the DataOps account from the credential provider, userinfo, and the MCP
 * manager, and runs the page's operations. One instance owns the pending PKCE
 * transactions and the operation lifecycle for the plugin's lifetime.
 */
export class DataOpsAccount implements ConnectorAccountSource<DataOpsAccountView> {
  private state: DataOpsAccountState
  private readonly pending = new Map<string, PendingAuthorization>()
  private active: { readonly id: ConnectorOperationId; readonly kind: DataOpsAccountKind; readonly phase: DataOpsAccountPhase; readonly authorizationUrl?: string } | undefined
  private finished: ConnectorOperationResult<DataOpsAccountKind> | undefined
  private readonly listeners = new Set<() => void>()
  private checking = false
  private targetRef: string

  /**
   * @param ctx - the Host context carrying credentials, the MCP manager, and the web server.
   * @param options - the server name, credential references, DataOps origin, and callback origin.
   * @param initialTarget - the resolved connection target identifier.
   */
  constructor(private readonly ctx: Context, private readonly options: DataOpsAccountOptions, initialTarget: string) {
    this.targetRef = parseTargetRef(initialTarget)
    this.state = {
      credential: { configured: false, writable: true },
      targetWritable: options.targetWritable,
      account: null,
      server: undefined,
    }
  }

  /** @returns the last published state with a running operation and the latest finished operation. */
  snapshot(): DataOpsAccountView {
    return {
      account: this.state,
      ...this.active === undefined ? {} : {
        operation: {
          id: this.active.id,
          kind: this.active.kind,
          phase: this.active.phase,
          cancellable: this.active.phase === 'waiting-browser',
          ...this.active.authorizationUrl === undefined ? {} : { authorizationUrl: this.active.authorizationUrl },
        },
      },
      ...this.finished === undefined ? {} : { result: this.finished },
    }
  }

  /**
   * @param listener - called after each published change.
   * @returns a disposer that stops the calls and the manager status subscription.
   */
  observe(listener: () => void): () => void {
    this.listeners.add(listener)
    const stop = this.ctx.on('mcp-manager/status', (name) => {
      if (name === this.options.serverName) this.scheduleRefresh()
    })
    return () => {
      this.listeners.delete(listener)
      stop()
    }
  }

  /** Start a state read unless an operation runs; the registry calls this for each new page stream. */
  refresh(): void {
    this.scheduleRefresh()
  }

  /**
   * Start one page operation.
   * @param kind - connect creates a PKCE transaction and returns its authorization page; sign-out revokes and
   *   clears the grant; retry restarts the managed MCP server.
   * @returns the operation identity.
   */
  async start(kind: DataOpsAccountKind): Promise<ConnectorOperationId> {
    if (this.active !== undefined) throw new Error('dataops-integration: an operation is already running')
    switch (kind) {
      case 'connect': {
        const id = operationId(randomBytes(16).toString('base64url'))
        const authorizationUrl = this.beginAuthorization()
        this.finished = undefined
        this.active = { id, kind, phase: 'waiting-browser', authorizationUrl }
        this.notify()
        return id
      }
      case 'sign-out': {
        const id = operationId(randomBytes(16).toString('base64url'))
        await this.signOut()
        this.finished = { id, kind, outcome: 'succeeded' }
        this.notify()
        await this.readState()
        return id
      }
      case 'retry': {
        const id = operationId(randomBytes(16).toString('base64url'))
        await this.ctx.mcpManager.restart(this.options.serverName)
        this.finished = { id, kind, outcome: 'succeeded' }
        this.notify()
        return id
      }
    }
  }

  /**
   * Cancel the named connect operation while it waits for the browser.
   * @param id - the operation to cancel; a finished or non-cancellable one is ignored.
   */
  async cancel(id: ConnectorOperationId): Promise<void> {
    if (this.active?.id !== id || this.active.phase !== 'waiting-browser') return
    this.pending.clear()
    this.active = undefined
    this.finished = { id, kind: 'connect', outcome: 'cancelled' }
    this.notify()
  }

  /**
   * Complete the connect operation the OAuth callback returned for. The plugin's callback route exchanges the
   * code and stores the credential first; this settles the operation and republishes the account.
   * @param stateValue - the PKCE state the callback carried.
   * @param outcome - whether the authorization succeeded, was cancelled, or failed.
   * @returns whether a pending transaction matched the state.
   */
  async settleAuthorization(stateValue: string, outcome: 'succeeded' | 'cancelled' | 'failed'): Promise<boolean> {
    const authorization = this.pending.get(stateValue)
    this.pending.delete(stateValue)
    if (authorization === undefined) return false
    const id = this.active?.id ?? operationId(randomBytes(16).toString('base64url'))
    this.active = undefined
    this.finished = { id, kind: 'connect', outcome }
    this.notify()
    await this.readState()
    return true
  }

  /**
   * Exchange the authorization code for a delegated token, verify it against userinfo, and store it. The shared
   * MCP manager mounts the DataOps child once the credential resolves.
   * @param stateValue - the PKCE state the callback carried.
   * @param code - the authorization code, or null when DataOps returned an error.
   * @param failed - whether DataOps returned an explicit authorization error.
   * @returns the outcome to report to the page.
   */
  async exchangeAuthorization(stateValue: string, code: string | null, failed: boolean): Promise<'succeeded' | 'cancelled' | 'failed'> {
    const authorization = this.pending.get(stateValue)
    if (authorization === undefined || Date.now() - authorization.createdAt > PENDING_TTL_MS) {
      this.pending.delete(stateValue)
      await this.settleAuthorization(stateValue, 'failed')
      return 'failed'
    }
    if (failed) {
      await this.settleAuthorization(stateValue, 'cancelled')
      return 'cancelled'
    }
    if (code === null || code === '') {
      await this.settleAuthorization(stateValue, 'failed')
      return 'failed'
    }
    this.active = this.active === undefined ? undefined : { ...this.active, phase: 'exchanging' }
    this.notify()
    try {
      const tokenResponse = await fetch(new URL('/api/auth/dsh/token', this.options.baseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: CLIENT_ID,
          redirect_uri: authorization.redirectUri,
          code_verifier: authorization.verifier,
        }),
      })
      if (!tokenResponse.ok) throw new Error(`DataOps token exchange failed with HTTP ${String(tokenResponse.status)}`)
      const token = parseTokenResponse(await tokenResponse.json())
      if (await this.fetchIdentity(token.access_token) === null) {
        throw new Error('DataOps access token was rejected by userinfo')
      }
      await this.ctx.credentials.set(this.options.accessRef, token.access_token)
      await this.settleAuthorization(stateValue, 'succeeded')
      return 'succeeded'
    } catch (error) {
      this.ctx.logger.warn('dataops-integration: authorization callback failed')
      this.ctx.logger.warn(error)
      await this.settleAuthorization(stateValue, 'failed')
      return 'failed'
    }
  }

  /** Drop pending transactions and stop observing; the plugin's disposal calls this. */
  dispose(): void {
    this.pending.clear()
    this.listeners.clear()
  }

  /** The DSH browser origin the OAuth callback returns to: an explicit config origin, else the web server's loopback bound port. */
  private resolveCallbackOrigin(): string {
    if (this.options.callbackOrigin !== undefined) return this.options.callbackOrigin
    return `http://${this.ctx.webServer.host}:${String(this.ctx.webServer.port)}`
  }

  /** Create one timed PKCE transaction and return the DataOps authorization page URL. */
  private beginAuthorization(): string {
    this.pending.clear()
    const stateValue = randomBytes(32).toString('base64url')
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url')
    const redirectUri = `${this.resolveCallbackOrigin()}${this.options.callbackPath}`
    this.pending.set(stateValue, { verifier, redirectUri, createdAt: Date.now() })
    const authorize = new URL('/api/auth/dsh/authorize', this.options.baseUrl)
    authorize.searchParams.set('client_id', CLIENT_ID)
    authorize.searchParams.set('target_ref', this.targetRef)
    authorize.searchParams.set('redirect_uri', redirectUri)
    authorize.searchParams.set('response_type', 'code')
    authorize.searchParams.set('state', stateValue)
    authorize.searchParams.set('code_challenge', challenge)
    authorize.searchParams.set('code_challenge_method', 'S256')
    authorize.searchParams.set('scope', SCOPE)
    authorize.searchParams.set('prompt', 'select_account')
    return authorize.toString()
  }

  /** Revoke the grant, unload the tools by clearing the credential, and rotate a writable standalone target. */
  private async signOut(): Promise<void> {
    const access = await this.ctx.credentials.resolve(this.options.accessRef)
    if (access !== undefined) {
      const response = await fetch(new URL('/api/auth/dsh/revoke', this.options.baseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: access.value }),
      })
      if (!response.ok) throw new Error(`DataOps token revocation failed with HTTP ${String(response.status)}`)
    }
    await this.ctx.credentials.unset(this.options.accessRef)
    if (this.options.targetWritable) {
      const nextTargetRef = randomBytes(32).toString('base64url')
      await this.ctx.credentials.set(this.options.targetRefKey, nextTargetRef)
      this.targetRef = parseTargetRef(nextTargetRef)
    }
    this.pending.clear()
  }

  /** Read userinfo; a 401/403 means the grant is no longer accepted. */
  private async fetchIdentity(accessToken: string): Promise<DataOpsIdentity | null> {
    const response = await fetch(new URL('/api/auth/dsh/userinfo', this.options.baseUrl), {
      headers: { authorization: `Bearer ${accessToken}` },
    })
    if (response.status === 401 || response.status === 403) return null
    if (!response.ok) throw new Error(`DataOps userinfo lookup failed with HTTP ${String(response.status)}`)
    return parseIdentity(await response.json())
  }

  /** Republish the credential, userinfo, and manager state; skipped while an operation runs or a read is in flight. */
  private scheduleRefresh(): void {
    if (this.active !== undefined || this.checking) return
    this.checking = true
    void this.readState().finally(() => {
      this.checking = false
      this.notify()
    })
  }

  /** Read the current account state from the credential provider, userinfo, and the manager. */
  private async readState(): Promise<void> {
    const info = await this.ctx.credentials.describe(this.options.accessRef)
    let account: DataOpsIdentity | null = null
    if (info.configured) {
      const resolved = await this.ctx.credentials.resolve(this.options.accessRef)
      if (resolved === undefined) throw new Error('Configured DataOps access credential could not be resolved')
      account = await this.fetchIdentity(resolved.value)
    }
    const server = this.ctx.mcpManager.list().find(view => view.name === this.options.serverName)
    this.state = {
      credential: { configured: info.configured, writable: info.writable },
      targetWritable: this.options.targetWritable,
      account,
      server,
    }
    this.notify()
  }

  private notify(): void {
    for (const listener of this.listeners) listener()
  }
}

const CONNECT = { kind: 'start', operation: 'connect' } as const
const CANCEL: ConnectorAccountButton = { label: { en: 'Cancel', zh: '取消' }, command: { kind: 'cancel' }, variant: 'ghost' }

function text(en: string, zh: string): LocalizedText {
  return { en, zh }
}

/**
 * Map the account view to the section display: a running authorization shows Open/Cancel, a connected account
 * shows Authorize again and Sign out, a missing or rejected grant shows Connect, and an administrator-managed
 * credential or a stopped server shows the matching unavailable state.
 * @param view - the account view.
 * @returns the section display.
 */
export function present(view: DataOpsAccountView): ConnectorAccountDisplay {
  const state = view.account
  const operation = view.operation
  if (operation !== undefined) {
    if (operation.phase === 'waiting-browser') {
      return {
        phase: 'connecting', status: text('Waiting for browser authorization', '等待浏览器授权'),
        badge: text('Connecting', '连接中'),
        detail: text('Complete authorization in the DataOps page that opened.', '在打开的 DataOps 页面中完成授权。'),
        buttons: [{ label: text('Open authorization page', '打开授权页面'), command: { kind: 'open' }, variant: 'primary' }, CANCEL],
        notes: [],
      }
    }
    return {
      phase: 'connecting', status: text('Completing authorization', '正在完成授权'),
      badge: text('Connecting', '连接中'), buttons: [], notes: [],
    }
  }

  const writable = state.credential.writable
  const server = state.server
  const connected = server?.status.state === 'connected' && state.account !== null
  if (connected) {
    const identity = state.account as DataOpsIdentity
    const signOut = text('Sign out', '退出')
    const buttons: ConnectorAccountButton[] = writable
      ? [
        { label: text('Authorize again', '重新授权'), command: CONNECT },
        {
          label: signOut, command: { kind: 'start', operation: 'sign-out' },
          confirm: {
            title: text('Sign out of DataOps?', '退出 DataOps？'),
            body: state.targetWritable
              ? text('This removes the DataOps account from this DSH. You can choose a different account next time.', '此 DataOps 账号将从当前 DSH 移除；下次连接时可以选择其他账号。')
              : text('This removes DataOps access from this DSH. Reconnecting uses the account assigned by your administrator.', '断开后，当前 DSH 将停止访问 DataOps；重新连接时仍使用管理员指定的账号。'),
            label: signOut,
          },
        },
      ]
      : []
    return {
      phase: 'connected', status: text('Connected', '已连接'), badge: text('Connected', '已连接'),
      detail: writable ? undefined : text('Managed by administrator', '由管理员管理'),
      buttons,
      notes: [{ text: `${identity.displayName || identity.username} (${identity.email || identity.username})` }],
    }
  }

  if (!writable) {
    return {
      phase: 'unavailable', status: text('Managed by administrator', '由管理员管理'),
      badge: text('Unavailable', '不可用'),
      detail: text('The DataOps credential is managed by your administrator.', 'DataOps 凭据由管理员管理。'),
      buttons: [], notes: [],
    }
  }

  if (state.credential.configured && state.account === null) {
    return {
      phase: 'disconnected', status: text('Authorization expired', '授权已失效'),
      badge: text('Reconnect', '需重连'),
      detail: text('DataOps no longer accepts the saved authorization. Connect again.', 'DataOps 不再接受已保存的授权，请重新连接。'),
      buttons: [{ label: text('Connect again', '重新连接'), command: CONNECT, variant: 'primary' }],
      connect: CONNECT, notes: [],
    }
  }

  if (!state.credential.configured) {
    return {
      phase: 'disconnected', status: text('Not connected', '未连接'), badge: text('Disconnected', '未连接'),
      detail: text('Connect a DataOps account to use its tools.', '连接 DataOps 账号以使用其工具。'),
      buttons: [{ label: text('Connect DataOps', '连接 DataOps'), command: CONNECT, variant: 'primary' }],
      connect: CONNECT, notes: [],
    }
  }

  // Credential configured and accepted, but the managed server is not connected yet.
  switch (server?.status.state) {
    case 'connecting':
    case 'reconnecting':
    case 'waiting-credentials':
      return {
        phase: 'connecting', status: text('Connecting', '正在连接'), badge: text('Connecting', '连接中'),
        buttons: [], notes: [],
      }
    case 'closed':
    case 'failed':
    case 'disabled':
      return {
        phase: 'unavailable', status: text('Unavailable', '不可用'), badge: text('Unavailable', '不可用'),
        detail: text('The DataOps MCP server is not running.', 'DataOps MCP 服务器未运行。'),
        buttons: [{ label: text('Retry', '重试'), command: { kind: 'start', operation: 'retry' } }],
        notes: [],
      }
    default:
      return { phase: 'checking', status: text('Checking', '正在检查'), buttons: [], notes: [] }
  }
}

/** The section's fixed text naming the Wanxiang connector. */
export const COPY: ConnectorAccountCopy = {
  title: text('Wanxiang', '万相'),
  hint: text('Authorization completes in a browser on the computer running DSH.', '授权在运行 DSH 的计算机上的浏览器中完成。'),
  activation: {
    title: text('Connect Wanxiang', '连接万相'),
    body: text('Connect a DataOps account to use Wanxiang tools in conversations.', '连接 DataOps 账号，在对话中使用万相工具。'),
    connect: text('Connect DataOps', '连接 DataOps'),
  },
}

/** The success notices the page reports for connect and sign-out. */
export const NOTICES = {
  connected: text('Wanxiang connected', '万相已连接'),
  signedOut: text('Signed out of Wanxiang', '已退出万相'),
} as const