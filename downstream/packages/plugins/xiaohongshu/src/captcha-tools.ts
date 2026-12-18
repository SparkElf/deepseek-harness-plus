/**
 * Stateful redcaptcha solver used by the `xhs_captcha_solve` tool: register a
 * challenge, save the two images for model inspection, then submit the angle.
 * @module @sparkelf/dsh-xiaohongshu/captcha-tools
 */
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  buildCaptchaCheckBody,
  buildCaptchaInfo,
  buildCaptchaRegisterBody,
  decryptCaptchaInfo,
  normalizeCaptchaAngle,
  suggestCaptchaAngle,
  verifyBizForChallenge,
  type CaptchaChallenge,
} from './captcha.ts'
import type { XhsClient } from './protocol.ts'

/** Structural JSON value accepted by the tool result. */
type ToolJson = null | boolean | number | string | ToolJson[] | { [key: string]: ToolJson }

/** One registered captcha waiting for an angle submission. */
interface PendingCaptcha {
  rid: string
  verifyType: string
  verifyUuid: string
  verifyBiz: number
  backgroundPath: string
  captchaPath: string
  startedAt: number
}

/** Result of starting a captcha: paths and an optional programmatic guess. */
export interface CaptchaStartResult {
  rid: string
  backgroundPath: string
  captchaPath: string
  suggestedAngle?: number
  instructions: string
}

/** Result of submitting a captcha angle. */
export interface CaptchaSubmitResult {
  success: true
  rid: string
  angle: number
  mouseEnd: number
  timeMs: number
  message: string
}

/** Dependencies of {@link XhsCaptchaAssistant}. */
export interface XhsCaptchaAssistantOptions {
  /** Resolve the active signed client for each operation (login changes swap it). */
  client: () => XhsClient
  /** Directory that receives downloaded captcha images. */
  dataDir: () => string
  /** Refuse when the connector is disabled. */
  requireEnabled: () => void
  /** Optional non-fatal warning sink for unavailable angle suggestions. */
  warn?: (message: string, error: unknown) => void
  /** Clock returning epoch milliseconds; defaults to `Date.now`. */
  now?: () => number
  /** Fetch used for image downloads; defaults to `globalThis.fetch` at call time. */
  fetch?: typeof fetch
  /** Random source for mouse-track synthesis; defaults to `Math.random`. */
  random?: () => number
}

/** Resolve an image file extension from the URL, content type, or magic bytes. */
function imageExtension(url: string, contentType: string, bytes: Uint8Array): string {
  try {
    const pathname = new URL(url).pathname.toLowerCase()
    const match = /\.(png|jpe?g|webp|gif)$/.exec(pathname)
    if (match !== null) return match[1] === 'jpeg' ? 'jpg' : match[1] ?? 'png'
  } catch {
    // Non-URL inputs fall through to the content-type checks.
  }
  const mime = contentType.toLowerCase()
  if (mime.includes('image/jpeg')) return 'jpg'
  if (mime.includes('image/webp')) return 'webp'
  if (mime.includes('image/gif')) return 'gif'
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
  return 'png'
}

/** Remove the two local captcha image files, ignoring missing files. */
async function removeImageFiles(paths: readonly string[]): Promise<void> {
  await Promise.all(paths.map(path => unlink(path).catch(() => undefined)))
}

/** Stateful rotation-captcha assistant for one connector instance. */
export class XhsCaptchaAssistant {
  private pending: PendingCaptcha | undefined

  constructor(private readonly options: XhsCaptchaAssistantOptions) {}

  /**
   * Fetch a fresh captcha or submit an angle for the pending one.
   * @param angle - clockwise alignment angle in degrees; omit to register a new captcha.
   * @returns start or submit result.
   */
  async solve(angle?: number | null): Promise<CaptchaStartResult | CaptchaSubmitResult> {
    this.options.requireEnabled()
    const client = this.options.client()
    if (angle === undefined || angle === null) return this.start(client)
    if (typeof angle !== 'number' || !Number.isFinite(angle)) throw new Error('angle 必须是 0-360 的数字（顺时针旋转角度）。')
    return this.submit(client, normalizeCaptchaAngle(angle))
  }

