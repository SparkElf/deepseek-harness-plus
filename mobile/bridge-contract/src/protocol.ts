/**
 * Outer-envelope protocol constants and the push metadata carried beside the
 * opaque E2EE blob on desktop→relay frames. The relay reads the push hint to
 * trigger a native push and strips it before blind-forwarding; the blob and
 * every other frame field pass through untouched.
 * @module @sparkelf/dsh-mobile-shell-contract/protocol
 */

/**
 * Wire version of the bridge outer envelope and the native shell handshake.
 * The shell compares it for exact equality against `app.getInfo`; a mismatch
 * means the shell or the desktop plugin must be upgraded before pairing.
 */
export const bridgeProtocolVersion = 1

/** The three push event kinds, closed for this protocol version. */
export const PUSH_EVENT_KINDS = ['approval-needed', 'turn-done', 'turn-failed'] as const

/** One desktop event class a native push may announce. */
export type PushEventKind = (typeof PUSH_EVENT_KINDS)[number]

/**
 * Outer push metadata: exactly one `kind` field, nothing else. The closed
 * single-field object is the zero-session-content guarantee — session ids,
 * titles, and message text never enter the push channel; any extra field is
 * rejected by {@link readPushHint}.
 */
export interface BridgePushHint {
  kind: PushEventKind
}

/**
 * Validate one outer push hint at the wire boundary.
 * @param value - parsed JSON carried as the frame's `push` field.
 * @returns the hint with exactly its `kind` field.
 * @throws when the value is not an object, carries any field besides `kind`,
 * or names an unknown event kind.
 */
export function readPushHint(value: unknown): BridgePushHint {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('push hint must be an object')
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 1 || keys[0] !== 'kind') throw new Error('push hint must carry exactly the kind field')
  const kind = record.kind
  if (typeof kind !== 'string' || !(PUSH_EVENT_KINDS as readonly string[]).includes(kind)) throw new Error('push hint kind is not a known event kind')
  return { kind: kind as PushEventKind }
}

/**
 * Copy one outbound frame without its push hint, preserving every other
 * field — including the opaque E2EE blob — so blind forwarding stays
 * byte-identical to the unextended protocol.
 * @param frame - the desktop→relay outer frame about to be forwarded.
 * @returns a shallow copy with the `push` field removed.
 */
export function omitPushHint<T extends object>(frame: T): Omit<T, 'push'> {
  const copy = { ...frame } as Record<string, unknown>
  delete copy.push
  return copy as Omit<T, 'push'>
}

/**
 * Additive outer-envelope metadata. Frames without these fields remain valid:
 * the relay forwards them exactly as before the push extension.
 */
export interface BridgeEnvelopeMeta {
  /** Envelope version; when present it must equal {@link bridgeProtocolVersion}. */
  v?: number
  /** Native push trigger, stripped by the relay before forwarding. */
  push?: BridgePushHint
}

/**
 * Read the optional envelope version at the wire boundary.
 * @param value - the frame's `v` field, possibly absent.
 * @returns the version, or undefined when the frame carries none.
 * @throws when the value is present but not a positive integer.
 */
export function readEnvelopeVersion(value: unknown): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) throw new Error('envelope version must be a positive integer')
  return value
}
