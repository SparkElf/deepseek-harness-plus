// GIF storyboard capture for the WeChat connector GUI: five verified states from
// one isolated :3091 run, desktop viewport only, no mock transport. The bridge
// failure state is real (the configured endpoint has no listener). Kit globals
// come from the generated run-ego entry; frames land in the run dir for encoding.
import { acknowledgeOverlays, cleanupBackdrop, waitForText } from '../scripts/deploy/verify-kit/ego-page.mjs'
import { shotSet } from '../scripts/deploy/verify-kit/shot.mjs'
import { join } from 'node:path'
const { test } = globalThis.__VERIFY_KIT__

const TAB = ['连接器', 'Connectors']
const SWITCH = ['总闸（kill switch）', 'Master switch (kill switch)']

async function openConnectors(page, flows) {
  await acknowledgeOverlays(page, { rounds: 2 })
  await cleanupBackdrop(page)
  await flows.navPlugins(page)
  await page.waitForTimeout(1500)
  await page.evaluate(() => {
    const back = [...document.querySelectorAll('button')].find(node => ['返回', 'Back'].includes((node.textContent || '').trim()))
    back?.click()
  })
  await page.waitForTimeout(800)
  const hit = await page.evaluate(labels => {
    const el = [...document.querySelectorAll('[role="tab"]')].find(node => labels.includes((node.textContent || '').trim()))
    if (!el) return false
    el.click()
    return true
  }, TAB)
  if (!hit) throw new Error('connectors tab not found')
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
  if (!opened) throw new Error('wechat row open button not found')
  await page.waitForSelector('[data-wechat-section]', { timeout: 30000 })
}

async function clearOverlays(page) {
  await acknowledgeOverlays(page, { rounds: 2 })
  await cleanupBackdrop(page)
}

async function bodyHead(page, n = 400) {
  return page.evaluate(limit => (document.body.innerText || '').replace(/\s+/gu, ' ').slice(0, limit), n)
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

/** Set a React controlled input through the native value setter and an input event. */
async function setInput(page, selector, value) {
  const done = await page.evaluate(({ sel, val }) => {
    const el = document.querySelector(sel)
    if (!el) return false
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(el, val)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  }, { sel: selector, val: value })
  if (!done) throw new Error(`input not found: ${selector}`)
}

async function frame(page, target, name) {
  const dir = join(target.shotDir, 'gif-frames')
  // shotSet fixes the desktop viewport; then scroll the connector section into
  // view and recapture so the storyboard shows the section, not the README head.
  await shotSet(page, { dir, name, viewports: ['desktop'], fullPage: false })
  await page.evaluate(() => {
    const section = document.querySelector('[data-wechat-section]')
    if (section) section.scrollIntoView({ block: 'start' })
  })
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(dir, `${name}-desktop.png`), fullPage: false })
}

test('wechat connector GUI storyboard', async ({ page, flows, target }) => {
  await openConnectors(page, flows)
  await page.waitForSelector('[data-connector="wechat"]', { timeout: 20000 })
  await page.waitForTimeout(1200)
  await frame(page, target, '00-connectors-list')

  await openConnectorPage(page, flows)
  await waitForText(page, ['风险告知', 'Risk disclosure'])
  await page.waitForTimeout(1200)
  await frame(page, target, '01-connect-page-stopped')

  await setInput(page, '#dsh-wechat-endpoint', 'http://127.0.0.1:8799')
  await clickByText(page, ['保存配置', 'Save configuration'])
  await waitForText(page, ['配置已保存', 'Configuration saved'])
  await page.waitForTimeout(800)
  await frame(page, target, '02-endpoint-saved')

  await clickByText(page, SWITCH, '[role="switch"]')
  await waitForText(page, ['失败', 'Failed', '无法连接', 'unreachable'], { timeout: 60000 })
  await page.waitForTimeout(1500)
  await frame(page, target, '03-real-unreachable-failure')

  await clickByText(page, SWITCH, '[role="switch"]')
  // The config write can reset the client connection; re-open the page to read the settled state.
  await page.waitForTimeout(8000)
  await openConnectorPage(page, flows)
  const deadline = Date.now() + 45000
  let lastState = ''
  while (Date.now() < deadline) {
    const probe = await page.evaluate(async () => {
      const section = document.querySelector('[data-wechat-section]')
      let status
      try { status = await fetch('/api/wechat/status').then(r => r.json()) } catch (error) { status = { error: String(error) } }
      return { sectionText: (section?.innerText ?? 'NO SECTION').slice(0, 800), status }
    })
    lastState = JSON.stringify(probe).slice(0, 600)
    if (/未启用|Not enabled|已停止|Stopped/u.test(probe.sectionText)) break
    await page.waitForTimeout(1500)
  }
  if (!/未启用|Not enabled|已停止|Stopped/u.test(lastState)) throw new Error(`settled state not reached; last: ${lastState}`)
  await page.waitForTimeout(1200)
  await frame(page, target, '04-master-switch-off')
})
