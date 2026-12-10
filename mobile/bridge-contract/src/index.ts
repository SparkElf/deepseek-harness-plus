/**
 * Shared bridge contract for the DSH Plus mobile program: the window.dshNative
 * JSON message contract, the outer-envelope push metadata, the relay push
 * registration and delivery interface, and the legacy asset-root selection.
 * The three native shells, the bridge phone page, and the relay consume this
 * one package; the existing relay request/response frames stay owned by
 * @sparkelf/dsh-mobile-bridge.
 * @module @sparkelf/dsh-mobile-shell-contract
 */

export {
  bridgeProtocolVersion,
  PUSH_EVENT_KINDS,
  readPushHint,
  omitPushHint,
  readEnvelopeVersion,
  type PushEventKind,
  type BridgePushHint,
  type BridgeEnvelopeMeta,
} from './protocol.ts'
export {
  PUSH_PLATFORMS,
  PUSH_REGISTER_PATH,
  PUSH_TOKEN_MAX_LENGTH,
  parsePushRegistration,
  type PushPlatform,
  type PushRegistration,
  type PushDeliveryRequest,
  type PushDeliveryOutcome,
  type PushDeliveryProvider,
} from './push-delivery.ts'
export {
  NATIVE_BRIDGE_METHODS,
  NATIVE_BRIDGE_ERROR_CODES,
  NATIVE_BRIDGE_EVENT_NAMES,
  NETWORK_STATE_TYPES,
  NATIVE_BRIDGE_ID_MAX_LENGTH,
  NATIVE_BRIDGE_MESSAGE_MAX_LENGTH,
  parseNativeBridgeRequest,
  parseNativeBridgeResponse,
  parseNativeBridgeEvent,
  parseAppInfo,
  readNativeBridge,
  readNetworkState,
  type NativeBridgeMethod,
  type NativeBridgeErrorCode,
  type NativeBridgeError,
  type NativeBridgeRequest,
  type NativeBridgeSuccess,
  type NativeBridgeFailure,
  type NativeBridgeResponse,
  type NativeBridgeEventName,
  type NativeBridgeEvent,
  type NativeBridgeEventPayloads,
  type NetworkState,
  type NetworkStateType,
  type ShellPlatform,
  type AppInfo,
  type CertAvailability,
  type CertSignature,
  type CertLoginPayload,
  type BiometricStatus,
  type BiometricUnlock,
  type NativeBridgeResults,
  type DshNativeBridge,
} from './native-bridge.ts'
export {
  LEGACY_ASSET_ROOT,
  selectAssetRoot,
  probeModernFeatures,
  type AssetRoot,
  type FeatureProbeResult,
} from './asset-root.ts'
