// Proactive resident-session acceptance on the isolated :3091 carrier.
// The stale resident is pre-archived, so this boot exercises the archived-
// replacement path: the plugin creates ONE fresh resident under the stable cwd,
// names it 超级助手后台, groups and pins it. The heartbeat run-now first flushes
// the fresh resident into the persisted header index (a brand-new session is not
// listed until persisted), then the sidebar must show exactly one named row
// outside 未分组; the runner checks the code-enforced round summary on disk.
import { acknowledgeOverlays, cleanupBackdrop } from '../scripts/deploy/verify-kit/ego-page.mjs'
import { readScheduleRow } from '../scripts/deploy/verify-kit/flows.mjs'
const { test } = globalThis.__VERIFY_KIT__

const RESIDENT_TITLE = '超级助手后台'
const UNGROUPED = ['未分组', 'Ungrouped']

async function clearOverlays(page) {
  await acknowledgeOverlays(page, { rounds: 2 })
  await cleanupBackdrop(page)
}

async function waitReady(page) {
  for (let i = 0; i < 40; i++) {
    const ready = await page.evaluate(() =>
      [...document.querySelectorAll('button[aria-label]')].some(b => ['新建会话', 'New session'].includes(b.getAttribute('aria-label'))))
    if (ready) return
    await page.waitForTimeout(700)
  }
  throw new Error('app did not become ready (no 新建会话 button)')
}

async function readResidentRows(page) {
  return page.evaluate(({ title, ungrouped }) => {
    const rows = [...document.querySelectorAll('[data-row-key^="session:"]')]
    const named = rows.filter(row => (row.textContent || '').includes(title))
    return named.map(row => {
      const group = row.closest('[role="group"]')
      let header = group?.previousElementSibling
      while (header != null && !header.getAttribute('data-row-key')?.startsWith('workspace:')) header = header.previousElementSibling
      const label = header == null ? '(no header)' : (header.textContent || '').replace(/\s+/gu, ' ').trim()
      return { key: row.getAttribute('data-row-key'), groupLabel: label.slice(0, 80), ungrouped: ungrouped.some(m => label.includes(m)) }
    })
  }, { title: RESIDENT_TITLE, ungrouped: UNGROUPED })
}

test('heartbeat run-now flushes the resident and leaves a round summary', async ({ page }) => {
  await clearOverlays(page)
  await waitReady(page)
  const nav = await page.evaluate(() => {
    const hit = [...document.querySelectorAll('button, a, [role="treeitem"], [role="button"]')]
      .find(el => ['自动化任务', 'Automation tasks'].includes((el.getAttribute('aria-label') || el.textContent || '').trim()))
    if (hit === undefined) return { ok: false }
    hit.click(); return { ok: true }
  })
  if (!nav.ok) throw new Error('automation panel navigation row not found')
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('button, [role="tab"]')].find(el => ['全部', 'All'].includes((el.textContent || '').trim()))
    tab?.click()
  })
  await page.waitForTimeout(600)
  const row = await readScheduleRow(page, { title: 'proactive:heartbeat', timeout: 15000 })
  if (!row.present) throw new Error('proactive:heartbeat task row not present in the task list')
  await page.evaluate(() => {
    for (const list of document.querySelectorAll('ul[aria-label="任务列表"], ul[aria-label="Task catalog"]')) {
      const button = [...list.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'proactive:heartbeat')
      if (button !== undefined) { button.click(); return }
    }
    throw new Error('heartbeat row button vanished')
  })
  await page.waitForTimeout(800)
  const more = await page.evaluate(() => {
    const button = [...document.querySelectorAll('button[aria-label]')].find(b => ['自动化任务操作', 'Automation task actions'].includes(b.getAttribute('aria-label')))
    if (button === undefined) return { ok: false }
    button.click(); return { ok: true }
  })
  if (!more.ok) throw new Error('task detail actions menu button not found')
  await page.waitForTimeout(500)
  // The minimum delivery interval (60s) can hold run-now right after a prior
  // delivery; reopen the menu and retry until the item is enabled.
  let run = { ok: false }
  for (let attempt = 0; attempt < 30; attempt++) {
    run = await page.evaluate(() => {
      const item = [...document.querySelectorAll('button, [role="menuitem"], [role="menuitembutton"]')]
        .find(el => ['立即执行', 'Run now'].includes((el.textContent || '').trim()))
      if (item === undefined) return { ok: false, missing: true }
      if (item.disabled === true || item.getAttribute('aria-disabled') === 'true') return { ok: false, disabled: true }
      item.click(); return { ok: true }
    })
    if (run.ok) break
    await page.waitForTimeout(3000)
    if (run.missing) {
      await page.evaluate(() => {
        const button = [...document.querySelectorAll('button[aria-label]')].find(b => ['自动化任务操作', 'Automation task actions'].includes(b.getAttribute('aria-label')))
        button?.click()
      })
      await page.waitForTimeout(500)
    }
  }
  if (!run.ok) throw new Error(`run-now menu item not clickable: ${JSON.stringify(run)}`)
  console.log('HEARTBEAT-RUN-NOW: clicked')
  // Let the delivery flush the resident into the persisted header index.
  await page.waitForTimeout(6000)
})

test('resident session is named, grouped, and unique', async ({ page, shot }) => {
  let rows = []
  for (let attempt = 0; attempt < 12; attempt++) {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await clearOverlays(page)
    await waitReady(page)
    for (let i = 0; i < 6; i++) {
      rows = await readResidentRows(page)
      if (rows.length === 1 && !rows[0].ungrouped) break
      await page.waitForTimeout(700)
    }
    if (rows.length === 1 && !rows[0].ungrouped) break
    await page.waitForTimeout(1500)
  }
  if (rows.length !== 1) throw new Error(`expected exactly one ${RESIDENT_TITLE} sidebar row, found ${rows.length}: ${JSON.stringify(rows)}`)
  if (rows[0].ungrouped) throw new Error(`resident under ungrouped bucket: ${JSON.stringify(rows[0])}`)
  console.log('RESIDENT-ROW:', JSON.stringify(rows[0]))
  await shot.set({ name: 'proactive-resident-named-grouped' })
})
