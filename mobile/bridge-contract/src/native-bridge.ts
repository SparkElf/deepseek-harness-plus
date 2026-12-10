/**
 * The window.dshNative JSON message contract shared by the three native
 * shells and the bridge phone page. Each platform adapter (GeckoView
 * WebExtension port, WKScriptMessageHandler, ArkWeb javaScriptProxy)
 * transports these messages unchanged; the contract itself has one owner.
 * @module @sparkelf/dsh-mobile-shell-contract/native-bridge
 */

import { bridgeProtocolVersion, readPushHint, type BridgePushHint } from './protocol.ts'
import type { PushRegistration } from './push-delivery.ts'

/** Port methods, closed for this protocol version; a version bump adds members. */
export const NATIVE_BRIDGE_METHODS = [
  'app.getInfo',
  'push.register',
  'cert.available',
  'cert.signChallenge',
  'cert.login',
  'biometric.status',
  'biometric.unlock',
] as const

/** One request method on the native bridge. */
export type NativeBridgeMethod = (typeof NATIVE_BRIDGE_METHODS)[number]

/** Wire error codes; `protocol-mismatch` is a shell-local verdict, never a wire code. */
export const NATIVE_BRIDGE_ERROR_CODES = ['unsupported', 'invalid-params', 'denied', 'internal'] as const

/**
 * Failure classification: `unsupported` = optional port not registered (the
 * public build registers no cert port), `invalid-params` = malformed request
 * params, `denied` = the user refused a biometric or certificate prompt,
 * `internal` = any other native failure.
 */
export type NativeBridgeErrorCode = (typeof NATIVE_BRIDGE_ERROR_CODES)[number]

/** Rejection value of `request`: a plain JSON object, not an Error instance. */
export interface NativeBridgeError {
  code: NativeBridgeErrorCode
  message: string
}

/** One page→native call; `params` is method-specific and optional. */
export interface NativeBridgeRequest {
  id: string
  method: NativeBridgeMethod
  params?: Record<string, unknown>
}

/** Successful native→page answer; `result` fields are method-specific. */
export interface NativeBridgeSuccess {
  id: string
  result: unknown
}

/** Failed native→page answer. */
export interface NativeBridgeFailure {
  id: string
  error: NativeBridgeError
}

/** One native→page answer: exactly one of result or error. */
export type NativeBridgeResponse = NativeBridgeSuccess | NativeBridgeFailure

/**
 * Native→page event names. `network.state` is an additive version-1 event:
 * shells without a native network detector simply never emit it, and pages
 * treat its absence as the default Wi-Fi heartbeat tier.
 */
export const NATIVE_BRIDGE_EVENT_NAMES = ['push.event', 'network.state'] as const

/** One native→page event name. */
export type NativeBridgeEventName = (typeof NATIVE_BRIDGE_EVENT_NAMES)[number]

/**
 * One native→page event. The push tap payload is the closed kind-only hint:
 * the notification announces the event class, and details are fetched through
 * the E2EE tunnel after the tap.
 */
export type NativeBridgeEvent = {
  [E in NativeBridgeEventName]: { event: E; payload: NativeBridgeEventPayloads[E] }
}[NativeBridgeEventName]

/** Network reachability classes the shell's native detector reports. */
export const NETWORK_STATE_TYPES = ['wifi', 'cellular', 'offline'] as const

/** One native network reachability class. */
export type NetworkStateType = (typeof NETWORK_STATE_TYPES)[number]

/**
 * Answer of the `network.state` event: exactly one `type` field. The shell's
 * native detector (ConnectivityManager / NWPathMonitor / connection API) is
 * the sole owner of this classification; pages never sniff the UA or read
 * Chromium-only navigator.connection.
 */
export interface NetworkState {
  type: NetworkStateType
}

/** Payload per native→page event name. */
export interface NativeBridgeEventPayloads {
  'push.event': BridgePushHint
  'network.state': NetworkState
}

/** The three shell platforms. */
export type ShellPlatform = 'android' | 'ios' | 'harmony'

