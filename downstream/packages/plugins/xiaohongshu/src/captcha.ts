/**
 * Xiaohongshu redcaptcha v2 rotation-captcha protocol helpers: DES-ECB field
 * encryption, challenge payloads, mouse-track synthesis, and a best-effort PNG
 * angle estimator. Kept free of plugin state so tools and tests can use it
 * directly.
 * @module @sparkelf/dsh-xiaohongshu/captcha
 */
import { inflateSync } from 'node:zlib'

/** Register endpoint that creates a redcaptcha challenge. */
export const RED_CAPTCHA_REGISTER_PATH = '/api/redcaptcha/v2/captcha/register'

/** Check endpoint that submits a rotation-captcha answer. */
export const RED_CAPTCHA_CHECK_PATH = '/api/redcaptcha/v2/captcha/check'

/** Captcha protocol version sent to both redcaptcha endpoints. */
export const RED_CAPTCHA_VERSION = '2.0.0'

/** Fixed secret id accepted by the web redcaptcha service. */
export const RED_CAPTCHA_SECRET_ID = '000'

/** Default verify business id when a challenge status is not 461/471. */
export const RED_CAPTCHA_VERIFY_BIZ = 471

/** Number of check attempts sent as `checkCount` (matches the public 2.0.0 sample). */
export const RED_CAPTCHA_CHECK_COUNT = 2

/** DES key that decrypts the `captchaInfo` field returned by register. */
export const CAPTCHA_INFO_KEY = '76a2171c'

/**
 * DES keys for the encrypted fields inside the check `captchaInfo` JSON string.
 * The public issue text lists `vPMpCY4K` for `time`, but recorded samples only
 * decrypt with `vPMvCY4K` (parity-equivalent to `vPMwCY4K` under DES).
 */
export const CAPTCHA_FIELD_KEYS = {
  mouseEnd: 'WquqhEkd',
  time: 'vPMvCY4K',
  track: 'PYrm8rMk',
  width: 'WquqhEkd',
} as const

/** Plaintext total slider width in slider units (the server's fixed 286). */
export const CAPTCHA_WIDTH_UNITS = 286

/** Precomputed `width` field: DES-ECB("286", "WquqhEkd") in base64. */
export const CAPTCHA_WIDTH_ENCRYPTED = 'Yv/ZbBx9c9k='

/** A 461/471 captcha challenge captured from response headers. */
export interface CaptchaChallenge {
  /** Value of the `verifytype` response header. */
  verifyType: string
  /** Value of the `verifyuuid` response header. */
  verifyUuid: string
  /** HTTP status that carried the challenge (461 or 471). */
  status: number
}

/** Image URLs decoded from the register response `captchaInfo`. */
export interface CaptchaImages {
  backgroundUrl: string
  captchaUrl: string
}

/** Encrypted `captchaInfo` fields submitted to the check endpoint. */
export interface CaptchaInfoFields {
  mouseEnd: string
  time: string
  track: string
  width: string
}

/** One RGB/RGBA bitmap decoded from a PNG captcha image. */
export interface RgbaImage {
  width: number
  height: number
  /** Row-major RGBA bytes, four entries per pixel. */
  data: Uint8Array
}

// ---- DES-ECB (pure TypeScript; Node's OpenSSL build rejects des-ecb) ----

const DES_IP = [
  58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4,
  62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8,
  57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
  61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7,
]

const DES_FP = [
  40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31,
  38, 6, 46, 14, 54, 22, 62, 30, 37, 5, 45, 13, 53, 21, 61, 29,
  36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27,
  34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25,
]

const DES_E = [
  32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11, 12, 13, 12, 13, 14, 15, 16, 17,
  16, 17, 18, 19, 20, 21, 20, 21, 22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1,
]

const DES_P = [
  16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10,
  2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25,
]

const DES_PC1 = [
  57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36,
  63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4,
]

