/** Rotation-captcha protocol helpers: DES fixtures, payloads, PNG decode, angle estimation. */
import { describe, expect, it } from 'vitest'
import {
  angleToMouseEnd,
  buildCaptchaCheckBody,
  buildCaptchaInfo,
  buildCaptchaMouseTrack,
  buildCaptchaRegisterBody,
  CAPTCHA_FIELD_KEYS,
  CAPTCHA_INFO_KEY,
  CAPTCHA_WIDTH_ENCRYPTED,
  decodePng,
  decryptCaptchaInfo,
  decryptCaptchaValue,
  encryptCaptchaValue,
  normalizeCaptchaAngle,
  RED_CAPTCHA_CHECK_COUNT,
  RED_CAPTCHA_VERIFY_BIZ,
  suggestCaptchaAngle,
} from '../src/captcha.ts'
import { encodePng, makeSyntheticBackground, makeSyntheticCaptcha, makeSyntheticCaptchaPngs } from './png-fixture.ts'

const REAL_CAPTCHA_INFO = 'n44i7BEo28u0rn2O3JqlAImvGIqJb/iKSwGM/o1GVXaqxUlM441t088d3OQugfqJbiPttTYS4SPk0jFM8FjbYwDsk28qO2QTNpnO4BxptMC4liCcyCG+h4mvGIqJb/iKSwGM/o1GVXaqxUlM441t088d3OQugfqJbiPttTYS4SM+xToqvifskc6NTodSBg1H9FLfg0Ruv8zSeZGeKytssQ=='
const TRACK_FIXTURE = 'JS68ffFcGna7DbviNHxP/7Iv0l9MVJ8++JGYgWk1qt7PSkvU3r30Lw3wRD4BCBtcXAY5moRdQCh/G7B0AI+wbHP77y2YxuqHm3qAGv8HczaL815DsnUXMPRIvcMYZlhHVgGAucW4HBUGqj093K9QidjG4CGN6rXy/+S+S03hdiN5Y1SM7DSLNMXtIJvNp0oG6vbCTRafM8QNEEj9rNqwXOtxn4WaTT7RNwj4quK7t5pWFk4+nSVKxx/1jCtGvBWlIbnFQx93ugXBn2x+o5qONbOxR8btKp8DhKVU28s7Da5VBwau/DRavyp/UcZD/awVWPhLfgJysFX5nhNFJv3+0AniBh+h+Fre0dBZJOehkV3f0nAI/S1OutWHBLbZYQ1Qek0N3siHCSPoMZgJW7lLnsNP0QkuIgzosPEVU2O8+F5g+yaGtmMuRinrOCVv94qFybEWsuoK1rNPVROmtpy+FGlPN5EYrxpefQ/9DWkQy+BR66ikFMv6YxMpdh+qeAVV1qtduESlGw0qfnSXeGUllQxHWFJLaom9Ow/KwRluCsDpawhU5Oe3yEKhovKe09d0PzWsBuOyIryMMEmzLpJjXBYoW/eGE1E4hq5xlPEJ12lNq/Slae/eH0reAofAYr6tBD4x2Nlx/09LQgcxVyvAvW0MEcwxQnxurBLqh3/ruDh+AjTvHObkohGno5myngLnB7Gm8TeRoCmdi2zh/SKmehzAhc9Bh7uqf55z+Tzpz8v0MBg8lRevO0HcARBZVZRGoly5/rbruOloi0PWxJVjIpcgipPBRzYGRbyxiPP4l3ndiCqqBSNaBbi24US1gucyi8AWEOvg0PEUuzOV4sa1Sg=='
const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAGUlEQVR4nAXBAQ0AAAjAINwsbvILImlH4h4/gAaBNbRWFQAAAABJRU5ErkJggg=='

