// Four-style cockpit acceptance on the isolated :3091 carrier, through the share
// viewer shell (no better-sidebar needed on the web profile). The runner published
// the four style skeletons plus one undeclared-theme legacy cockpit and wrote
// apps.json; this task creates one share per cockpit, opens it with the caller's
// JWT in Authorization (the Wanxiang gateway's cookie-SSO injection stand-in), and
// asserts the rendered theme, palette and shell. Screenshots archive locally only.
import { readFileSync } from 'node:fs'
import { wslToUnc } from '../scripts/deploy/verify-kit/paths.mjs'
const { test } = globalThis.__VERIFY_KIT__

const APPS_FILE = process.env.DSH_EVIDENCE_DIR ?? '/root/.dsh/evidence/cockpit-styles-3091'
const { apps } = JSON.parse(readFileSync(wslToUnc(APPS_FILE + '/apps.json', 'Ubuntu-24.04'), 'utf8'))

/** Wait until the share iframe document rendered its demo charts (or the legacy marker). */
async function waitForFrameDocument(page, kind) {
  for (let i = 0; i < 40; i++) {
    const state = await page.evaluate(k => {
      const frame = document.getElementById('cockpit-frame')
      const doc = frame && frame.contentDocument
      if (!doc || !doc.documentElement || !doc.body) return { ready: false }
      const ready = k === 'legacy'
        ? (doc.body.textContent || '').includes('legacy')
        : doc.querySelectorAll('canvas').length >= 4
      return {
        ready,
        theme: doc.documentElement.getAttribute('data-artifact-theme'),
        bodyBg: getComputedStyle(doc.body).backgroundColor,
        canvases: doc.querySelectorAll('canvas').length,
        shellBg: getComputedStyle(document.body).backgroundColor,
        badge: (document.querySelector('.badge') || {}).textContent || null,
      }
    }, kind)
    if (state.ready) return state
    await page.waitForTimeout(700)
  }
  throw new Error('share iframe document did not render (' + kind + ')')
}

test('share shell renders every style with its declared theme and keeps legacy dark', async ({ page, shot, target }) => {
  const tokenResponse = await page.evaluate(async () => {
    const r = await fetch('/dsh-artifact-app/token', { headers: { accept: 'application/json' } })
    return { status: r.status, body: await r.json() }
  })
  if (tokenResponse.status !== 200 || typeof tokenResponse.body.token !== 'string') throw new Error('workspace token unavailable: ' + JSON.stringify(tokenResponse).slice(0, 200))
  // 生产里万相网关按 cookie 注入调用者 JWT；隔离靶机无网关，用等价的请求头站位。
  await page.cdp('Network.setExtraHTTPHeaders', { headers: { Authorization: 'Bearer ' + tokenResponse.body.token } })
  const origin = new URL(target.url).origin
  const results = []
  for (const app of apps) {
    const created = await page.evaluate(async cockpitId => {
      const r = await fetch('/dsh-artifact-app/shares', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ cockpitId }),
      })
      return { status: r.status, body: await r.json() }
    }, app.cockpitId)
    if (created.status !== 200 || typeof created.body.token !== 'string') throw new Error(`share create failed for ${app.id}: ` + JSON.stringify(created).slice(0, 240))
    await page.goto(origin + '/dsh-artifact-app/share/' + created.body.token, { waitUntil: 'load', timeout: 45000 })
    const state = await waitForFrameDocument(page, app.kind)
    console.log(`[styles] ${app.id}:`, JSON.stringify(state))
    if (state.theme !== app.theme) throw new Error(`${app.id}: runtime theme is ${state.theme}, expected ${app.theme}`)
    if (state.bodyBg !== app.bodyBg) throw new Error(`${app.id}: document body background is ${state.bodyBg}, expected ${app.bodyBg}`)
    const shellBg = app.theme === 'light' ? 'rgb(245, 247, 251)' : 'rgb(6, 10, 20)'
    if (state.shellBg !== shellBg) throw new Error(`${app.id}: share shell background is ${state.shellBg}, expected ${shellBg}`)
    if (state.badge !== '只读分享') throw new Error(`${app.id}: share badge missing`)
    await page.waitForTimeout(800)
    await shot.set({ name: `style-${app.id}`, viewports: ['desktop'], fullPage: false })
    results.push({ id: app.id, theme: state.theme, bodyBg: state.bodyBg, shellBg: state.shellBg })
  }
  console.log('STYLE-RESULTS:', JSON.stringify(results))
}, { timeout: 420000 })