const DES_PC2 = [
  14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4, 26, 8, 16, 7, 27, 20, 13, 2,
  41, 52, 31, 37, 47, 55, 30, 40, 51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32,
]

const DES_SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1]

const DES_SBOX = [
  [
    14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7,
    0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8,
    4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0,
    15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13,
  ],
  [
    15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10,
    3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5,
    0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15,
    13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9,
  ],
  [
    10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8,
    13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1,
    13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7,
    1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12,
  ],
  [
    7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15,
    13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9,
    10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4,
    3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14,
  ],
  [
    2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9,
    14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6,
    4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14,
    11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3,
  ],
  [
    12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11,
    10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8,
    9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6,
    4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13,
  ],
  [
    4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1,
    13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6,
    1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2,
    6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12,
  ],
  [
    13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7,
    1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2,
    7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8,
    2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11,
  ],
]

/** Convert bytes to a most-significant-bit-first bit array. */
function bytesToBits(bytes: Uint8Array): number[] {
  const bits: number[] = []
  for (const byte of bytes) {
    for (let shift = 7; shift >= 0; shift -= 1) bits.push((byte >> shift) & 1)
  }
  return bits
}

/** Convert a most-significant-bit-first bit array back to bytes. */
function bitsToBytes(bits: readonly number[]): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits.length / 8))
  for (let index = 0; index < bits.length; index += 1) {
    if (bits[index] === 1) out[Math.floor(index / 8)]! |= 1 << (7 - (index % 8))
  }
  return out
}

/** Apply a 1-based DES permutation table to a bit array. */
function desPermute(bits: readonly number[], table: readonly number[]): number[] {
  return table.map(position => bits[position - 1] ?? 0)
}

/** XOR two equal-length bit arrays. */
function bitsXor(left: readonly number[], right: readonly number[]): number[] {
  return left.map((bit, index) => bit ^ (right[index] ?? 0))
}

/** Rotate a bit array left by `count` positions. */
function rotateLeft(bits: readonly number[], count: number): number[] {
  return bits.slice(count).concat(bits.slice(0, count))
}

/** Build the sixteen 48-bit DES round subkeys from an 8-byte key. */
function desSubkeys(key: Uint8Array): number[][] {
  if (key.length !== 8) throw new Error(`DES key must be 8 bytes, got ${String(key.length)}`)
  const keyBits = bytesToBits(key)
  const permuted = desPermute(keyBits, DES_PC1)
  let c = permuted.slice(0, 28)
  let d = permuted.slice(28, 56)
  const subkeys: number[][] = []
  for (let round = 0; round < 16; round += 1) {
    const shift = DES_SHIFTS[round] ?? 1
    c = rotateLeft(c, shift)
    d = rotateLeft(d, shift)
    subkeys.push(desPermute([...c, ...d], DES_PC2))
  }
  return subkeys
}

/** Evaluate the DES round function f(R, K). */
function desRoundFunction(right: readonly number[], subkey: readonly number[]): number[] {
  const expanded = bitsXor(desPermute(right, DES_E), subkey)
  const sboxOutput: number[] = []
  for (let box = 0; box < 8; box += 1) {
    const offset = box * 6
    const b0 = expanded[offset] ?? 0
    const b1 = expanded[offset + 1] ?? 0
    const b2 = expanded[offset + 2] ?? 0
    const b3 = expanded[offset + 3] ?? 0
    const b4 = expanded[offset + 4] ?? 0
    const b5 = expanded[offset + 5] ?? 0
    const row = (b0 << 1) | b5
    const column = (b1 << 3) | (b2 << 2) | (b3 << 1) | b4
    const value = DES_SBOX[box]?.[row * 16 + column] ?? 0
    for (let shift = 3; shift >= 0; shift -= 1) sboxOutput.push((value >> shift) & 1)
  }
  return desPermute(sboxOutput, DES_P)
}