  /** Drop the pending captcha and delete its image files. */
  async reset(): Promise<void> {
    const pending = this.pending
    this.pending = undefined
    if (pending !== undefined) await removeImageFiles([pending.backgroundPath, pending.captchaPath])
  }

  /** Register a fresh redcaptcha challenge and save both images locally. */
  private async start(client: XhsClient): Promise<CaptchaStartResult> {
    const challenge = this.requireChallenge(client)
    const data = await client.redCaptchaRegister(buildCaptchaRegisterBody(challenge))
    const rid = typeof data.rid === 'string' ? data.rid.trim() : ''
    const captchaInfo = typeof data.captchaInfo === 'string' ? data.captchaInfo : ''
    if (rid === '' || captchaInfo === '') throw new Error('小红书验证码注册响应缺少 rid 或 captchaInfo。')
    const images = decryptCaptchaInfo(captchaInfo)
    const [background, captcha] = await Promise.all([
      this.download(images.backgroundUrl),
      this.download(images.captchaUrl),
    ])
    const dir = this.options.dataDir()
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const safeRid = rid.replace(/[^a-zA-Z0-9_-]/g, '_')
    const backgroundPath = join(dir, `background-${safeRid}.${imageExtension(images.backgroundUrl, background.contentType, background.bytes)}`)
    const captchaPath = join(dir, `captcha-${safeRid}.${imageExtension(images.captchaUrl, captcha.contentType, captcha.bytes)}`)
    await Promise.all([
      writeFile(backgroundPath, background.bytes, { mode: 0o600 }),
      writeFile(captchaPath, captcha.bytes, { mode: 0o600 }),
    ])
    let suggestedAngle: number | undefined
    try {
      suggestedAngle = suggestCaptchaAngle(background.bytes, captcha.bytes)
    } catch (error) {
      this.options.warn?.('xiaohongshu: captcha angle suggestion failed', error)
    }
    const previous = this.pending
    this.pending = {
      rid,
      verifyType: challenge.verifyType,
      verifyUuid: challenge.verifyUuid,
      verifyBiz: verifyBizForChallenge(challenge),
      backgroundPath,
      captchaPath,
      startedAt: (this.options.now ?? Date.now)(),
    }
    if (previous !== undefined) await removeImageFiles([previous.backgroundPath, previous.captchaPath])
    const instruction = '调用 read_image 查看 backgroundPath（背景图，中心圆形区域缺失）和 captchaPath（中心的圆形验证图，当前已被旋转），判断需要把 captchaPath 中的圆图顺时针旋转多少度（0-360，0 表示已对齐）才能与背景画面无缝衔接，然后再次调用 xhs_captcha_solve({ angle: 角度 }) 提交。suggestedAngle 是程序根据图像边缘连续性估算的参考值（仅 PNG 可用时提供），不确定时以肉眼判断为准。成功后重新调用刚才触发人机验证的小红书工具。'
    return {
      rid,
      backgroundPath,
      captchaPath,
      ...suggestedAngle === undefined ? {} : { suggestedAngle },
      instructions: instruction,
    }
  }

  /** Load the latest verify challenge captured by the client. */
  private requireChallenge(client: XhsClient): CaptchaChallenge {
    const challenge = client.lastVerifyChallenge()
    if (challenge === undefined) {
      throw new Error('当前没有待处理的小红书人机验证挑战；请先重试刚才触发验证的操作，收到 HTTP 461/471 后再不带 angle 调用 xhs_captcha_solve。')
    }
    if (challenge.verifyType === '' || challenge.verifyType === 'unknown' || challenge.verifyUuid === '') {
      throw new Error('最近一次人机验证响应缺少完整的 verifytype/verifyuuid，无法发起验证码；请稍后重试原请求。')
    }
    return challenge
  }

