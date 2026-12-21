/**
 * Bridge server entry: reads MOBILE_BRIDGE_PORT (default 8787),
 * MOBILE_BRIDGE_DATA (store json path), MOBILE_BRIDGE_SECRET (token HMAC
 * secret; required, no insecure default). Email login needs SMTP_HOST,
 * SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM; WeChat login needs
 * WECHAT_APP_ID and WECHAT_APP_SECRET. Absent groups stay disabled.
 * Native push needs MOBILE_BRIDGE_FCM_SERVICE_ACCOUNT, MOBILE_BRIDGE_APNS_P8
 * (+KEY_ID/TEAM_ID/TOPIC, optional SANDBOX=1), or MOBILE_BRIDGE_PUSHKIT_AGC;
 * MOBILE_BRIDGE_IDLE_TIMEOUT_MS overrides the relay idle deadline.
 * MOBILE_BRIDGE_APP_DIR is the update feed directory served under
 * /bridge/app/ (latest.json + versioned APKs); it defaults to ./app next to
 * this bundled module.
 * MOBILE_BRIDGE_BASE_PATH optionally prefixes every relay route (for example
 * /YJZS_TEST for http://20.x.x.x/YJZS_TEST/bridge/); unset keeps root routing.
 * @module @sparkelf/dsh-mobile-bridge-server
 */

import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import nodemailer from 'nodemailer'
import { pushProvidersFromEnv } from './push.ts'
import { createBridgeServer, normalizeBasePath } from './server.ts'
import { UserStore } from './store.ts'
import { wechatConfigFromEnv, wechatMiniprogramVerifier, wechatVerifier } from './wechat.ts'

const secret = process.env.MOBILE_BRIDGE_SECRET ?? ''
if (secret.length < 16) {
  console.error('MOBILE_BRIDGE_SECRET must be at least 16 chars')
  process.exit(1)
}
const data = process.env.MOBILE_BRIDGE_DATA ?? 'mobile-bridge-users.json'
mkdirSync(dirname(data) === '.' ? '.' : dirname(data), { recursive: true })
const port = Number(process.env.MOBILE_BRIDGE_PORT ?? 8787)

const smtpHost = (process.env.SMTP_HOST ?? '').trim()
const mailer = smtpHost.length > 0
  ? async (email: string, code: string) => {
    const transport = nodemailer.createTransport({
      host: smtpHost,
      port: Number(process.env.SMTP_PORT ?? 465),
      secure: Number(process.env.SMTP_PORT ?? 465) === 465,
      ...process.env.SMTP_USERNAME === undefined ? {} : {
        auth: { user: process.env.SMTP_USERNAME, pass: process.env.SMTP_PASSWORD ?? '' },
      },
    })
    await transport.sendMail({
      from: process.env.SMTP_FROM ?? 'bridge@localhost',
      to: email,
      subject: 'DeepSeek Harness 登录验证码',
      text: `您的验证码是 ${code}，五分钟内有效。`,
    })
    await transport.close()
  }
  : undefined
if (mailer === undefined) console.log('[mobile-bridge] email login disabled (no SMTP_HOST)')

const wechat = wechatConfigFromEnv()
const wechatKind = (process.env.WECHAT_KIND ?? 'miniprogram').trim()
if (wechat === undefined) console.log('[mobile-bridge] wechat login disabled (no WECHAT_APP_ID/SECRET)')

const idleTimeoutRaw = (process.env.MOBILE_BRIDGE_IDLE_TIMEOUT_MS ?? '').trim()
const idleTimeoutMs = idleTimeoutRaw === '' ? undefined : Number(idleTimeoutRaw)
if (idleTimeoutMs !== undefined && (!Number.isInteger(idleTimeoutMs) || idleTimeoutMs < 30_000)) {
  console.error('MOBILE_BRIDGE_IDLE_TIMEOUT_MS must be an integer of at least 30000')
  process.exit(1)
}

let basePath = ''
try {
  basePath = normalizeBasePath(process.env.MOBILE_BRIDGE_BASE_PATH)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}

const server = createBridgeServer(new UserStore(data, secret), {
  appDir: resolve(process.env.MOBILE_BRIDGE_APP_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), 'app')),
  pushProviders: pushProvidersFromEnv(),
  basePath,
  ...idleTimeoutMs === undefined ? {} : { idleTimeoutMs },
  ...mailer === undefined ? {} : { mailer },
  ...wechat === undefined ? {} : {
    externalAuth: {
      wechat: wechatKind === 'open' ? wechatVerifier(wechat) : wechatMiniprogramVerifier(wechat),
    },
    wechatScheme: wechat,
  },
})
server.listen(port, () => {
  console.log(`[mobile-bridge] listening on :${port}`)
})
