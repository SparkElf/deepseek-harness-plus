/**
 * External share links: management API, read-only viewer, render and data gateway.
 *
 * Trust model (see README「外链分享」):
 * - The Wanxiang gateway owns sign-in: a valid `dataops_dsh_session` cookie passes
 *   silently and arrives here as `Authorization: Bearer <caller DataOps JWT>`.
 *   A request without a usable JWT is redirected to the Wanxiang login entry.
 * - DataOps owns permanent authorization: the caller's own JWT is asked whether it
 *   has READ on the cockpit. A share token adds one derived authority on top —
 *   temporary READ for a signed-in account without a grant — and nothing else.
 * - The viewer is read-only: the share gateway proxies only `query`/`call-api`,
 *   never grants, metadata writes, export or HTML. A temporary viewer's iframe is
 *   injected with the share token as a placeholder, never the issuer's JWT; the
 *   gateway then serves data through the workspace credential the owner shared from.
 * - The copilot ask outlet (`/<token>/ask`) is read-only too: token-bound, rate-limited,
 *   scoped to the published snapshot's declared calibers, and audited without credentials.
 *
 * @module share-routes
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { ArtifactApi, DataOpsError, resolveCockpitAssetUrls } from './api.ts'
import { AskHttpError, fetchArtifactHtml, readAskRequest, runAsk, type AskRateLimiter, type AskRunDeps } from './ask.ts'
import type { Config } from './config.ts'
import { bearerToken, readJsonBody, requestOrigin, writeJson } from './http.ts'
import { ShareStore, shareStatus, type ShareDenyReason, type ShareRecord } from './shares.ts'
import { assertCockpitHtml, cockpitCsp, cockpitDocumentTheme, injectCockpitRuntime, isHostedCockpit } from './templates.ts'

/** Prefix of the browser-facing share viewer: `/<token>[/render|/gateway/…]`. */
export const SHARE_VIEW_PATH = '/dsh-artifact-app/share'
/** Prefix of the same-origin share management API used by the sidebar dialog. */
export const SHARES_API_PATH = '/dsh-artifact-app/shares'

/** Everything the share routes need from the plugin instance. */
export interface ShareRouteDeps {
  ctx: Context
  api: ArtifactApi
  store: ShareStore
  config: Config
  runtime: () => Promise<string>
  echarts: () => Promise<string>
  ask: AskRunDeps
  shareAskRate: AskRateLimiter
}

/** One management-API failure with an HTTP status. */
class ShareHttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = 'ShareHttpError'
  }
}

const TOKEN_PATTERN = /^[A-Za-z0-9._-]{1,1024}$/u
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u
const MAX_EXPIRY_SECONDS = 366 * 24 * 60 * 60
const MAX_USES = 1_000_000

/** The portal origin a browser reaches this workspace through. */
const portalOrigin = (request: IncomingMessage, config: Config): string =>
  (config.webBaseUrl.trim() || requestOrigin(request)).replace(/\/+$/u, '')

/** Absolute share URL for one token, on the portal origin so gateway SSO applies. */
const shareUrlFor = (request: IncomingMessage, config: Config, token: string): string =>
  portalOrigin(request, config) + SHARE_VIEW_PATH + '/' + token

/**
 * Send an unauthenticated viewer to the Wanxiang login entry.
 *
 * The gateway's cookie SSO already admitted signed-in browsers silently; this 302
 * covers the paths that reach the plugin without a usable DataOps session (direct
 * access, expired runtime token). `returnUrl` is the in-portal share path.
 */
const loginRedirect = (request: IncomingMessage, response: ServerResponse, config: Config, token: string): void => {
  const target = portalOrigin(request, config) + '/?returnUrl=' + encodeURIComponent(SHARE_VIEW_PATH + '/' + token)
  response.writeHead(302, { location: target, 'cache-control': 'no-store' })
  response.end()
}

const escapeHtml = (value: string): string =>
  value.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;')

/** Inline-script-safe JSON for the viewer shell config. */
const configJson = (value: unknown): string => JSON.stringify(value).replace(/</gu, '\\u003c')

/** HTTP status for one denial reason. */
const denyStatus = (reason: ShareDenyReason): number =>
  reason === 'unknown' ? 404 : reason === 'revoked' || reason === 'expired' || reason === 'exhausted' ? 410 : 403

