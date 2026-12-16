/** Wanxiang (DataOps) connection configuration and Desktop startup decisions. */

/** Credential reference shared with the Host's dataops-managed plugin and team data plugins. */
export const DATAOPS_CREDENTIAL_REF = 'DATAOPS_ACCESS_TOKEN'

/** Validated API and browser origins for one Wanxiang deployment. */
export interface WanxiangConnectionConfig {
  /** DataOps API origin the Host calls server-side. */
  readonly baseUrl: string
  /** Browser-facing portal origin used for in-window login, portal home, and DataOps pages. */
  readonly webBaseUrl: string
}

/** Connection state reported by the Host's dataops-managed plugin. */
export interface WanxiangConnectionView {
  /** Deployment mode selected by the Host plugin. */
  readonly mode: 'managed' | 'standalone'
  /** DataOps API origin. */
  readonly baseUrl: string
  /** Effective browser-facing portal origin. */
  readonly webBaseUrl: string
  /** Whether a stored DataOps credential is present. */
  readonly connected: boolean
  /** Last observed credential state. */
  readonly state: 'unknown' | 'valid' | 'expired'
}

/** Authentication facts that choose the Desktop startup destination. */
export interface DesktopStartInput {
  /** Configured Wanxiang connection; absent keeps the stock DeepSeek welcome flow. */
  readonly wanxiang: WanxiangConnectionConfig | undefined
  /** Host-reported Wanxiang state; undefined when the Host connection route is unavailable. */
  readonly connection: WanxiangConnectionView | undefined
  /** Whether the shared DataOps credential is stored when the Host route is unavailable. */
  readonly dataopsCredentialConfigured?: boolean | undefined
  /** Existing DeepSeek account and API-key facts. */
  readonly welcome: { readonly loggedIn: boolean; readonly hasApiKey: boolean }
}

/** Startup destination chosen before the first window becomes visible. */
export type DesktopStartDecision = 'workspace' | 'wanxiang-login' | 'welcome'

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Validate and normalize one HTTP(S) origin.
 * @param value - candidate URL string.
 * @param field - configuration field name for the error message.
 * @returns the normalized origin.
 */
export function parseWanxiangOrigin(value: unknown, field: string): string {
  if (typeof value !== 'string' || !URL.canParse(value.trim())) {
    throw new Error(`desktop Wanxiang: ${field} must be an absolute HTTP(S) origin`)
  }
  const url = new URL(value.trim())
  if (!['http:', 'https:'].includes(url.protocol) || url.username !== '' || url.password !== ''
    || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new Error(`desktop Wanxiang: ${field} must be an HTTP(S) origin without path, query, credentials, or fragment`)
  }
  return url.origin
}

/**
 * Parse the builder-supplied Wanxiang configuration.
 * @param value - manifest or environment value `{ baseUrl, webBaseUrl? }`.
 * @param source - configuration source name for diagnostics.
 * @returns normalized origins, or undefined when unset.
 */
export function parseWanxiangConnectionConfig(value: unknown, source: string): WanxiangConnectionConfig | undefined {
  if (value === undefined || value === null) return undefined
  if (!record(value)) throw new Error(`desktop Wanxiang: ${source} must be an object with baseUrl and optional webBaseUrl`)
  if (value.baseUrl === undefined) throw new Error(`desktop Wanxiang: ${source}.baseUrl is required`)
  const baseUrl = parseWanxiangOrigin(value.baseUrl, `${source}.baseUrl`)
  const webBaseUrl = value.webBaseUrl === undefined || value.webBaseUrl === ''
    ? baseUrl
    : parseWanxiangOrigin(value.webBaseUrl, `${source}.webBaseUrl`)
  return { baseUrl, webBaseUrl }
}

/**
 * Resolve the packaged manifest field, or the development environment override.
 * @param manifest - packaged manifest object.
 * @param env - process environment.
 * @param packaged - whether the application is packaged.
 * @returns normalized connectivity origins, or undefined when the build is not a Wanxiang desktop edition.
 */
export function resolveWanxiangConnectionConfig(
  manifest: unknown, env: NodeJS.ProcessEnv, packaged: boolean,
): WanxiangConnectionConfig | undefined {
  if (record(manifest) && 'dshDesktopWanxiang' in manifest) {
    return parseWanxiangConnectionConfig(manifest.dshDesktopWanxiang, 'dshDesktopWanxiang')
  }
  if (packaged) return undefined
  const base = env.DSH_DESKTOP_WANXIANG_URL?.trim()
  if (base === undefined || base === '') return undefined
  return parseWanxiangConnectionConfig({
    baseUrl: base,
    ...(env.DSH_DESKTOP_WANXIANG_WEB_URL === undefined ? {} : { webBaseUrl: env.DSH_DESKTOP_WANXIANG_WEB_URL }),
  }, 'DSH_DESKTOP_WANXIANG_URL')
}

/**
 * Validate the Host connection route response.
 * @param value - parsed JSON response.
 * @returns normalized connection state.
 */
export function parseWanxiangConnectionView(value: unknown): WanxiangConnectionView {
  if (!record(value) || (value.mode !== 'managed' && value.mode !== 'standalone')
    || typeof value.connected !== 'boolean'
    || (value.state !== 'unknown' && value.state !== 'valid' && value.state !== 'expired')) {
    throw new Error('desktop Wanxiang: invalid connection response')
  }
  return {
    mode: value.mode,
    baseUrl: parseWanxiangOrigin(value.baseUrl, 'connection.baseUrl'),
    webBaseUrl: parseWanxiangOrigin(value.webBaseUrl, 'connection.webBaseUrl'),
    connected: value.connected,
    state: value.state,
  }
}

/**
 * Whether an HTTP(S) URL belongs to the configured Wanxiang deployment.
 * @param url - navigation destination.
 * @param config - configured Wanxiang origins.
 * @returns true when the destination origin is the API or portal origin.
 */
export function isWanxiangUrl(url: URL, config: WanxiangConnectionConfig): boolean {
  if (!['http:', 'https:'].includes(url.protocol) || url.username !== '' || url.password !== '') return false
  return url.origin === new URL(config.baseUrl).origin || url.origin === new URL(config.webBaseUrl).origin
}

/**
 * Whether a URL is the Host loopback OAuth callback.
 * @param url - navigation destination.
 * @param hostUrl - running Desktop Host URL.
 * @returns true only for the callback path on the Host origin.
 */
export function isWanxiangCallbackUrl(url: URL, hostUrl: string | undefined): boolean {
  if (hostUrl === undefined || !URL.canParse(hostUrl)) return false
  if (!['http:', 'https:'].includes(url.protocol) || url.username !== '' || url.password !== '') return false
  return url.origin === new URL(hostUrl).origin && url.pathname === '/integrations/dataops/callback'
}

/**
 * Decide which startup surface the Desktop shell shows.
 * @param input - Wanxiang and authentication facts.
 * @returns `wanxiang-login` only when a configured Wanxiang deployment has no usable credential.
 */
export function decideDesktopStart(input: DesktopStartInput): DesktopStartDecision {
  if (input.wanxiang === undefined) {
    return input.welcome.loggedIn || input.welcome.hasApiKey ? 'workspace' : 'welcome'
  }
  if (input.connection !== undefined) {
    return input.connection.connected && input.connection.state !== 'expired' ? 'workspace' : 'wanxiang-login'
  }
  return input.dataopsCredentialConfigured === true ? 'workspace' : 'wanxiang-login'
}
