/** Deterministic PNG/image fixtures shared by captcha tests. */
import { deflateSync } from 'node:zlib'
import type { RgbaImage } from '../src/captcha.ts'

const CRC_TABLE = new Uint32Array(256)
for (let index = 0; index < 256; index += 1) {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) !== 0 ? (0xedb88320 ^ (value >>> 1)) >>> 0 : value >>> 1
  }
  CRC_TABLE[index] = value >>> 0
}

/** Compute the PNG CRC-32 of a byte sequence. */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** Build one PNG chunk with length, type, data, and CRC. */
function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([length, body, crc])
}

/**
 * Encode an RGBA image as a filter-0 8-bit PNG.
 * @param image - pixels to encode.
 * @returns encoded PNG bytes.
 */
export function encodePng(image: RgbaImage): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(image.width, 0)
  header.writeUInt32BE(image.height, 4)
  header[8] = 8
  header[9] = 6
  const stride = image.width * 4
  const raw = Buffer.alloc(image.height * (stride + 1))
  for (let row = 0; row < image.height; row += 1) {
    raw[row * (stride + 1)] = 0
    raw.set(image.data.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

/** Unique angular color pattern: the same angle always yields the same RGB. */
function sceneColor(angle: number): [number, number, number] {
  const r = Math.round(127 + 100 * Math.sin(angle))
  const g = Math.round(127 + 100 * Math.sin(2 * angle + 0.7))
  const b = Math.round(127 + 100 * Math.sin(3 * angle + 1.3))
  return [Math.max(0, Math.min(255, r)), Math.max(0, Math.min(255, g)), Math.max(0, Math.min(255, b))]
}

/** Create a synthetic background 334x222 with a rotating color pattern. */
export function makeSyntheticBackground(): RgbaImage {
  const width = 334
  const height = 222
  const data = new Uint8Array(width * height * 4)
  const centerX = (width - 1) / 2
  const centerY = (height - 1) / 2
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const angle = Math.atan2(y - centerY, x - centerX)
      const [r, g, b] = sceneColor(angle)
      const offset = (y * width + x) * 4
      data[offset] = r
      data[offset + 1] = g
      data[offset + 2] = b
      data[offset + 3] = 255
    }
  }
  return { width, height, data }
}

/**
 * Create the synthetic center image rotated so that rotating it clockwise by
 * `rotationDegrees` aligns it with {@link makeSyntheticBackground}.
 * @param rotationDegrees - known clockwise alignment angle.
 * @returns 222x222 RGBA image with a transparent square outside the circle.
 */
export function makeSyntheticCaptcha(rotationDegrees: number): RgbaImage {
  const width = 222
  const height = 222
  const radius = 89
  const data = new Uint8Array(width * height * 4)
  const centerX = (width - 1) / 2
  const centerY = (height - 1) / 2
  const rotation = (rotationDegrees * Math.PI) / 180
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4
      const dx = x - centerX
      const dy = y - centerY
      if (Math.hypot(dx, dy) > radius) {
        data[offset] = 0
        data[offset + 1] = 0
        data[offset + 2] = 0
        data[offset + 3] = 0
        continue
      }
      const angle = Math.atan2(dy, dx) + rotation
      const [r, g, b] = sceneColor(angle)
      data[offset] = r
      data[offset + 1] = g
      data[offset + 2] = b
      data[offset + 3] = 255
    }
  }
  return { width, height, data }
}

/**
 * Build both synthetic PNGs for a known alignment angle.
 * @param rotationDegrees - known clockwise alignment angle.
 * @returns background and center PNG bytes.
 */
export function makeSyntheticCaptchaPngs(rotationDegrees: number): { backgroundPng: Buffer; captchaPng: Buffer } {
  return {
    backgroundPng: encodePng(makeSyntheticBackground()),
    captchaPng: encodePng(makeSyntheticCaptcha(rotationDegrees)),
  }
}