const DENY_COPY: Record<ShareDenyReason, { title: string; detail: string }> = {
  malformed: { title: '链接无效', detail: '分享链接格式不正确，请向分享者索取新链接。' },
  signature: { title: '链接无效', detail: '分享链接签名校验失败，可能已被篡改。' },
  mismatch: { title: '链接无效', detail: '分享链接与驾驶舱不匹配。' },
  unknown: { title: '链接不存在或已失效', detail: '找不到该分享记录。链接可能已被删除，或由其他工作区签发（分享记录保存在签发工作区）。' },
  revoked: { title: '分享已吊销', detail: '分享者已吊销此外链，请联系分享者重新生成。' },
  expired: { title: '分享已过期', detail: '此外链已超过有效期，请联系分享者延长或重新生成。' },
  exhausted: { title: '打开次数已用完', detail: '此外链的可用次数已耗尽，请联系分享者调整次数限制。' },
}

/** One browser-facing denial page. */
const denyPage = (response: ServerResponse, status: number, title: string, detail: string): void => {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  response.end('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>' + escapeHtml(title) + '</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;'
    + 'background:#060a14;color:#e6edf7;font-family:Inter,"PingFang SC","Microsoft YaHei",system-ui,sans-serif}'
    + 'main{max-width:420px;padding:28px;text-align:center}h1{font-size:16px;margin:0 0 10px}p{font-size:12px;line-height:1.7;color:#9aa4b8;margin:0}</style></head>'
    + '<body><main data-share-deny="' + escapeHtml(title) + '"><h1>' + escapeHtml(title) + '</h1><p>' + escapeHtml(detail) + '</p></main></body></html>')
}

const reasonDenyPage = (response: ServerResponse, reason: ShareDenyReason): void => {
  const copy = DENY_COPY[reason]
  denyPage(response, denyStatus(reason), copy.title, copy.detail)
}

/** One share row as the management API and dialog read it. */
const shareView = (record: ShareRecord, token: string | null, url: string | null) => ({
  id: record.id,
  cockpitId: record.cockpitId,
  cockpitName: record.cockpitName,
  label: record.label,
  createdBy: record.createdBy,
  createdAt: record.createdAt,
  expiresAt: record.expiresAt,
  maxUses: record.maxUses,
  usedCount: record.usedCount,
  revokedAt: record.revokedAt,
  status: shareStatus(record),
  token,
  url,
})

/** Parse one JSON gateway body; a non-JSON body becomes an empty record. */
const parseBody = (text: string): Record<string, unknown> => {
  try {
    const parsed = JSON.parse(text) as unknown
    return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : {}
  } catch { return {} }
}

/** Read a nullable positive-integer limit from a management body. */
const readLimit = (value: unknown, field: string, max: number): number | null | undefined => {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > max) {
    throw new ShareHttpError(400, field + ' 必须是 1..' + String(max) + ' 的整数或 null')
  }
  return value
}

/**
 * Register the share management API and the share viewer routes.
 * @param deps - API client, share store, host config and runtime sources.
 */
