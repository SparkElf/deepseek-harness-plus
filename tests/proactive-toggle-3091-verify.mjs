// Proactive master-switch acceptance on the isolated :3091 carrier.
// Kit globals come from the generated run-ego entry; helpers are the kit's own.
import { acknowledgeOverlays, cleanupBackdrop } from '../scripts/deploy/verify-kit/ego-page.mjs'
const { test } = globalThis.__VERIFY_KIT__

const SWITCH_TITLE = ['启用主动型智能体', 'Enable proactive agent']
const SWITCH_DESC = [
  '一键禁用/启用主动型智能体相关的自动化任务、技能与主动记忆；不影响普通记忆',
  'One switch for proactive-agent automation tasks, skills, and proactive memory; ordinary memory is unaffected',
]
const AUTOMATION = ['自动化任务', 'Automation tasks']
const SETTINGS = ['设置', 'Settings']
const ACCOUNT_MENU = ['账号菜单', 'Account menu', 'Account']
const MANUAL_CREATE = ['手动创建', 'Create manually']
const ALL_FILTER = ['全部', 'All']
const FILTER_GROUP = ['任务状态', 'Task status']
const PAUSED = ['已暂停', 'Paused']
const ORDINARY_TITLE = '普通提醒任务'

/** Click the first button whose aria-label exactly matches one candidate (sidebar rows are icon-first). */
async function clickByAria(page, candidates) {
  const hit = await page.evaluate(labels => {
    const buttons = [...document.querySelectorAll('button[aria-label]')]
    const btn = buttons.find(b => labels.includes(b.getAttribute('aria-label')))
    if (!btn) return { ok: false, labels: buttons.map(b => b.getAttribute('aria-label')).slice(0, 60) }
    btn.click()
    return { ok: true }
  }, candidates)
  if (!hit.ok) throw new Error(`no button with aria-label among [${candidates.join('|')}]; present: ${JSON.stringify(hit.labels)}`)
}

/** Open the settings modal through the account menu (the web profile's documented path). */
async function openSettings(page) {
  await clearOverlays(page)
  await clickByAria(page, ACCOUNT_MENU)
  await page.waitForTimeout(700)
  const clicked = await page.evaluate(labels => {
    const item = [...document.querySelectorAll('button, [role="menuitem"], [role="menuitembutton"], a')]
      .find(node => labels.some(l => (node.textContent || '').trim().startsWith(l)))
    if (!item) return false
    item.click()
    return true
  }, SETTINGS)
  if (!clicked) throw new Error(`settings entry not found in account menu; body head: ${await bodyHead(page)}`)
  await page.waitForTimeout(1200)
  const open = await page.evaluate(() => !!document.querySelector('[data-shortcut-modal="settings"]'))
  if (!open) throw new Error('settings modal did not open')
}

/** Wait until the client finished loading plugins (the sidebar controls exist). */
async function waitForAppReady(page) {
  for (let i = 0; i < 40; i++) {
    const ready = await page.evaluate(() =>
      [...document.querySelectorAll('button[aria-label]')].some(b => ['新建会话', 'New session'].includes(b.getAttribute('aria-label'))))
    if (ready) return
    await page.waitForTimeout(700)
  }
  throw new Error(`app did not become ready; body head: ${await bodyHead(page)}`)
}

/** Dismiss late-appearing overlays (the preview notice opens over the first panel navigation). */
async function clearOverlays(page) {
  await acknowledgeOverlays(page, { rounds: 2 })
  await cleanupBackdrop(page)
}

/** A short body-text excerpt for failure diagnostics. */
async function bodyHead(page, n = 400) {
  return page.evaluate(limit => (document.body.innerText || '').replace(/\s+/gu, ' ').slice(0, limit), n)
}

/** Set a React-controlled input/textarea value through the native setter. */
async function fill(page, selector, value) {
  const ok = await page.evaluate(({ selector, value }) => {
    const el = document.querySelector(selector)
    if (!el) return false
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  }, { selector, value })
  if (!ok) throw new Error(`fill: no element for ${selector}`)
}