describe('DES-ECB captcha encryption', () => {
  it('matches the recorded width, mouseEnd, and time fixtures', () => {
    expect(encryptCaptchaValue('286', CAPTCHA_FIELD_KEYS.width)).toBe('Yv/ZbBx9c9k=')
    expect(encryptCaptchaValue('286', CAPTCHA_FIELD_KEYS.mouseEnd)).toBe(CAPTCHA_WIDTH_ENCRYPTED)
    expect(encryptCaptchaValue('157', CAPTCHA_FIELD_KEYS.mouseEnd)).toBe('v/xZYkry0jY=')
    expect(encryptCaptchaValue('249', CAPTCHA_FIELD_KEYS.mouseEnd)).toBe('zDNgUTR7s6Y=')
    expect(encryptCaptchaValue('3884', CAPTCHA_FIELD_KEYS.time)).toBe('RaPM3iB5s0M=')
    expect(encryptCaptchaValue('[[0,0,270],[18,4,611]]', CAPTCHA_FIELD_KEYS.track)).toBe('Aeaup9bpX0FeYc5fwlfiepL7sZNEtdYg')
  })

  it('decrypts recorded mouseEnd, time, and track fixtures', () => {
    expect(decryptCaptchaValue('v/xZYkry0jY=', CAPTCHA_FIELD_KEYS.mouseEnd)).toBe('157')
    expect(decryptCaptchaValue('RaPM3iB5s0M=', CAPTCHA_FIELD_KEYS.time)).toBe('3884')
    const track = JSON.parse(decryptCaptchaValue(TRACK_FIXTURE, CAPTCHA_FIELD_KEYS.track)) as number[][]
    expect(track[0]).toEqual([0, 0, 0])
    expect(track[1]).toEqual([5, 1, 99])
    expect(track[track.length - 1]).toEqual([249, 2, 2772])
  })

  it('decrypts the register captchaInfo into image URLs and rejects corrupted data', () => {
    expect(decryptCaptchaInfo(REAL_CAPTCHA_INFO)).toEqual({
      backgroundUrl: 'https://picasso-static.xiaohongshu.com/bg_s710583208.png',
      captchaUrl: 'https://picasso-static.xiaohongshu.com/center_s710608336.png',
    })
    expect(() => decryptCaptchaInfo('not-valid-base64')).toThrow('密文')
    const encrypted = encryptCaptchaValue(JSON.stringify({ backgroundUrl: 'https://a/bg.png', captchaUrl: 'https://a/center.png' }), CAPTCHA_INFO_KEY)
    expect(decryptCaptchaInfo(encrypted)).toEqual({ backgroundUrl: 'https://a/bg.png', captchaUrl: 'https://a/center.png' })
    const wrongShape = encryptCaptchaValue(JSON.stringify({ backgroundUrl: 'https://a/bg.png' }), CAPTCHA_INFO_KEY)
    expect(() => decryptCaptchaInfo(wrongShape)).toThrow('backgroundUrl')
  })
})