/** Encrypt or decrypt one 8-byte DES block. */
function desBlock(block: Uint8Array, subkeys: readonly number[][], decrypt: boolean): Uint8Array {
  if (block.length !== 8) throw new Error(`DES block must be 8 bytes, got ${String(block.length)}`)
  const bits = desPermute(bytesToBits(block), DES_IP)
  let left = bits.slice(0, 32)
  let right = bits.slice(32, 64)
  for (let round = 0; round < 16; round += 1) {
    const key = subkeys[decrypt ? 15 - round : round] ?? []
    const nextLeft = right
    const nextRight = bitsXor(left, desRoundFunction(right, key))
    left = nextLeft
    right = nextRight
  }
  return bitsToBytes(desPermute([...right, ...left], DES_FP))
}

/**
 * DES-ECB encrypt UTF-8 text with PKCS#5 padding and return base64.
 * This matches the site's `encrypt_length` + raw DES-ECB behavior.
 * @param plaintext - UTF-8 text to encrypt.
 * @param key - 8-byte ASCII DES key.
 * @returns base64 ciphertext.
 */
export function encryptCaptchaValue(plaintext: string, key: string): string {
  const keyBytes = Buffer.from(key, 'utf8')
  const subkeys = desSubkeys(keyBytes)
  const data = Buffer.from(plaintext, 'utf8')
  const pad = 8 - (data.length % 8)
  const padded = Buffer.concat([data, Buffer.alloc(pad, pad)])
  const out = Buffer.alloc(padded.length)
  for (let offset = 0; offset < padded.length; offset += 8) {
    out.set(desBlock(padded.subarray(offset, offset + 8), subkeys, false), offset)
  }
  return out.toString('base64')
}

/**
 * DES-ECB decrypt a base64 ciphertext with PKCS#5 unpadding.
 * @param ciphertextBase64 - base64 ciphertext.
 * @param key - 8-byte ASCII DES key.
 * @returns decoded UTF-8 plaintext.
 */
export function decryptCaptchaValue(ciphertextBase64: string, key: string): string {
  const keyBytes = Buffer.from(key, 'utf8')
  const subkeys = desSubkeys(keyBytes)
  const cipher = Buffer.from(ciphertextBase64.trim(), 'base64')
  if (cipher.length === 0 || cipher.length % 8 !== 0) {
    throw new Error('验证码密文不是有效的 DES-ECB base64 数据。')
  }
  const plain = Buffer.alloc(cipher.length)
  for (let offset = 0; offset < cipher.length; offset += 8) {
    plain.set(desBlock(cipher.subarray(offset, offset + 8), subkeys, true), offset)
  }
  const pad = plain[plain.length - 1] ?? 0
  if (pad < 1 || pad > 8) throw new Error('验证码解密失败：填充无效，密钥可能已变化。')
  for (let index = plain.length - pad; index < plain.length; index += 1) {
    if (plain[index] !== pad) throw new Error('验证码解密失败：填充无效，密钥可能已变化。')
  }
  return plain.subarray(0, plain.length - pad).toString('utf8')
}

/**
 * Decrypt the register response `captchaInfo` into its two image URLs.
 * @param captchaInfo - base64 DES-ECB value from the register response.
 * @returns the background and center-image URLs.
 */
export function decryptCaptchaInfo(captchaInfo: string): CaptchaImages {
  const text = decryptCaptchaValue(captchaInfo, CAPTCHA_INFO_KEY)
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch (error) {
    throw new Error('验证码数据解密后不是有效 JSON，协议或密钥可能已变化。', { cause: error })
  }
  const record = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  const backgroundUrl = typeof record.backgroundUrl === 'string' ? record.backgroundUrl : ''
  const captchaUrl = typeof record.captchaUrl === 'string' ? record.captchaUrl : ''
  if (backgroundUrl === '' || captchaUrl === '') {
    throw new Error('验证码数据缺少 backgroundUrl 或 captchaUrl。')
  }
  return { backgroundUrl, captchaUrl }
}

