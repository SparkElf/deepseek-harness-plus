// Proactive resident-session acceptance on the isolated :3091 carrier.
// Kit globals come from the generated run-ego entry; helpers are the kit's own.
// Asserts: exactly one sidebar session named 超级助手后台, grouped under a real
// workspace (not 未分组); then runs proactive:heartbeat once so the runner can
// check the code-enforced round summary on disk.
import { acknowledgeOverlays, cleanupBackdrop } from '../scripts/deploy/verify-kit/ego-page.mjs'
import { readScheduleRow } from '../scripts/deploy/verify-kit/flows.mjs'
const { test } = globalThis.__VERIFY_KIT__

const RESIDENT_TITLE = '超级助手后台'
const UNGROUPED = ['未分组', 'Ungrouped']

async function clearOverlays(page) {
  await acknowledgeOverlays(page, { rounds: 2 })
  await cleanupBackdrop(page)
}

async function waitForAppReady(page) {
  for (let i = 0; i < 40; i++) {
    const ready = await page.evaluate(() =>
      [...document.querySelectorAll('button[aria-label]')].some(b => ['新建会话', 'New session'].includes(b.getAttribute('aria-label'))))
    if (ready) return
    await page.waitForTimeout(700)
  }
  throw new Error('app did not become ready (no 新建会话 button)')
}

/** Read the resident rows and their owning group label from the sidebar tree. */
async function readResidentRows(page) {
  return page.evaluate(({ title, ungrouped }) => {
    const rows = [...document.querySelectorAll('[data-row-key^="session:"]')]
    const named = rows.filter(row => (row.textContent || '').includes(title))
    return named.map(row => {
      const group = row.closest('[role="group"]')
      let header = group?.previousElementSibling
      while (header !== undefined && header !== null && !header.getAttribute('data-row-key')?.startsWith('workspace:')) {
        header = header.previousElementSibling
      }
      const label = header === undefined || header === null ? '(no header)' : (header.textContent || '').replace(/\s+/gu, ' ').trim()
      return { key: row.getAttribute('data-row-key'), groupLabel: label.slice(0, 80), ungrouped: ungrouped.some(marker => label.includes(marker)) }
    })
  }, { title: RESIDENT_TITLE, ungrouped: UNGROUPED })
}

test('resident session is named, grouped, and unique', async ({ page, shot }) => {
  await clearOverlays(page)
  await waitForAppReady(page)
  // Reconcile dresses the resident lazily after boot; poll until the row settles.
  let rows = []
  for (let i = 0; i < 30; i++) {
    rows = await readResidentRows(page)
    if (rows.length === 1 && !rows[0].ungrouped) break
    await page.waitForTimeout(700)
  }
  if (rows.length !== 1) throw new Error(`expected exactly one ${RESIDENT_TITLE} sidebar row, found ${rows.length}: ${JSON.stringify(rows)}`)
  if (rows[0].ungrouped) throw new Error(`resident is under the ungrouped bucket: ${JSON.stringify(rows[0])}`)
  console.log('RESIDENT-ROW:', JSON.stringify(rows[0]))
  await shot.set({ name: 'proactive-resident-named-grouped' })
})

test('heartbeat run-now leaves a round summary', async ({ page }) => {
  await clearOverlays(page)
  // Open the automation panel through its sidebar navigation row.
  const nav = await page.evaluate(() => {
    const candidates = [...document.querySelectorAll('button, a, [role="treeitem"], [role="button"]')]
    const hit = candidates.find(el => ['自动化任务', 'Automation tasks'].includes((el.getAttribute('aria-label') || el.textContent || '').trim()))
    if (hit === undefined) return { ok: false }
    hit.click()
    return { ok: true }
  })
  if (!nav.ok) throw new Error('automation panel navigation row not found')
  const row = await readScheduleRow(page, { title: 'proactive:heartbeat', timeout: 15000 })
  if (!row.present) throw new Error('proactive:heartbeat task row not present in the task list')
  await page.evaluate(() => {
    for (const list of document.querySelectorAll('ul[aria-label="任务列表"], ul[aria-label="Task catalog"]')) {
      const button = [...list.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'proactive:heartbeat')
      if (button !== undefined) { button.click(); return }
    }
    throw new Error('heartbeat row button vanished')
  })
  // Detail opens; the actions menu carries 立即执行.
  await page.waitForTimeout(800)
  const more = await page.evaluate(() => {
    const button = [...document.querySelectorAll('button[aria-label]')].find(b => ['自动化任务操作', 'Automation task actions'].includes(b.getAttribute('aria-label')))
    if (button === undefined) return { ok: false }
    button.click()
    return { ok: true }
  })
  if (!more.ok) throw new Error('task detail actions menu button not found')
  await page.waitForTimeout(500)
  const run = await page.evaluate(() => {
    const item = [...document.querySelectorAll('button, [role="menuitem"], [role="menuitembutton"]')]
      .find(el => (el.textContent || '').trim() === '立即执行' || (el.textContent || '').trim() === 'Run now')
    if (item === undefined) return { ok: false, texts: [...document.querySelectorAll('[role="menu"] button')].map(el => (el.textContent || '').trim()).slice(0, 10) }
    if (item.disabled === true || item.getAttribute('aria-disabled') === 'true') return { ok: false, disabled: true }
    item.click()
    return { ok: true }
  })
  if (!run.ok) throw new Error(`run-now menu item not clickable: ${JSON.stringify(run)}`)
  console.log('HEARTBEAT-RUN-NOW: clicked')
  await page.waitForTimeout(3000)
})
