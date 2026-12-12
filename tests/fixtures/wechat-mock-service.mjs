/**
 * Mock WeChatFerry bridge service for UI acceptance: implements the windows/
 * contract (status/groups/login-qr/events/send/kill) with bearer-token auth,
 * plus a loopback-only /__control endpoint the ego task uses to drive login,
 * version, and inbound-event states. Fixture values only; no real account.
 */
import { createServer } from 'node:http'

const TOKEN = 'acceptance-token'
/** A 1x1 transparent PNG stands in for the login QR. */
const QR_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

export function startMockWeChatService(port = 8799) {
  const state = {
    loggedIn: true,
    wechatVersion: '3.9.12.51',
    wcfVersion: '39.5.2',
    killSwitch: false,
    events: [],
    sent: [],
    groups: [
      { roomId: 'acceptance-group-1@chatroom', name: '验收测试群一', memberCount: 3 },
      { roomId: 'acceptance-group-2@chatroom', name: '验收测试群二', memberCount: 5 },
    ],
  }
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://placeholder')
    const json = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify(value))
    }
    const readBody = () => new Promise((resolve) => {
      const chunks = []
      req.on('data', chunk => chunks.push(chunk))
      req.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { resolve({}) }
      })
    })
    void (async () => {
      if (url.pathname === '/__control') {
        const body = await readBody()
        if (typeof body.loggedIn === 'boolean') state.loggedIn = body.loggedIn
        if (typeof body.wechatVersion === 'string') state.wechatVersion = body.wechatVersion
        if (typeof body.killSwitch === 'boolean') state.killSwitch = body.killSwitch
        if (body.pushEvent) state.events.push({ ...body.pushEvent })
        json(200, { ok: true, state: { loggedIn: state.loggedIn, wechatVersion: state.wechatVersion, killSwitch: state.killSwitch, events: state.events.length, sent: state.sent.length } })
        return
      }
      if ((req.headers.authorization ?? '') !== `Bearer ${TOKEN}`) {
        json(401, { error: 'unauthorized' })
        return
      }
      switch (url.pathname) {
        case '/status':
          json(200, {
            service: 'wechat-bridge-mock', mode: 'wcf', wechatVersion: state.wechatVersion, wcfVersion: state.wcfVersion,
            loggedIn: state.loggedIn, wxid: state.loggedIn ? 'wxid_acceptance_bot' : '', nickname: state.loggedIn ? '验收牺牲号' : '', killSwitch: state.killSwitch,
          })
          return
        case '/groups':
          json(200, state.loggedIn ? state.groups : [])
          return
        case '/login/qr':
          json(200, { qrBase64: QR_BASE64 })
          return
        case '/events': {
          const cursor = Number(url.searchParams.get('cursor') ?? '0')
          await new Promise(resolve => setTimeout(resolve, 300))
          json(200, { events: state.events.slice(cursor), nextCursor: String(state.events.length) })
          return
        }
        case '/send': {
          const body = await readBody()
          if (state.killSwitch) { json(200, { ok: false, error: 'service kill switch engaged' }); return }
          state.sent.push(body)
          json(200, { ok: true, msgId: `mock-out-${String(state.sent.length)}` })
          return
        }
        case '/kill': {
          const body = await readBody()
          state.killSwitch = body.enabled === true
          json(200, { ok: true })
          return
        }
        default:
          json(404, { error: 'unknown route' })
      }
    })()
  })
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      resolve({
        state,
        port,
        close: () => new Promise(done => server.close(() => done())),
      })
    })
  })
}