/** Handshake answer of `app.getInfo`; the shell version and edition are deployment facts. */
export interface AppInfo {
  platform: ShellPlatform
  shellVersion: string
  bridgeProtocolVersion: number
  edition: string
}

/** Answer of `cert.available`; the public build never registers the cert port. */
export interface CertAvailability {
  available: boolean
}

/** Answer of `cert.signChallenge`: the base64 signature over the relay challenge. */
export interface CertSignature {
  signature: string
}

/** Answer of `cert.login`: the opaque payload for the relay's `cert` external login verifier. */
export interface CertLoginPayload {
  payload: Record<string, unknown>
}

/** Answer of `biometric.status` (P1 port). */
export interface BiometricStatus {
  available: boolean
  enrolled: boolean
}

/** Answer of `biometric.unlock` (P1 port); refusal arrives as a `denied` error. */
export interface BiometricUnlock {
  unlocked: boolean
}

/** Required result fields per method; implementations may add fields (police extensions). */
export interface NativeBridgeResults {
  'app.getInfo': AppInfo
  'push.register': PushRegistration
  'cert.available': CertAvailability
  'cert.signChallenge': CertSignature
  'cert.login': CertLoginPayload
  'biometric.status': BiometricStatus
  'biometric.unlock': BiometricUnlock
}

/**
 * The page-side consumption surface installed by each platform adapter as
 * `window.dshNative`. `request` resolves with the method's result fields and
 * rejects with a {@link NativeBridgeError}; `on` returns an unsubscribe function.
 */
export interface DshNativeBridge {
  /** Protocol version the adapter implements; equals {@link bridgeProtocolVersion}. */
  readonly protocolVersion: number
  /**
   * Call one native port method.
   * @param method - the port method to invoke.
   * @param params - method-specific params, when the method takes any.
   * @returns the method's result fields; rejects with a {@link NativeBridgeError}.
   */
  request<M extends NativeBridgeMethod>(method: M, params?: Record<string, unknown>): Promise<NativeBridgeResults[M]>
  /**
   * Subscribe to one native event.
   * @param event - the event name.
   * @param listener - receives the event payload.
   * @returns a function that removes the subscription.
   */
  on<E extends NativeBridgeEventName>(event: E, listener: (payload: NativeBridgeEventPayloads[E]) => void): () => void
}

/** Longest accepted request/response correlation id. */
export const NATIVE_BRIDGE_ID_MAX_LENGTH = 128
/** Longest accepted error message. */
export const NATIVE_BRIDGE_MESSAGE_MAX_LENGTH = 1024

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readId(value: unknown): string {
  if (typeof value !== 'string' || value === '' || value.length > NATIVE_BRIDGE_ID_MAX_LENGTH) throw new Error('native bridge id must be a non-empty string within the length bound')
  return value
}

/**
 * Validate one page→native request at the wire boundary. Extra fields are
 * tolerated; the method set is closed for this protocol version.
 * @param value - parsed JSON message.
 * @returns the request with its id, method, and optional params.
 * @throws when the id, method, or params field is malformed.
 */
export function parseNativeBridgeRequest(value: unknown): NativeBridgeRequest {
  if (!isRecord(value)) throw new Error('native bridge request must be an object')
  const id = readId(value.id)
  const method = value.method
  if (typeof method !== 'string' || !(NATIVE_BRIDGE_METHODS as readonly string[]).includes(method)) throw new Error('native bridge method is not a known method')
  if (value.params !== undefined && !isRecord(value.params)) throw new Error('native bridge params must be an object')
  return { id, method: method as NativeBridgeMethod, ...(value.params === undefined ? {} : { params: value.params }) }
}

/**
 * Validate one native→page response at the wire boundary: exactly one of
 * result or error, with a closed error-code set.
 * @param value - parsed JSON message.
 * @returns the success or failure response.
 * @throws when both or neither answer field is present, or a field is malformed.
 */