  /** Download one captcha image with a bounded error message. */
  private async download(url: string): Promise<{ bytes: Uint8Array; contentType: string }> {
    const fetchImpl = this.options.fetch ?? globalThis.fetch
    let response: Response
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        headers: {
          accept: 'image/png,image/jpeg,image/webp,image/*,*/*;q=0.8',
          referer: 'https://www.xiaohongshu.com/',
        },
      })
    } catch (error) {
      throw new Error(`小红书验证码图片下载失败：网络错误（${url}）。`, { cause: error })
    }
    if (!response.ok) throw new Error(`小红书验证码图片下载失败（HTTP ${String(response.status)}）：${url}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length === 0) throw new Error('小红书验证码图片为空。')
    return { bytes, contentType: response.headers.get('content-type') ?? '' }
  }

  /** Submit the pending captcha angle and clear the challenge on success. */
  private async submit(client: XhsClient, angle: number): Promise<CaptchaSubmitResult> {
    const pending = this.pending
    if (pending === undefined) {
      throw new Error('当前没有待提交的小红书验证码；请先不带 angle 调用 xhs_captcha_solve 获取验证码图片。')
    }
    const now = (this.options.now ?? Date.now)()
    const elapsedMs = Math.max(1, now - pending.startedAt)
    const { captchaInfo, mouseEnd, timeMs } = buildCaptchaInfo({
      angle,
      elapsedMs,
      ...this.options.random === undefined ? {} : { random: this.options.random },
    })
    const data = await client.redCaptchaCheck(buildCaptchaCheckBody({
      rid: pending.rid,
      verifyType: pending.verifyType,
      verifyUuid: pending.verifyUuid,
      verifyBiz: pending.verifyBiz,
      captchaInfo,
    }))
    const result = typeof data.result === 'object' && data.result !== null && !Array.isArray(data.result)
      ? data.result as Record<string, unknown>
      : {}
    if (result.success !== true) {
      const code = typeof result.code === 'number' || typeof result.code === 'string' ? String(result.code) : ''
      const message = typeof result.message === 'string'
        ? result.message
        : typeof data.msg === 'string' ? data.msg : ''
      throw new Error(`小红书人机验证未通过${code === '' ? '' : `（code=${code}）`}${message === '' ? '' : `：${message}`}；请不带 angle 重新调用 xhs_captcha_solve 获取新的验证码，或稍后再试。`)
    }
    client.clearVerifyChallenge()
    await this.reset()
    return {
      success: true,
      rid: pending.rid,
      angle,
      mouseEnd,
      timeMs,
      message: '人机验证已通过；请重新调用刚才触发验证的小红书工具。',
    }
  }
}

/**
 * Build the hidden `xhs_captcha_solve` tool definition.
 * @param assistant - connector captcha assistant.
 * @returns a registry-ready tool definition (group/disclosure applied by the plugin).
 */
export function createCaptchaSolveTool(assistant: XhsCaptchaAssistant): ReturnType<typeof defineTool> {
  return defineTool({
    name: 'xhs_captcha_solve',
    description: 'Solve a Xiaohongshu rotation captcha (HTTP 461/471 with verifytype/verifyuuid). Call with no angle after a 人机验证 error: registers a redcaptcha challenge, downloads the background and center images, and returns { rid, backgroundPath, captchaPath, suggestedAngle? }. View both local images with read_image, determine how many degrees (0-360, clockwise) to rotate the center captcha image so its content aligns with the background, then call again with angle to submit. After success, retry the original Xiaohongshu request once.',
    parameters: {
      angle: {
        type: 'number',
        description: 'Clockwise rotation in degrees (0-360) that aligns the center captcha image with the background; omit to register and download a fresh captcha.',
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true } as const,
      render: (_args: unknown, value: unknown) => [{ type: 'text' as const, text: JSON.stringify(value) }],
    },
    async execute(args: { angle?: number }) {
      const result = await assistant.solve(args.angle)
      return result as unknown as Record<string, ToolJson>
    },
  })
}
