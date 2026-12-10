/**
 * Native push registration and the relay-side delivery interface. The bridge
 * page posts a device's platform token to the relay; the relay hands each
 * push hint to a platform delivery provider. Implementations (FCM HTTP v1,
 * APNs p8, Push Kit REST) live in the bridge server, not in this contract.
 * @module @sparkelf/dsh-mobile-shell-contract/push-delivery
 */

import type { PushEventKind } from './protocol.ts'

/** The three native push platforms, closed for this protocol version. */
export const PUSH_PLATFORMS = ['fcm', 'apns', 'push-kit'] as const

/** One native push platform a paired device registers through. */
export type PushPlatform = (typeof PUSH_PLATFORMS)[number]

/** Relay route that accepts a device push token, authenticated by the device session. */
export const PUSH_REGISTER_PATH = '/bridge/api/push/register'

/**
 * Registration body posted by the bridge page: exactly the platform and its
 * device token. Revoking the device invalidates the stored token through the
 * existing device-revocation owner; no second revocation path exists.
 */
export interface PushRegistration {
  platform: PushPlatform
  token: string
}

/** Longest accepted device token; platform tokens are well below this bound. */
export const PUSH_TOKEN_MAX_LENGTH = 2048

/**
 * Validate one push registration at the relay's wire boundary.
 * @param value - parsed JSON request body.
 * @returns the registration with exactly its platform and token fields.
 * @throws when the object carries extra fields, an unknown platform, or a
 * token that is empty or longer than {@link PUSH_TOKEN_MAX_LENGTH}.
 */
export function parsePushRegistration(value: unknown): PushRegistration {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('push registration must be an object')
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 2 || !keys.includes('platform') || !keys.includes('token')) throw new Error('push registration must carry exactly platform and token')
  const platform = record.platform
  if (typeof platform !== 'string' || !(PUSH_PLATFORMS as readonly string[]).includes(platform)) throw new Error('push registration platform is not a known platform')
  const token = record.token
  if (typeof token !== 'string' || token === '' || token.length > PUSH_TOKEN_MAX_LENGTH) throw new Error('push registration token must be a non-empty string within the length bound')
  return { platform: platform as PushPlatform, token }
}

/**
 * One delivery the relay asks a platform provider to perform. It carries only
 * routing material and the event kind — never a session id, title, or content.
 */
export interface PushDeliveryRequest {
  platform: PushPlatform
  token: string
  kind: PushEventKind
}

/**
 * Delivery result reported by a platform provider. `invalid-token` tells the
 * relay to drop the stored token through the device-revocation owner;
 * `failed` covers gateway rejections and transport errors the provider logs.
 */
export type PushDeliveryOutcome = 'accepted' | 'invalid-token' | 'failed'

/**
 * Relay-side seam implemented by the FCM HTTP v1, APNs p8, and Push Kit REST
 * senders. A provider maps gateway rejections to outcomes instead of throwing;
 * unexpected errors propagate to the relay's frame logging.
 */
export interface PushDeliveryProvider {
  /**
   * Deliver one kind-only notification to one device token.
   * @param request - platform, token, and event kind; no session content.
   * @returns the platform outcome once the gateway answers.
   */
  deliver(request: PushDeliveryRequest): Promise<PushDeliveryOutcome>
}