/** Read the master switch aria-checked state, or null when the row is absent. */
async function switchState(page) {
  return page.evaluate(titles => {
    const sw = [...document.querySelectorAll('[role="switch"]')]
      .find(s => titles.some(t => (s.getAttribute('aria-label') || '').includes(t)))
    return sw ? sw.getAttribute('aria-checked') : null
  }, SWITCH_TITLE)
}

/** Click the master switch. */
async function clickSwitch(page) {
  const ok = await page.evaluate(titles => {
    const sw = [...document.querySelectorAll('[role="switch"]')]
      .find(s => titles.some(t => (s.getAttribute('aria-label') || '').includes(t)))
    if (!sw) return false
    sw.click()
    return true
  }, SWITCH_TITLE)
  if (!ok) throw new Error(`master switch not found; body head: ${await bodyHead(page)}`)
}

/** Whether a task row currently carries the paused marker; null when the row is absent. */
async function rowPaused(page, title) {
  return page.evaluate(({ title, paused }) => {
    const row = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes(title))
    if (!row) return null
    return paused.some(p => (row.textContent || '').includes(p))
  }, { title, paused: PAUSED })
}

/** Open the automation page and show every status, polling for the filter group. */
async function openAutomationAll(page) {
  await clickByAria(page, AUTOMATION)
  await page.waitForTimeout(600)
  await clearOverlays(page)
  let clicked = false
  for (let i = 0; i < 12 && !clicked; i++) {
    await page.waitForTimeout(700)
    clicked = await page.evaluate(({ groups, tabs }) => {
      const g = [...document.querySelectorAll('[role="group"]')]
        .find(el => groups.some(l => (el.getAttribute('aria-label') || '').includes(l)))
      if (!g) return false
      const tab = [...g.querySelectorAll('button')].find(b => tabs.some(l => (b.textContent || '').trim() === l))
      if (!tab) return false
      tab.click()
      return true
    }, { groups: FILTER_GROUP, tabs: ALL_FILTER })
  }
  if (!clicked) throw new Error(`status filter All tab not found; body head: ${await bodyHead(page)}`)
  await page.waitForTimeout(400)
}

/** Create one task through the manual editor (details pane, not a dialog). */
async function createTask(page, title, instruction) {
  await clearOverlays(page)
  const trigger = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button[aria-label]')]
      .find(b => ['选择创建方式', 'Choose a creation method'].includes(b.getAttribute('aria-label')))
    if (!btn) return false
    btn.click()
    return true
  })
  if (!trigger) throw new Error('create-method trigger not found')
  let manual = false
  for (let i = 0; i < 6 && !manual; i++) {
    await page.waitForTimeout(500)
    manual = await page.evaluate(labels => {
      const item = [...document.querySelectorAll('[role="menuitem"], button')]
        .find(node => labels.includes((node.textContent || '').trim()))
      if (!item) return false
      item.click()
      return true
    }, MANUAL_CREATE)
  }
  if (!manual) throw new Error(`manual-create menu item not found; body head: ${await bodyHead(page)}`)
  await page.waitForTimeout(800)
  await fill(page, 'input[placeholder="例如：每日阅读摘要"], input[placeholder="E.g. Daily reading digest"]', title)
  await fill(page, 'textarea[placeholder^="说明任务内容"], textarea[placeholder^="Describe the task"]', instruction)
  await page.waitForTimeout(300)
  const submitted = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')]
      .find(b => /^(创建|Create)$/u.test((b.textContent || '').trim()) && !b.disabled)
    if (!btn) return false
    btn.click()
    return true
  })
  if (!submitted) throw new Error(`create submit not found/enabled for ${title}; body head: ${await bodyHead(page)}`)
  await page.waitForTimeout(1500)
  const present = await page.evaluate(t => (document.body.textContent || '').includes(t), title)
  if (!present) throw new Error(`task row did not appear: ${title}; body head: ${await bodyHead(page)}`)
}

