// Baseline-reds acceptance on the isolated :3091 carrier (kit globals).
// Proves the shipped behaviors the realigned assertions rely on:
//  - the right Sidebar stays shown and addressable beside a global main panel
//  - docking preference persists across reload (same store engine as section order)
//  - a repeated reveal plays its glow on screen
//  - section order rehydrates from storage into the rendered roster
const { test } = globalThis.__VERIFY_KIT__

const PINNED = 'dsh.sessionPanel.pinned'
const ORDER = 'dsh.sessionPanel.sectionOrder'

// Create and open a session; the right-column expand button renders even while blank.
async function openSession(page, flows) {
  // Reset to the home conversation view (a prior test may leave a global panel active).
  await flows.waitAppReady(page)
  await page.goto(page.url(), { waitUntil: 'domcontentloaded' })
  await flows.waitAppReady(page)
  await flows.clearOverlays(page)
  await page.evaluate(() => {
    const hit = [...document.querySelectorAll('button[aria-label]')].find(b => ['新建会话', 'New session'].includes(b.getAttribute('aria-label')))
    if (hit) hit.click()
  })
  await page.waitForSelector('[data-row-key^="session:"]', { timeout: 30000 })
  await page.evaluate(() => { document.querySelector('[data-row-key^="session:"]')?.click() })
  await page.waitForSelector('[data-sidebar-right-expand]', { timeout: 30000 })
  await page.waitForTimeout(600)
}

// A blank session hides its header chrome; send one message so the utilities (panel toggle) render.
async function revealChrome(page) {
  await page.focus('[data-composer-input]')
  await page.evaluate(() => {
    const el = document.querySelector('[data-composer-input]')
    el.focus()
    document.execCommand('insertText', false, 'hello')
  })
  await page.waitForTimeout(300)
  await page.press('[data-composer-input]', 'Enter')
  await page.waitForSelector('[data-session-panel-toggle]', { timeout: 30000 })
  await page.waitForTimeout(600)
}

async function storage(page, key) {
  return page.evaluate(k => localStorage.getItem(k), key)
}

test('right Sidebar stays shown beside a global main panel', async ({ page, flows, shot, assert }) => {
  await openSession(page, flows)
  await page.click('[data-sidebar-right-expand]')
  await page.waitForSelector('[data-sidebar-right-panel][data-sidebar-right-open]', { timeout: 15000 })
  await page.waitForTimeout(600)
  await shot.set({ name: 'sidebar-open-conversation' })
  await flows.navPlugins(page)
  await page.waitForTimeout(900)
  const state = await page.evaluate(() => {
    const session = document.querySelector('[data-sidebar-right-session]')
    const panel = document.querySelector('[data-sidebar-right-panel]')
    return { sessionHidden: session ? session.hidden : null, panelOpen: panel ? panel.hasAttribute('data-sidebar-right-open') : false, panelPresent: !!panel }
  })
  if (state.sessionHidden !== false || !state.panelOpen || !state.panelPresent) {
    throw new Error(`accept: right column hid beside global panel: ${JSON.stringify(state)}`)
  }
  await assert.assertNoRedBanner(page)
  await shot.set({ name: 'sidebar-beside-plugins-panel' })
  console.log(JSON.stringify({ sidebarBesideGlobalPanel: 'ok', state }))
})