// ---- payloads, angle conversion, and mouse track ----

/**
 * Normalize an angle in degrees into [0, 360).
 * @param angle - any finite angle in degrees.
 * @returns the equivalent angle in [0, 360).
 */
export function normalizeCaptchaAngle(angle: number): number {
  if (!Number.isFinite(angle)) throw new Error('angle 必须是有限数字（0-360 度）。')
  const normalized = ((angle % 360) + 360) % 360
  return normalized === 360 ? 0 : normalized
}

/**
 * Convert a clockwise rotation angle to the server's `mouseEnd` slider units.
 * The slider spans 286 units for a full 360-degree rotation.
 * @param angle - clockwise rotation angle in degrees.
 * @returns rounded slider units in the 0..286 range.
 */
export function angleToMouseEnd(angle: number): number {
  const normalized = normalizeCaptchaAngle(angle)
  const units = Math.round((normalized / 360) * CAPTCHA_WIDTH_UNITS)
  return Math.max(0, Math.min(CAPTCHA_WIDTH_UNITS, units))
}

/**
 * Synthesize a plausible mouse drag trajectory ending at `distance`.
 * @param distance - target slider distance (`mouseEnd`) in 0..286 units.
 * @param random - random source in [0, 1); defaults to `Math.random`.
 * @returns `[x, y, elapsedMs]` points with monotonic x and time.
 */
export function buildCaptchaMouseTrack(distance: number, random: () => number = Math.random): Array<[number, number, number]> {
  const target = Math.max(0, Math.min(CAPTCHA_WIDTH_UNITS, Math.round(distance)))
  if (target === 0) return [[0, 0, 0]]
  const points: Array<[number, number, number]> = [[0, 0, 0]]
  let x = 0
  let y = 0
  let t = 0
  let guard = 0
  const overshoot = target >= 24 ? Math.min(9, 2 + Math.floor(random() * 5)) : 0
  const peak = Math.min(CAPTCHA_WIDTH_UNITS, target + overshoot)
  while (x < peak && guard < 1000) {
    guard += 1
    const remaining = peak - x
    const step = remaining <= 2 ? remaining : Math.min(remaining, 1 + Math.floor(random() * 4))
    x += step
    if (random() < 0.35) y = Math.max(0, Math.min(8, y + (random() < 0.5 ? 1 : -1)))
    t += 12 + Math.floor(random() * 30)
    points.push([x, y, t])
  }
  while (x > target && guard < 1000) {
    guard += 1
    x -= 1
    t += 10 + Math.floor(random() * 18)
    points.push([x, y, t])
  }
  if (x !== target) {
    x = target
    t += 16
    points.push([x, y, t])
  }
  return points
}

/**
 * Build the encrypted `captchaInfo` JSON string for the check endpoint.
 * @param options - rotation angle, elapsed time, and optional random/clock controls.
 * @returns the encrypted fields and the JSON string to send as `captchaInfo`.
 */
export function buildCaptchaInfo(options: {
  angle: number
  elapsedMs: number
  random?: () => number
}): { captchaInfo: string; fields: CaptchaInfoFields; mouseEnd: number; timeMs: number } {
  const angle = normalizeCaptchaAngle(options.angle)
  const mouseEnd = angleToMouseEnd(angle)
  const random = options.random ?? Math.random
  const track = buildCaptchaMouseTrack(mouseEnd, random)
  const trackJson = JSON.stringify(track)
  const trackDuration = track.length > 0 ? track[track.length - 1]?.[2] ?? 0 : 0
  const elapsed = Number.isFinite(options.elapsedMs) ? Math.max(1, Math.round(options.elapsedMs)) : 1
  const timeMs = Math.max(elapsed, trackDuration + 50)
  const fields: CaptchaInfoFields = {
    mouseEnd: encryptCaptchaValue(String(mouseEnd), CAPTCHA_FIELD_KEYS.mouseEnd),
    time: encryptCaptchaValue(String(timeMs), CAPTCHA_FIELD_KEYS.time),
    track: encryptCaptchaValue(trackJson, CAPTCHA_FIELD_KEYS.track),
    width: CAPTCHA_WIDTH_ENCRYPTED,
  }
  return { captchaInfo: JSON.stringify(fields), fields, mouseEnd, timeMs }
}