/** Close the settings modal through its close control, falling back to Escape. */
async function closeSettings(page) {
  const closed = await page.evaluate(() => {
    const modal = document.querySelector('[data-shortcut-modal="settings"]')
    if (!modal) return false
    const btn = [...modal.querySelectorAll('button')].find(b => (b.className || '').toString().includes('close'))
    if (!btn) return false
    btn.click()
    return true
  })
  if (!closed) {
    await page.evaluate(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
  }
  await page.waitForTimeout(500)
}

test('fixture: proactive and ordinary schedules exist', async ({ page, shot }) => {
  await page.cdp('Network.setCacheDisabled', { cacheDisabled: true })
  await page.cdp('Network.clearBrowserCache')
  await waitForAppReady(page)
  await openAutomationAll(page)
  await createTask(page, 'proactive:heartbeat', '巡检心跳：轻量巡检与事件兜底。')
  await createTask(page, 'proactive:digest', '每日简报：聚合活跃提案。')
  await createTask(page, ORDINARY_TITLE, '普通提醒：与主动型智能体无关。')
  for (const title of ['proactive:heartbeat', 'proactive:digest', ORDINARY_TITLE]) {
    if (await rowPaused(page, title) !== false) throw new Error(`fixture ${title} should start active`)
  }
  await shot.set({ name: 'proactive-fixture-active' })
})

test('general settings shows the master switch default on', async ({ page, shot, assert }) => {
  await openSettings(page)
  const text = String(await page.snapshot({ scope: 'full_page' }))
  if (!SWITCH_TITLE.some(t => text.includes(t))) {
    throw new Error(`switch title missing in General settings; snapshot head: ${text.replace(/\s+/gu, ' ').slice(0, 400)}`)
  }
  if (!SWITCH_DESC.some(t => text.includes(t))) throw new Error('switch scope description missing')
  if (await switchState(page) !== 'true') throw new Error('switch should default to on')
  await assert.assertNoRedBanner(page)
  await shot.set({ name: 'proactive-switch-default-on' })
})

test('off pauses only the proactive schedules', async ({ page, shot }) => {
  await clickSwitch(page)
  await page.waitForTimeout(2000)
  if (await switchState(page) !== 'false') throw new Error('switch did not turn off')
  await shot.set({ name: 'proactive-switch-off' })
  await closeSettings(page)
  await openAutomationAll(page)
  await page.waitForTimeout(800)
  for (const title of ['proactive:heartbeat', 'proactive:digest']) {
    if (await rowPaused(page, title) !== true) throw new Error(`${title} should be paused after off`)
  }
  if (await rowPaused(page, ORDINARY_TITLE) !== false) throw new Error('ordinary task must stay active (scope isolation)')
  await shot.set({ name: 'proactive-schedules-paused' })
})

test('on resumes the proactive schedules', async ({ page, shot }) => {
  await openSettings(page)
  if (await switchState(page) !== 'false') throw new Error('switch should still be off before re-enable')
  await clickSwitch(page)
  await page.waitForTimeout(2000)
  if (await switchState(page) !== 'true') throw new Error('switch did not turn on')
  await shot.set({ name: 'proactive-switch-on' })
  await closeSettings(page)
  await openAutomationAll(page)
  await page.waitForTimeout(800)
  for (const title of ['proactive:heartbeat', 'proactive:digest', ORDINARY_TITLE]) {
    if (await rowPaused(page, title) !== false) throw new Error(`${title} should be active after on`)
  }
  await shot.set({ name: 'proactive-schedules-resumed' })
})

test('the accepted value survives a reload', async ({ page }) => {
  await page.evaluate(() => { location.reload() })
  await waitForAppReady(page)
  await openSettings(page)
  if (await switchState(page) !== 'true') throw new Error('persisted switch value lost after reload')
})