export function parseNativeBridgeResponse(value: unknown): NativeBridgeResponse {
  if (!isRecord(value)) throw new Error('native bridge response must be an object')
  const id = readId(value.id)
  const hasResult = 'result' in value
  const hasError = 'error' in value
  if (hasResult === hasError) throw new Error('native bridge response must carry exactly one of result or error')
  if (hasResult) return { id, result: value.result }
  const error = value.error
  if (!isRecord(error)) throw new Error('native bridge error must be an object')
  const code = error.code
  if (typeof code !== 'string' || !(NATIVE_BRIDGE_ERROR_CODES as readonly string[]).includes(code)) throw new Error('native bridge error code is not a known code')
  const message = error.message
  if (typeof message !== 'string' || message.length > NATIVE_BRIDGE_MESSAGE_MAX_LENGTH) throw new Error('native bridge error message must be a string within the length bound')
  return { id, error: { code: code as NativeBridgeErrorCode, message } }
}

/**
 * Validate one native→page event: the push tap payload is the closed
 * kind-only hint, the network state payload is the closed `type` field.
 * @param value - parsed JSON message.
 * @returns the event with its validated payload.
 * @throws when the event name is unknown or the payload carries extra fields.
 */
export function parseNativeBridgeEvent(value: unknown): NativeBridgeEvent {
  if (!isRecord(value)) throw new Error('native bridge event must be an object')
  const event = value.event
  if (typeof event !== 'string' || !(NATIVE_BRIDGE_EVENT_NAMES as readonly string[]).includes(event)) throw new Error('native bridge event is not a known event')
  if (event === 'push.event') return { event, payload: readPushHint(value.payload) }
  return { event: 'network.state', payload: readNetworkState(value.payload) }
}

/**
 * Validate one `network.state` payload at the wire boundary: exactly the
 * closed `type` field, nothing else.
 * @param value - parsed JSON carried as the event's `payload`.
 * @returns the network state with exactly its `type` field.
 * @throws when the value is not an object, carries any field besides `type`,
 * or names an unknown reachability class.
 */
export function readNetworkState(value: unknown): NetworkState {
  if (!isRecord(value)) throw new Error('network state must be an object')
  const keys = Object.keys(value)
  if (keys.length !== 1 || keys[0] !== 'type') throw new Error('network state must carry exactly the type field')
  const type = value.type
  if (typeof type !== 'string' || !(NETWORK_STATE_TYPES as readonly string[]).includes(type)) throw new Error('network state type is not a known reachability class')
  return { type: type as NetworkStateType }
}

/**
 * Validate the required `app.getInfo` result fields; extra fields are tolerated.
 * @param value - the result carried by a successful response.
 * @returns the handshake fields.
 * @throws when a required field is missing or malformed.
 */
export function parseAppInfo(value: unknown): AppInfo {
  if (!isRecord(value)) throw new Error('app info must be an object')
  const platform = value.platform
  if (platform !== 'android' && platform !== 'ios' && platform !== 'harmony') throw new Error('app info platform is not a known shell platform')
  const shellVersion = value.shellVersion
  if (typeof shellVersion !== 'string' || shellVersion === '') throw new Error('app info shellVersion must be a non-empty string')
  const version = value.bridgeProtocolVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new Error('app info bridgeProtocolVersion must be a positive integer')
  const edition = value.edition
  if (typeof edition !== 'string' || edition === '') throw new Error('app info edition must be a non-empty string')
  return { platform, shellVersion, bridgeProtocolVersion: version, edition }
}

/**
 * Read a usable native bridge from a global scope: the adapter must expose
 * `request` and `on` functions and implement exactly this protocol version.
 * @param value - the scope's `dshNative` member, possibly absent.
 * @returns the typed bridge, or undefined when absent or version-mismatched.
 */
export function readNativeBridge(value: unknown): DshNativeBridge | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.request !== 'function' || typeof value.on !== 'function') return undefined
  if (value.protocolVersion !== bridgeProtocolVersion) return undefined
  return value as unknown as DshNativeBridge
}