/**
 * Build the register request body for one verify challenge.
 * @param challenge - captured verifyType/verifyUuid.
 * @returns JSON request body for `/api/redcaptcha/v2/captcha/register`.
 */
export function buildCaptchaRegisterBody(challenge: CaptchaChallenge): Record<string, unknown> {
  return {
    captchaVersion: RED_CAPTCHA_VERSION,
    secretId: RED_CAPTCHA_SECRET_ID,
    sourceSite: '',
    verifyBiz: verifyBizForChallenge(challenge),
    verifyType: challenge.verifyType,
    verifyUuid: challenge.verifyUuid,
  }
}

/**
 * Resolve the verify business id from the originating HTTP status.
 * @param challenge - captured challenge carrying the HTTP status.
 * @returns 461 or 471 when the status is one of them, otherwise the default `471`.
 */
export function verifyBizForChallenge(challenge: Pick<CaptchaChallenge, 'status'>): number {
  return challenge.status === 461 || challenge.status === 471 ? challenge.status : RED_CAPTCHA_VERIFY_BIZ
}

/**
 * Build the check request body for one submitted captcha answer.
 * @param input - challenge identity, verify business id, rid, and encrypted captchaInfo string.
 * @returns JSON request body for `/api/redcaptcha/v2/captcha/check`.
 */
export function buildCaptchaCheckBody(input: {
  rid: string
  verifyType: string
  verifyUuid: string
  verifyBiz: number
  captchaInfo: string
}): Record<string, unknown> {
  return {
    captchaInfo: input.captchaInfo,
    captchaVersion: RED_CAPTCHA_VERSION,
    checkCount: RED_CAPTCHA_CHECK_COUNT,
    rid: input.rid,
    sourceSite: '',
    verifyBiz: input.verifyBiz,
    verifyType: input.verifyType,
    verifyUuid: input.verifyUuid,
  }
}

// ---- PNG decoding and best-effort rotation angle estimation ----

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** Paeth predictor used by PNG filter type 4. */
function paethPredictor(left: number, up: number, upLeft: number): number {
  const p = left + up - upLeft
  const pa = Math.abs(p - left)
  const pb = Math.abs(p - up)
  const pc = Math.abs(p - upLeft)
  if (pa <= pb && pa <= pc) return left
  if (pb <= pc) return up
  return upLeft
}

/**
 * Decode one 8-bit non-interlaced PNG into RGBA pixels.
 * Returns `undefined` for non-PNG or unsupported PNG variants; the caller
 * treats the angle suggestion as unavailable in that case.
 * @param buffer - raw PNG bytes.
 * @returns decoded RGBA image or `undefined`.
 */