export function registerShareRoutes(deps: ShareRouteDeps): void {
  const { ctx, api, store, config } = deps

  /** DataOps decides management rights; the plugin never replicates the grant policy. */
  const assertManage = async (cockpitId: string): Promise<void> => {
    const app = await api.getApp(cockpitId)
    if (app.canManage !== true) throw new ShareHttpError(403, '仅所有者或持有 MANAGE 授权的账号可以管理分享')
  }

  /** Audit actor for management ops: the workspace principal, best-effort. */
  const workspaceActor = async (): Promise<string | null> => {
    try { return (await api.me()).user?.id ?? null } catch { return null }
  }

  const managementError = (response: ServerResponse, error: unknown): void => {
    if (error instanceof ShareHttpError) { writeJson(response, error.status, { error: error.message }); return }
    if (error instanceof DataOpsError) { writeJson(response, error.status, { error: error.message }); return }
    writeJson(response, 500, { error: error instanceof Error ? error.message : String(error) })
  }

  // Management API: the sidebar dialog generates, lists, edits and revokes links.
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: SHARES_API_PATH,
    handler: async (request, response) => {
      try {
        const url = new URL(request.url ?? '/', 'http://dsh.internal')
        const rest = url.pathname.slice(SHARES_API_PATH.length).replace(/^\/+/u, '')
        const method = (request.method ?? 'GET').toUpperCase()

        if (rest === '') {
          if (method === 'GET') {
            const cockpitId = url.searchParams.get('cockpitId') ?? ''
            if (!ID_PATTERN.test(cockpitId)) throw new ShareHttpError(400, 'cockpitId 必填')
            await assertManage(cockpitId)
            const records = await store.list(cockpitId)
            const items = []
            for (const record of records) {
              const revoked = record.revokedAt !== null
              const token = revoked ? null : await store.sign(record)
              items.push(shareView(record, token, token === null ? null : shareUrlFor(request, config, token)))
            }
            writeJson(response, 200, { items, audit: await store.auditTail(cockpitId, 30) })
            return
          }
          if (method === 'POST') {
            const body = await readJsonBody(request, 64 * 1024)
            const cockpitId = typeof body.cockpitId === 'string' ? body.cockpitId.trim() : ''
            if (!ID_PATTERN.test(cockpitId)) throw new ShareHttpError(400, 'cockpitId 必填')
            const app = await api.getApp(cockpitId)
            if (app.canManage !== true) throw new ShareHttpError(403, '仅所有者或持有 MANAGE 授权的账号可以生成分享')
            if (app.status !== 'PUBLISHED' || app.publishedVersion <= 0) {
              throw new ShareHttpError(409, '仅已发布的驾驶舱可以生成外链分享')
            }
            const seconds = readLimit(body.expiresInSeconds, 'expiresInSeconds', MAX_EXPIRY_SECONDS)
            const maxUses = readLimit(body.maxUses, 'maxUses', MAX_USES)
            const label = typeof body.label === 'string' ? body.label.trim().slice(0, 200) : ''
            const record = await store.create({
              cockpitId,
              cockpitName: app.name,
              createdBy: await workspaceActor() ?? 'unknown',
              expiresAt: seconds === undefined || seconds === null ? null : Date.now() + seconds * 1000,
              maxUses: maxUses === undefined ? null : maxUses,
              label,
            })
            const token = await store.sign(record)
            await store.audit({ event: 'create', shareId: record.id, cockpitId, actor: record.createdBy, detail: '生成外链' })
            writeJson(response, 200, { share: shareView(record, token, shareUrlFor(request, config, token)), token, url: shareUrlFor(request, config, token) })
            return
          }
          writeJson(response, 405, { error: 'GET/POST only' })
          return
        }

        if (!ID_PATTERN.test(rest)) throw new ShareHttpError(404, '分享不存在')
        const record = await store.get(rest)
        if (record === undefined) throw new ShareHttpError(404, '分享不存在')
        await assertManage(record.cockpitId)

        if (method === 'PATCH') {
          const body = await readJsonBody(request, 64 * 1024)
          const patch: { expiresAt?: number | null; maxUses?: number | null; label?: string } = {}
          if ('expiresAt' in body) {
            if (body.expiresAt !== null && (typeof body.expiresAt !== 'number' || !Number.isFinite(body.expiresAt))) {
              throw new ShareHttpError(400, 'expiresAt 必须是毫秒时间戳或 null')
            }
            patch.expiresAt = body.expiresAt as number | null
          }
          if ('maxUses' in body) {
            const maxUses = readLimit(body.maxUses, 'maxUses', MAX_USES)
            if (maxUses === undefined) throw new ShareHttpError(400, 'maxUses 必填')
            patch.maxUses = maxUses
          }
          if ('label' in body) {
            if (typeof body.label !== 'string') throw new ShareHttpError(400, 'label 必须是字符串')
            patch.label = body.label.trim().slice(0, 200)
          }
          if (Object.keys(patch).length === 0) throw new ShareHttpError(400, '至少需要一个要修改的字段')
          const updated = await store.update(rest, patch)
          if (updated === undefined) throw new ShareHttpError(404, '分享不存在')
          const token = updated.revokedAt !== null ? null : await store.sign(updated)
          await store.audit({ event: 'update', shareId: rest, cockpitId: record.cockpitId, actor: await workspaceActor(), detail: '修改有效期/次数/备注' })
          writeJson(response, 200, { share: shareView(updated, token, token === null ? null : shareUrlFor(request, config, token)) })
          return
        }
        if (method === 'DELETE') {
          const revoked = await store.revoke(rest)
          await store.audit({ event: 'revoke', shareId: rest, cockpitId: record.cockpitId, actor: await workspaceActor(), detail: '吊销外链' })
          writeJson(response, 200, { success: true, share: revoked === undefined ? null : shareView(revoked, null, null) })
          return
        }
        writeJson(response, 405, { error: 'PATCH/DELETE only' })
      } catch (error) {
        managementError(response, error)
      }
    },
  }), 'artifact-app: share management route')

  // Share viewer: entry page, sandboxed render and the read-only data gateway.
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: SHARE_VIEW_PATH,
    handler: async (request, response) => {
      const url = new URL(request.url ?? '/', 'http://dsh.internal')
      const rest = url.pathname.slice(SHARE_VIEW_PATH.length).replace(/^\/+/u, '')
      const segments = rest.split('/')
      const token = segments[0] ?? ''
      if (!TOKEN_PATTERN.test(token)) {
        denyPage(response, 404, '链接无效', '分享链接格式不正确。')
        return
      }
      const method = (request.method ?? 'GET').toUpperCase()
      try {
        if (segments.length === 1) {
          if (method !== 'GET') { writeJson(response, 405, { error: 'GET only' }); return }
          await shareEntry(request, response, token)
          return
        }
        if (segments.length === 2 && segments[1] === 'render') {
          if (method !== 'GET') { writeJson(response, 405, { error: 'GET only' }); return }
          await shareRender(request, response, token)
          return
        }
        if (segments.length === 2 && segments[1] === 'ask') {
          if (method !== 'POST') { writeJson(response, 405, { error: 'POST only' }); return }
          try {
            await shareAsk(request, response, token)
          } catch (error) {
            if (response.headersSent) { response.end(); return }
            if (error instanceof AskHttpError) { writeJson(response, error.status, { error: error.message }); return }
            if (error instanceof DataOpsError) { writeJson(response, error.status, { error: error.message }); return }
            writeJson(response, 502, { error: error instanceof Error ? error.message : String(error) })
          }
          return
        }
        if (segments.length >= 2 && segments[1] === 'gateway') {
          const gatewayPath = segments.slice(2).join('/')
          const match = /^api\/artifact-apps\/([^/]+)\/(query|call-api)$/u.exec(gatewayPath)
          if (match === null || method !== 'POST') {
            writeJson(response, 403, { error: '分享网关只代理驾驶舱取数接口（query/call-api）' })
            return
          }
          try {
            await shareGateway(request, response, token, match[1]!, match[2]!)
          } catch (error) {
            writeJson(response, 502, { error: error instanceof Error ? error.message : String(error) })
          }
          return
        }
        denyPage(response, 404, '链接无效', '分享地址不存在。')
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        denyPage(response, 502, '驾驶舱加载失败', message)
      }
    },
  }), 'artifact-app: share viewer route')

  /** Top-level open: sign-in check, token redemption, READ check, read-only shell. */
  async function shareEntry(request: IncomingMessage, response: ServerResponse, token: string): Promise<void> {
    const jwt = bearerToken(request)
    if (jwt === null) {
      await store.audit({ event: 'deny', shareId: null, cockpitId: null, actor: null, detail: 'no-session' })
      loginRedirect(request, response, config, token)
      return
    }
    // The caller's own JWT is the identity: asking DataOps validates the session and
    // yields the principal. A 401 here means the Wanxiang session ended → login.
    const me = await api.gateway('/api/auth/me', { method: 'GET' }, 'Bearer ' + jwt)
    if (me.status === 401) {
      await store.audit({ event: 'deny', shareId: null, cockpitId: null, actor: null, detail: 'session-expired' })
      loginRedirect(request, response, config, token)
      return
    }
    if (me.status !== 200) {
      denyPage(response, 502, '身份校验失败', 'DataOps 返回 HTTP ' + String(me.status))
      return
    }
    const meUser = parseBody(me.body).user
    const actorId = typeof meUser === 'object' && meUser !== null && typeof (meUser as Record<string, unknown>).id === 'string'
      ? (meUser as Record<string, unknown>).id as string
      : null

    const redeemed = await store.consume(token)
    if (!redeemed.ok) {
      await store.audit({ event: 'deny', shareId: null, cockpitId: null, actor: actorId, detail: redeemed.reason })
      reasonDenyPage(response, redeemed.reason)
      return
    }
    const { record } = redeemed

    let app
    try {
      app = await api.getApp(record.cockpitId)
    } catch (error) {
      if (error instanceof DataOpsError && error.status === 404) {
        await store.audit({ event: 'deny', shareId: record.id, cockpitId: record.cockpitId, actor: actorId, detail: 'cockpit-gone' })
        denyPage(response, 410, '驾驶舱已删除', '分享的驾驶舱已被删除，外链随之失效。')
        return
      }
      throw error
    }
    if (app.publishedVersion <= 0) {
      await store.audit({ event: 'deny', shareId: record.id, cockpitId: record.cockpitId, actor: actorId, detail: 'not-published' })
      denyPage(response, 409, '驾驶舱未发布', '分享的驾驶舱没有已发布版本。')
      return
    }

    // Permanent READ is decided by DataOps with the caller's own JWT; without it the
    // redeemed share token is the temporary READ authority.
    const detail = await api.gateway('/api/artifact-apps/' + encodeURIComponent(record.cockpitId), { method: 'GET' }, 'Bearer ' + jwt)
    if (detail.status !== 200 && detail.status !== 403 && detail.status !== 404) {
      await store.audit({ event: 'deny', shareId: record.id, cockpitId: record.cockpitId, actor: actorId, detail: 'read-check-failed:' + String(detail.status) })
      denyPage(response, 502, '权限校验失败', 'DataOps 返回 HTTP ' + String(detail.status))
      return
    }
    const via = detail.status === 200 ? 'grant' : 'share'
    await store.audit({ event: 'open', shareId: record.id, cockpitId: record.cockpitId, actor: actorId, detail: 'via=' + via })

    // A granted viewer queries as itself; a temporary viewer's iframe only ever holds
    // the share token placeholder — the gateway serves data via the workspace credential.
    const dataToken = via === 'grant' ? jwt : token
    const gatewayBaseUrl = SHARE_VIEW_PATH + '/' + token + '/gateway/api/artifact-apps'
    // 相对路径：viewer 文档位于 <mount>/dsh-artifact-app/share/<token>，其目录是
    // .../share/；相对 src 让 iframe 继承门户 per-tab 挂载前缀（/dsh/t/<token>/），
    // 根绝对路径会在同源代理下丢失前缀与路由令牌。
    const renderPath = token + '/render'
    // 托管外部 BI（artifact-app-hosted meta）：入口页必须是纯全幅 iframe，
    // 无品牌顶栏、无「只读分享」badge、无 copilot——忠实外部系统原生 UI，不夹杂壳私货。
    const published = await api.getAppHtml(record.cockpitId, app.publishedVersion)
    if (isHostedCockpit(published.html)) {
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; frame-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
      })
      response.end('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        + '<title>' + escapeHtml(app.name) + '</title><style>'
        + 'html,body{margin:0;padding:0;height:100%;overflow:hidden}'
        + 'iframe{display:block;width:100%;height:100%;border:0}</style></head>'
        // allow-forms：外部 BI 登录表单需要同源代理页内提交（sandbox 传播到嵌套 iframe）。
        + '<body><iframe id="cockpit-frame" src="' + escapeHtml(renderPath) + '" sandbox="allow-scripts allow-same-origin allow-forms" allow="fullscreen" title="' + escapeHtml(app.name) + '"></iframe></body></html>')
      return
    }
    // 正文声明的主题决定壳与运行时配置；未声明的存量驾驶舱保持深色。
    const theme = cockpitDocumentTheme(published.html)
    const shellConfig = configJson({
      artifactId: record.cockpitId,
      token: dataToken,
      gatewayBaseUrl,
      refreshIntervalSeconds: app.refreshIntervalSeconds ?? 300,
      keepConnection: false,
      locale: 'zh-CN',
      theme,
    })
    // 壳配色跟随正文声明的主题：浅色正文不再被深色壳包边。
    const shell = theme === 'light'
      ? { bg: '#f5f7fb', text: '#1f2937', bar: '#ffffff', border: 'rgba(16,24,40,.08)', badgeBg: 'rgba(37,99,235,.12)', badgeText: '#2563eb' }
      : { bg: '#060a14', text: '#e6edf7', bar: '#0b101c', border: 'rgba(255,255,255,.08)', badgeBg: 'rgba(122,170,255,.16)', badgeText: '#7aaaff' }
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; frame-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
    })
    response.end('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
      + '<title>' + escapeHtml(app.name) + ' · 驾驶舱分享</title><style>'
      + 'html,body{margin:0;height:100%;background:' + shell.bg + ';color:' + shell.text + ';font-family:Inter,"PingFang SC","Microsoft YaHei",system-ui,sans-serif}'
      + 'body{display:flex;flex-direction:column}.bar{flex:none;display:flex;align-items:center;gap:8px;height:40px;padding:0 14px;'
      + 'border-bottom:1px solid ' + shell.border + ';background:' + shell.bar + '}.name{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
      + '.badge{flex:none;font-size:10px;padding:2px 8px;border-radius:999px;background:' + shell.badgeBg + ';color:' + shell.badgeText + '}'
      + 'iframe{flex:1;min-height:0;width:100%;border:0;display:block;background:' + shell.bg + '}</style></head>'
      + '<body><header class="bar"><span class="name">' + escapeHtml(app.name) + '</span><span class="badge">只读分享</span></header>'
      // allow-forms：驾驶舱正文可内嵌带登录表单的同源代理页（/bi-proxy/ BI 登录门）；
      // sandbox 标志会传播到嵌套 iframe，缺 allow-forms 时表单提交被浏览器拦死，
      // 表现为「登录按钮点不动」（onsubmit 先禁用按钮，提交又被拦）。
      + '<iframe id="cockpit-frame" src="' + escapeHtml(renderPath) + '" sandbox="allow-scripts allow-same-origin allow-forms" allow="fullscreen" title="驾驶舱"></iframe>'
      + '<script src="../copilot.js"></script>'
      + '<script>(function(){var frame=document.getElementById("cockpit-frame");var config=' + shellConfig + ';var ack=false;'
      // 门户把分享页挂在 per-tab 前缀（/dsh/t/<token>/）下时，iframe 的 gateway 地址也要沿用同一前缀。
      + 'var mount=(function(){var p=window.location.pathname;var at=p.indexOf("/dsh-artifact-app/");return at>0?p.slice(0,at):"";})();'
      + 'if(mount&&config.gatewayBaseUrl&&config.gatewayBaseUrl.charAt(0)==="/"){config.gatewayBaseUrl=mount+config.gatewayBaseUrl;}'
      + 'var renderSrc=frame.getAttribute("src");'
      + 'function send(){if(frame.contentWindow){frame.contentWindow.postMessage({source:"dataops-artifact-host",type:"config",payload:config},"*");}}'
      + 'function owned(event){if(event.source===frame.contentWindow){return true;}'
      + 'try{if(event.source&&event.source.frameElement===frame){return true;}}catch(err){}'
      + 'return event.origin===window.location.origin;}'
      + 'window.addEventListener("message",function(event){if(!owned(event)){return;}'
      + 'var data=event.data;if(!data||data.source!=="dataops-artifact-app"){return;}'
      + 'if(data.type==="ready"){ack=true;send();}else if(data.type==="hello"){send();}'
      + 'else if(data.type==="token:expired"){frame.src=renderSrc+(renderSrc.indexOf("?")===-1?"?":"&")+"r="+Date.now();}});'
      + 'frame.addEventListener("load",function(){send();});send();'
      + '[300,900,1800].forEach(function(delay){setTimeout(function(){if(!ack){send();}},delay);});'
      + 'if(window.__dshCockpitCopilot&&frame&&frame.parentElement){window.__dshCockpitCopilot.mount({frame:frame,container:frame.parentElement,artifactId:' + configJson(record.cockpitId) + ',askUrl:' + configJson(token + '/ask') + ',webMcp:false});}'
      + '})();</script></body></html>')
  }

  /** Sandboxed cockpit document for one share; never counts a use. */
  async function shareRender(request: IncomingMessage, response: ServerResponse, token: string): Promise<void> {
    const peeked = await store.peek(token)
    if (!peeked.ok) {
      await store.audit({ event: 'deny', shareId: null, cockpitId: null, actor: null, detail: peeked.reason + ':render' })
      reasonDenyPage(response, peeked.reason)
      return
    }
    const { record } = peeked
    let app
    try {
      app = await api.getApp(record.cockpitId)
    } catch (error) {
      if (error instanceof DataOpsError && error.status === 404) {
        denyPage(response, 410, '驾驶舱已删除', '分享的驾驶舱已被删除，外链随之失效。')
        return
      }
      throw error
    }
    if (app.publishedVersion <= 0) {
      denyPage(response, 409, '驾驶舱未发布', '分享的驾驶舱没有已发布版本。')
      return
    }
    // Always the published snapshot, fetched with the workspace credential: the
    // issuer's authority is what the share token delegates for this read.
    const body = await api.getAppHtml(record.cockpitId, app.publishedVersion)
    assertCockpitHtml(body.html, config.htmlMaxBytes)
    // 托管纯嵌入：正文原样透传，不注入主题重置/SDK/ECharts，视觉与直连外部系统一致。
    if (isHostedCockpit(body.html)) {
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': cockpitCsp(requestOrigin(request)),
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
      })
      response.end(body.html)
      return
    }
    const resolved = await resolveCockpitAssetUrls(api, body.html, body.templateId ?? undefined)
    const withRuntime = injectCockpitRuntime(resolved, {
      runtimeJs: await deps.runtime(),
      ...(config.injectRuntime ? { echartsJs: await deps.echarts() } : {}),
      theme: cockpitDocumentTheme(resolved),
    })
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': cockpitCsp(requestOrigin(request)),
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    })
    response.end(withRuntime)
  }

  /** Read-only data outlet for one share: query/call-api only, bound to the shared cockpit. */
  async function shareGateway(request: IncomingMessage, response: ServerResponse, token: string, cockpitId: string, operation: string): Promise<void> {
    const peeked = await store.peek(token)
    if (!peeked.ok) {
      writeJson(response, denyStatus(peeked.reason), { error: DENY_COPY[peeked.reason].title })
      return
    }
    if (peeked.record.cockpitId !== cockpitId) {
      writeJson(response, 403, { error: '分享令牌与驾驶舱不匹配' })
      return
    }
    const rawBody = await readJsonBody(request, 1024 * 1024)
    const bodyToken = typeof rawBody.__dataopsToken === 'string' ? rawBody.__dataopsToken : undefined
    delete rawBody.__dataopsToken
    const forwardedHeader = request.headers['x-dataops-token']
    const forwarded = (typeof forwardedHeader === 'string' && forwardedHeader.trim() !== '')
      ? forwardedHeader.trim()
      : bodyToken
    // The temporary viewer's placeholder is the share token itself: it must never be
    // forwarded to DataOps as a Bearer. Serve those calls with the workspace credential.
    let authorization: string | undefined
    if (forwarded !== undefined && forwarded !== '' && forwarded !== token) {
      authorization = 'Bearer ' + forwarded
    } else {
      try { authorization = 'Bearer ' + await api.token() } catch { /* let DataOps answer 401 */ }
    }
    const result = await api.gateway(
      '/api/artifact-apps/' + encodeURIComponent(cockpitId) + '/' + operation,
      { method: 'POST', body: JSON.stringify(rawBody) },
      authorization,
    )
    response.writeHead(result.status, {
      'content-type': result.contentType,
      'cache-control': 'no-store',
    })
    response.end(result.body)
  }

  /** Read-only copilot ask for one share: token-bound, rate-limited, issuer credential serves data. */
  async function shareAsk(request: IncomingMessage, response: ServerResponse, token: string): Promise<void> {
    const peeked = await store.peek(token)
    if (!peeked.ok) {
      await store.audit({ event: 'deny', shareId: null, cockpitId: null, actor: null, detail: peeked.reason + ':ask' })
      writeJson(response, denyStatus(peeked.reason), { error: DENY_COPY[peeked.reason].title })
      return
    }
    const { record } = peeked
    if (!deps.shareAskRate.take('share:' + token)) {
      writeJson(response, 429, { error: '提问过于频繁，请稍后再试' })
      return
    }
    const body = await readJsonBody(request, 64 * 1024)
    const ask = readAskRequest(body)
    if (ask.artifactId !== record.cockpitId) {
      writeJson(response, 403, { error: '分享令牌与驾驶舱不匹配' })
      return
    }
    const app = await api.getApp(record.cockpitId)
    if (app.publishedVersion <= 0) {
      writeJson(response, 409, { error: '分享的驾驶舱没有已发布版本' })
      return
    }
    const html = await fetchArtifactHtml(api, record.cockpitId, app.publishedVersion)
    const authorization = 'Bearer ' + await api.token()
    await runAsk(deps.ask, {
      request,
      response,
      html,
      authorization,
      ask,
      audit: (detail) => {
        void store.audit({ event: 'ask', shareId: record.id, cockpitId: record.cockpitId, actor: null, detail })
      },
    })
  }
}