describe('captcha payloads and angle conversion', () => {
  it('converts clockwise degrees to mouseEnd slider units', () => {
    expect(angleToMouseEnd(0)).toBe(0)
    expect(angleToMouseEnd(90)).toBe(72)
    expect(angleToMouseEnd(180)).toBe(143)
    expect(angleToMouseEnd(270)).toBe(215)
    expect(angleToMouseEnd(359)).toBe(285)
    expect(angleToMouseEnd(360)).toBe(0)
    expect(angleToMouseEnd(-90)).toBe(215)
    expect(normalizeCaptchaAngle(720)).toBe(0)
    expect(normalizeCaptchaAngle(-45)).toBe(315)
    expect(() => normalizeCaptchaAngle(Number.NaN)).toThrow('angle')
  })

  it('builds encrypted check captchaInfo with decryptable fields', () => {
    const built = buildCaptchaInfo({ angle: 90, elapsedMs: 3000, random: () => 0.5 })
    expect(built.mouseEnd).toBe(72)
    expect(built.timeMs).toBe(3000)
    const fields = JSON.parse(built.captchaInfo) as Record<string, string>
    expect(Object.keys(fields).sort()).toEqual(['mouseEnd', 'time', 'track', 'width'])
    expect(decryptCaptchaValue(fields.mouseEnd ?? '', CAPTCHA_FIELD_KEYS.mouseEnd)).toBe('72')
    expect(decryptCaptchaValue(fields.time ?? '', CAPTCHA_FIELD_KEYS.time)).toBe('3000')
    expect(decryptCaptchaValue(fields.width ?? '', CAPTCHA_FIELD_KEYS.width)).toBe('286')
    expect(fields.width).toBe(CAPTCHA_WIDTH_ENCRYPTED)
    const track = JSON.parse(decryptCaptchaValue(fields.track ?? '', CAPTCHA_FIELD_KEYS.track)) as number[][]
    expect(track[0]).toEqual([0, 0, 0])
    expect(track[track.length - 1]?.[0]).toBe(72)
    for (let index = 1; index < track.length; index += 1) {
      expect((track[index]?.[2] ?? 0) > (track[index - 1]?.[2] ?? 0)).toBe(true)
    }
  })

  it('synthesizes a bounded, monotonic mouse track per distance', () => {
    expect(buildCaptchaMouseTrack(0)).toEqual([[0, 0, 0]])
    const track = buildCaptchaMouseTrack(120, () => 0.5)
    expect(track[0]).toEqual([0, 0, 0])
    expect(track[track.length - 1]?.[0]).toBe(120)
    expect(Math.max(...track.map(point => point[0]))).toBeLessThanOrEqual(286)
    expect(track.every(point => point[1] >= 0 && point[1] <= 8)).toBe(true)
    for (let index = 1; index < track.length; index += 1) {
      expect((track[index]?.[2] ?? 0) > (track[index - 1]?.[2] ?? 0)).toBe(true)
    }
  })

  it('builds register and check bodies with the 2.0.0 constants', () => {
    const challenge = { verifyType: '124', verifyUuid: 'uuid-1', status: 471 }
    expect(buildCaptchaRegisterBody(challenge)).toEqual({
      captchaVersion: '2.0.0',
      secretId: '000',
      sourceSite: '',
      verifyBiz: RED_CAPTCHA_VERIFY_BIZ,
      verifyType: '124',
      verifyUuid: 'uuid-1',
    })
    expect(buildCaptchaRegisterBody({ ...challenge, status: 461 }).verifyBiz).toBe(461)
    const check = buildCaptchaCheckBody({ rid: 'rid-1', verifyType: '124', verifyUuid: 'uuid-1', verifyBiz: 461, captchaInfo: '{"mouseEnd":"x"}' })
    expect(check).toEqual({
      captchaInfo: '{"mouseEnd":"x"}',
      captchaVersion: '2.0.0',
      checkCount: RED_CAPTCHA_CHECK_COUNT,
      rid: 'rid-1',
      sourceSite: '',
      verifyBiz: 461,
      verifyType: '124',
      verifyUuid: 'uuid-1',
    })
    expect(RED_CAPTCHA_VERIFY_BIZ).toBe(471)
    expect(RED_CAPTCHA_CHECK_COUNT).toBe(2)
  })
})

describe('PNG decoding and angle suggestion', () => {
  it('decodes an RGBA PNG fixture into pixels', () => {
    const decoded = decodePng(Buffer.from(TINY_PNG_BASE64, 'base64'))
    expect(decoded?.width).toBe(2)
    expect(decoded?.height).toBe(2)
    expect([...(decoded?.data.slice(0, 4) ?? [])]).toEqual([255, 0, 0, 255])
    expect([...(decoded?.data.slice(12, 16) ?? [])]).toEqual([255, 255, 255, 128])
    expect(decodePng(Buffer.from('not a png'))).toBeUndefined()
  })

  it('round-trips synthetic PNGs and suggests the known clockwise angle', () => {
    for (const truth of [0, 73, 215]) {
      const background = makeSyntheticBackground()
      const captcha = makeSyntheticCaptcha(truth)
      expect(decodePng(encodePng(background))?.width).toBe(334)
      expect(decodePng(encodePng(captcha))?.height).toBe(222)
      const { backgroundPng, captchaPng } = makeSyntheticCaptchaPngs(truth)
      const suggested = suggestCaptchaAngle(backgroundPng, captchaPng)
      expect(suggested).not.toBeUndefined()
      const diff = Math.min(
        Math.abs((suggested ?? 0) - truth),
        360 - Math.abs((suggested ?? 0) - truth),
      )
      expect(diff).toBeLessThanOrEqual(2)
    }
  })

  it('returns undefined for unsupported image bytes', () => {
    expect(suggestCaptchaAngle(Buffer.from('not png'), Buffer.from('not png'))).toBeUndefined()
  })
})