export function decodePng(buffer: Uint8Array): RgbaImage | undefined {
  const data = Buffer.from(buffer)
  if (data.length < 33) return undefined
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (data[index] !== PNG_SIGNATURE[index]) return undefined
  }
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  let interlace = 0
  const idat: Buffer[] = []
  let palette: Buffer | undefined
  let transparency: Buffer | undefined
  let offset = 8
  while (offset + 8 <= data.length) {
    const length = data.readUInt32BE(offset)
    const type = data.toString('ascii', offset + 4, offset + 8)
    const start = offset + 8
    const end = start + length
    if (end + 4 > data.length) return undefined
    const chunk = data.subarray(start, end)
    if (type === 'IHDR') {
      if (length < 13) return undefined
      width = chunk.readUInt32BE(0)
      height = chunk.readUInt32BE(4)
      bitDepth = chunk[8] ?? 0
      colorType = chunk[9] ?? 0
      interlace = chunk[12] ?? 0
    } else if (type === 'PLTE') {
      palette = chunk
    } else if (type === 'tRNS') {
      transparency = chunk
    } else if (type === 'IDAT') {
      idat.push(chunk)
    } else if (type === 'IEND') {
      break
    }
    offset = end + 4
  }
  if (width <= 0 || height <= 0 || bitDepth !== 8 || interlace !== 0) return undefined
  const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : colorType === 6 ? 4 : 0
  if (channels === 0) return undefined
  if (colorType === 3 && palette === undefined) return undefined
  let raw: Buffer
  try {
    raw = inflateSync(Buffer.concat(idat))
  } catch {
    return undefined
  }
  const stride = width * channels
  const expected = height * (stride + 1)
  if (raw.length < expected) return undefined
  const pixels = new Uint8Array(width * height * 4)
  let previous = new Uint8Array(stride)
  let position = 0
  for (let row = 0; row < height; row += 1) {
    const filter = raw[position] ?? 0
    position += 1
    const line = new Uint8Array(raw.subarray(position, position + stride))
    position += stride
    for (let index = 0; index < stride; index += 1) {
      const left = index >= channels ? line[index - channels] ?? 0 : 0
      const up = previous[index] ?? 0
      const upLeft = index >= channels ? previous[index - channels] ?? 0 : 0
      let add = 0
      if (filter === 1) add = left
      else if (filter === 2) add = up
      else if (filter === 3) add = Math.floor((left + up) / 2)
      else if (filter === 4) add = paethPredictor(left, up, upLeft)
      line[index] = ((line[index] ?? 0) + add) & 0xff
    }
    for (let x = 0; x < width; x += 1) {
      const target = (row * width + x) * 4
      if (colorType === 6) {
        const source = x * 4
        pixels[target] = line[source] ?? 0
        pixels[target + 1] = line[source + 1] ?? 0
        pixels[target + 2] = line[source + 2] ?? 0
        pixels[target + 3] = line[source + 3] ?? 0
      } else if (colorType === 2) {
        const source = x * 3
        pixels[target] = line[source] ?? 0
        pixels[target + 1] = line[source + 1] ?? 0
        pixels[target + 2] = line[source + 2] ?? 0
        pixels[target + 3] = 255
      } else if (colorType === 4) {
        const source = x * 2
        const gray = line[source] ?? 0
        pixels[target] = gray
        pixels[target + 1] = gray
        pixels[target + 2] = gray
        pixels[target + 3] = line[source + 1] ?? 255
      } else if (colorType === 3) {
        const paletteIndex = line[x] ?? 0
        const base = paletteIndex * 3
        pixels[target] = palette?.[base] ?? 0
        pixels[target + 1] = palette?.[base + 1] ?? 0
        pixels[target + 2] = palette?.[base + 2] ?? 0
        pixels[target + 3] = transparency?.[paletteIndex] ?? 255
      } else {
        const gray = line[x] ?? 0
        pixels[target] = gray
        pixels[target + 1] = gray
        pixels[target + 2] = gray
        pixels[target + 3] = 255
      }
    }
    previous = line
  }
  return { width, height, data: pixels }
}

/** Estimate the circular piece radius in a captcha image. */
function estimateCaptchaRadius(captcha: RgbaImage): number {
  const centerX = (captcha.width - 1) / 2
  const centerY = (captcha.height - 1) / 2
  let transparent = 0
  let maxOpaqueRadius = 0
  const total = captcha.width * captcha.height
  for (let y = 0; y < captcha.height; y += 1) {
    for (let x = 0; x < captcha.width; x += 1) {
      const alpha = captcha.data[(y * captcha.width + x) * 4 + 3] ?? 255
      if (alpha < 128) {
        transparent += 1
        continue
      }
      if (alpha >= 200) {
        const radius = Math.hypot(x - centerX, y - centerY)
        if (radius > maxOpaqueRadius) maxOpaqueRadius = radius
      }
    }
  }
  if (transparent > total * 0.05 && maxOpaqueRadius > 8) return Math.round(maxOpaqueRadius)
  return Math.round((Math.min(captcha.width, captcha.height) * 89) / 222)
}