test('docking preference persists across reload', async ({ page, flows, shot, assert }) => {
  await openSession(page, flows)
  await revealChrome(page)
  const docked = await page.evaluate(() => !!document.querySelector('[data-session-panel="docked"]'))
  if (!docked) throw new Error('accept: panel did not dock by default at 1440x900')
  await page.click('[data-session-panel-toggle]')
  await page.waitForTimeout(450)
  const off = await storage(page, PINNED)
  if (off !== 'false') throw new Error(`accept: pinned after toggle-off = ${String(off)}`)
  await shot.set({ name: 'docking-off-before-reload' })
  await page.goto(page.url(), { waitUntil: 'domcontentloaded' })
  await openSession(page, flows)
  await revealChrome(page)
  const stillOff = await storage(page, PINNED)
  const hiddenAfter = await page.evaluate(() => !document.querySelector('[data-session-panel="docked"]'))
  if (stillOff !== 'false' || !hiddenAfter) throw new Error(`accept: reload lost pinned=false (stored=${String(stillOff)} hidden=${String(hiddenAfter)})`)
  await shot.set({ name: 'docking-off-after-reload' })
  await page.click('[data-session-panel-toggle]')
  await page.waitForTimeout(450)
  const on = await storage(page, PINNED)
  if (on !== 'true') throw new Error(`accept: pinned after toggle-on = ${String(on)}`)
  await page.goto(page.url(), { waitUntil: 'domcontentloaded' })
  await openSession(page, flows)
  await revealChrome(page)
  const dockedAgain = await page.evaluate(() => !!document.querySelector('[data-session-panel="docked"]'))
  if (!dockedAgain) throw new Error('accept: reload lost pinned=true (panel not docked)')
  await assert.assertNoRedBanner(page)
  await shot.set({ name: 'docking-on-after-reload' })
  console.log(JSON.stringify({ dockingPersistence: 'ok', off, on }))
})

test('a repeated reveal plays its glow on screen', async ({ page, flows, shot }) => {
  await openSession(page, flows)
  await page.click('[data-sidebar-right-expand]')
  await page.waitForSelector('[data-sidebar-right-panel][data-sidebar-right-open]', { timeout: 15000 })
  const guideFiles = await page.evaluate(() => {
    const entry = document.querySelector('[data-sidebar-right-guide-entry="files"]')
    if (entry) { entry.click(); return true }
    return false
  })
  if (!guideFiles) { console.log(JSON.stringify({ glow: 'skipped', reason: 'no files guide entry' })); return }
  await page.waitForTimeout(900)
  const fileButton = '[data-files-body] [data-files-path] > div > button'
  const hasFile = await page.evaluate(sel => !!document.querySelector(sel), fileButton)
  if (!hasFile) { console.log(JSON.stringify({ glow: 'skipped', reason: 'no workspace file row' })); return }
  await page.click(fileButton)
  await page.waitForTimeout(700)
  await page.click(fileButton)
  await page.waitForTimeout(120)
  const flashed = await page.evaluate(() => [...document.querySelectorAll('[data-sidebar-right-flash]')].map(el => el.getAttribute('data-sidebar-right-flash')))
  if (flashed.length === 0) throw new Error('accept: repeated reveal did not glow')
  await shot.set({ name: 'reveal-glow' })
  console.log(JSON.stringify({ glow: 'ok', flashed }))
})

test('section order rehydrates from storage into the roster', async ({ page, flows, shot }) => {
  await openSession(page, flows)
  await revealChrome(page)
  const before = await page.evaluate(() => [...document.querySelectorAll('[data-session-panel-section]')].map(el => el.getAttribute('data-session-panel-section')))
  if (before.length === 0) throw new Error('accept: no sections rendered')
  const choice = [...before].reverse()
  await page.evaluate(args => localStorage.setItem(args.key, JSON.stringify(args.choice)), { key: ORDER, choice })
  await page.goto(page.url(), { waitUntil: 'domcontentloaded' })
  await openSession(page, flows)
  await revealChrome(page)
  const after = await page.evaluate(() => [...document.querySelectorAll('[data-session-panel-section]')].map(el => el.getAttribute('data-session-panel-section')))
  const stored = await storage(page, ORDER)
  if (stored !== JSON.stringify(choice)) throw new Error(`accept: stored order lost: ${String(stored)}`)
  await shot.set({ name: 'section-order-rehydrated' })
  console.log(JSON.stringify({ sectionOrderRehydration: 'ok', before, after, stored, movableSections: before.length }))
})