// WeChat connector UI acceptance on the isolated :3091 carrier (web profile +
// wechat-connector-overlay). The mock WeChatFerry service (fixture) stands in
// for the Windows side; the task drives the real Connectors tab, the connector
// page, the master switch, the whitelist, the QR state, the version-pin refusal,
// and the emergency stop. Kit globals come from the generated run-ego entry.
import { acknowledgeOverlays, cleanupBackdrop, waitForText } from '../scripts/deploy/verify-kit/ego-page.mjs'
const { test } = globalThis.__VERIFY_KIT__

const MOCK = 'http://127.0.0.1:8799'
const TAB = ['连接器', 'Connectors']
const SWITCH_ON = ['总闸（kill switch）', 'Master switch (kill switch)']

async function clearOverlays(page) {
  await acknowledgeOverlays(page, { rounds: 2 })
  await cleanupBackdrop(page)
}

async function bodyHead(page, n = 400) {
  return page.evaluate(limit => (document.body.innerText || '').replace(/\s+/gu, ' ').slice(0, limit), n)
}

async function control(patch) {
  const response = await fetch(`${MOCK}/__control`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) throw new Error(`mock control failed: HTTP ${String(response.status)}`)
  return response.json()
}

async function clickByText(page, texts, selector = 'button, [role="switch"], [role="tab"]') {
  const hit = await page.evaluate(({ labels, sel }) => {
    const el = [...document.querySelectorAll(sel)].find(node => labels.includes((node.textContent || '').trim())
      || labels.includes(node.getAttribute('aria-label') ?? ''))
    if (!el) return false
    el.click()
    return true
  }, { labels: texts, sel: selector })
  if (!hit) throw new Error(`no clickable [${texts.join('|')}]; body head: ${await bodyHead(page)}`)
}

async function openConnectors(page, flows) {
  await clearOverlays(page)
  await flows.navPlugins(page)
  await page.waitForTimeout(1500)
  // A previously opened bundle page replaces the tab lists; Back returns to them.
  await page.evaluate(() => {
    const back = [...document.querySelectorAll('button')].find(node => ['返回', 'Back'].includes((node.textContent || '').trim()))
    back?.click()
  })
  await page.waitForTimeout(800)
  await clickByText(page, TAB, '[role="tab"]')
  await page.waitForSelector('[data-connectors]', { timeout: 30000 })
  await page.waitForTimeout(1500)
}

async function openConnectorPage(page, flows) {
  await openConnectors(page, flows)
  const opened = await page.evaluate(() => {
    const row = document.querySelector('[data-connector="wechat"]')
    const button = [...(row?.querySelectorAll('button') ?? [])]
      .find(node => /^(打开|Open)/u.test(node.getAttribute('aria-label') ?? ''))
    if (!button) return false
    button.click()
    return true
  })
  if (!opened) throw new Error(`wechat row open button not found; body head: ${await bodyHead(page)}`)
  await page.waitForSelector('[data-wechat-section]', { timeout: 30000 })
}

test('connectors tab lists the WeChat row with its risk disclosure', async ({ page, flows, shot }) => {
  await openConnectors(page, flows)
  await page.waitForSelector('[data-connector="wechat"]', { timeout: 20000 })
  const text = await page.evaluate(() => document.querySelector('[data-connector="wechat"]')?.innerText ?? '')
  if (!text.includes('微信') && !text.includes('WeChat')) throw new Error(`row title missing: ${text}`)
  if (!text.includes('封号') && !text.includes('ban')) throw new Error(`risk disclosure missing from row: ${text}`)
  await shot.set({ name: 'wechat-01-connectors-list' })
})

test('connector page shows the risk banner, config form, and stopped state', async ({ page, flows, shot }) => {
  await openConnectorPage(page, flows)
  await waitForText(page, ['风险告知', 'Risk disclosure'])
  await waitForText(page, ['未启用', 'Not enabled'])
  const endpoint = await page.evaluate(() => document.querySelector('#dsh-wechat-endpoint')?.value ?? '')
  if (!endpoint.includes('8799')) throw new Error(`endpoint not preconfigured: ${endpoint}`)
  await shot.set({ name: 'wechat-02-connect-page-stopped' })
})

test('master switch starts the bridge against the mock service', async ({ page, flows, shot }) => {
  await openConnectorPage(page, flows)
  await clickByText(page, SWITCH_ON, '[role="switch"]')
  await waitForText(page, ['运行中', 'Running'], { timeout: 45000 })
  await waitForText(page, ['验收牺牲号'])
  await shot.set({ name: 'wechat-03-running' })
})

test('whitelist adds a mock group and shows its session state', async ({ page, flows, shot }) => {
  await openConnectorPage(page, flows)
  await waitForText(page, ['运行中', 'Running'], { timeout: 45000 })
  await clickByText(page, ['加入白名单', 'Whitelist'])
  await page.waitForSelector('[data-wechat-group="acceptance-group-1@chatroom"]', { timeout: 20000 })
  await waitForText(page, ['未创建', 'not created'])
  await shot.set({ name: 'wechat-04-whitelist' })
})

test('logged-out state shows the login QR', async ({ page, flows, shot }) => {
  await control({ loggedIn: false })
  await openConnectorPage(page, flows)
  await waitForText(page, ['扫码登录', 'Scan to log in'], { timeout: 45000 })
  await page.waitForSelector('[data-wechat-section] img', { timeout: 20000 })
  await shot.set({ name: 'wechat-05-login-qr' })
  await control({ loggedIn: true })
})

test('version mismatch refuses bridging with recovery guidance', async ({ page, flows, shot }) => {
  await control({ wechatVersion: '4.0.0' })
  await openConnectorPage(page, flows)
  await waitForText(page, ['版本不符', 'Version mismatch'], { timeout: 45000 })
  await waitForText(page, ['3.9.12.51'])
  await shot.set({ name: 'wechat-06-version-mismatch' })
  await control({ wechatVersion: '3.9.12.51' })
})

test('emergency stop kills the service side and stops the bridge', async ({ page, flows, shot }) => {
  await openConnectorPage(page, flows)
  await waitForText(page, ['运行中', 'Running'], { timeout: 45000 })
  await clickByText(page, ['紧急停止（服务侧）', 'Emergency stop (service side)'])
  await waitForText(page, ['已停止', 'Stopped', '未启用', 'Not enabled'])
  let controlState = await control({})
  for (let i = 0; i < 20 && controlState.state.killSwitch !== true; i += 1) {
    await page.waitForTimeout(500)
    controlState = await control({})
  }
  if (controlState.state.killSwitch !== true) {
    const diagnostics = await page.evaluate(async () => {
      const status = await fetch('/api/wechat/status').then(r => r.json())
      const config = await fetch('/api/wechat/config').then(r => r.json())
      return { status, config }
    })
    throw new Error(`service kill switch not set; diagnostics: ${JSON.stringify(diagnostics).slice(0, 600)}`)
  }
  await shot.set({ name: 'wechat-07-emergency-stop' })
})