/** Read one pixel's RGB channels; returns undefined outside the image. */
function pixelAt(image: RgbaImage, x: number, y: number): [number, number, number] | undefined {
  const ix = Math.round(x)
  const iy = Math.round(y)
  if (ix < 0 || iy < 0 || ix >= image.width || iy >= image.height) return undefined
  const offset = (iy * image.width + ix) * 4
  const alpha = image.data[offset + 3] ?? 255
  if (alpha < 64) return undefined
  return [image.data[offset] ?? 0, image.data[offset + 1] ?? 0, image.data[offset + 2] ?? 0]
}

/**
 * Estimate the clockwise rotation (0-359°) that aligns the center captcha
 * image with the background by matching color continuity across the circular
 * seam. Returns `undefined` when the images cannot provide a usable score.
 * @param background - decoded background image.
 * @param captcha - decoded center-image bitmap.
 * @returns best clockwise rotation in whole degrees, or `undefined`.
 */
export function suggestRotationAngle(background: RgbaImage, captcha: RgbaImage): number | undefined {
  if (background.width <= 0 || background.height <= 0 || captcha.width <= 0 || captcha.height <= 0) return undefined
  const radius = estimateCaptchaRadius(captcha)
  if (radius < 12) return undefined
  const bgCenterX = (background.width - 1) / 2
  const bgCenterY = (background.height - 1) / 2
  const capCenterX = (captcha.width - 1) / 2
  const capCenterY = (captcha.height - 1) / 2
  const sampleCount = 180
  const ringOffsets = [3, 4, 5, 6, 7, 8]
  const step = (Math.PI * 2) / sampleCount
  let bestAngle = 0
  let bestScore = Number.POSITIVE_INFINITY
  let anySample = false
  for (let angle = 0; angle < 360; angle += 1) {
    const rotation = (angle * Math.PI) / 180
    let difference = 0
    let count = 0
    for (let sample = 0; sample < sampleCount; sample += 1) {
      const world = sample * step
      const cosWorld = Math.cos(world)
      const sinWorld = Math.sin(world)
      const capAngle = world - rotation
      const cosCap = Math.cos(capAngle)
      const sinCap = Math.sin(capAngle)
      for (const offset of ringOffsets) {
        const bgPixel = pixelAt(background, bgCenterX + (radius + offset) * cosWorld, bgCenterY + (radius + offset) * sinWorld)
        if (bgPixel === undefined) continue
        const capPixel = pixelAt(captcha, capCenterX + (radius - offset) * cosCap, capCenterY + (radius - offset) * sinCap)
        if (capPixel === undefined) continue
        const dr = bgPixel[0] - capPixel[0]
        const dg = bgPixel[1] - capPixel[1]
        const db = bgPixel[2] - capPixel[2]
        difference += dr * dr + dg * dg + db * db
        count += 1
      }
    }
    if (count === 0) continue
    anySample = true
    const score = difference / count
    if (score < bestScore) {
      bestScore = score
      bestAngle = angle
    }
  }
  return anySample ? bestAngle : undefined
}

/**
 * Decode two PNG buffers and estimate the clockwise alignment angle.
 * @param backgroundPng - background image bytes.
 * @param captchaPng - center captcha image bytes.
 * @returns suggested angle in whole degrees, or `undefined` if unsupported.
 */
export function suggestCaptchaAngle(backgroundPng: Uint8Array, captchaPng: Uint8Array): number | undefined {
  const background = decodePng(backgroundPng)
  const captcha = decodePng(captchaPng)
  if (background === undefined || captcha === undefined) return undefined
  return suggestRotationAngle(background, captcha)
}
