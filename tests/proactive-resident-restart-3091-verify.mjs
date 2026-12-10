// Restart leg of the proactive resident acceptance: the same named, grouped,
// unique resident must survive a carrier restart without a new session.
import { acknowledgeOverlays, cleanupBackdrop } from '../scripts/deploy/verify-kit/ego-page.mjs'
const { test } = globalThis.__VERIFY_KIT__

const RESIDENT_TITLE = '超级助手后台'

test('resident stays named, grouped, and unique after restart', async ({ page, shot }) => {
  await acknowledgeOverlays(page, { rounds: 2 })
  await cleanupBackdrop(page)
  for (let i = 0; i < 40; i++) {
    const ready = await page.evaluate(() =>
      [...document.querySelectorAll('button[aria-label]')].some(b => ['新建会话', 'New session'].includes(b.getAttribute('aria-label'))))
    if (ready) break
    await page.waitForTimeout(700)
  }
  await page.reload({ waitUntil: 'domcontentloaded' })
  await acknowledgeOverlays(page, { rounds: 2 })
  await cleanupBackdrop(page)
  let rows = []
  for (let i = 0; i < 30; i++) {
    rows = await page.evaluate(title => {
      const named = [...document.querySelectorAll('[data-row-key^="session:"]')].filter(row => (row.textContent || '').includes(title))
      return named.map(row => {
        const group = row.closest('[role="group"]')
        let header = group?.previousElementSibling
        while (header !== undefined && header !== null && !header.getAttribute('data-row-key')?.startsWith('workspace:')) {
          header = header.previousElementSibling
        }
        const label = header === undefined || header === null ? '(no header)' : (header.textContent || '').replace(/\s+/gu, ' ').trim()
        return { key: row.getAttribute('data-row-key'), groupLabel: label.slice(0, 80) }
      })
    }, RESIDENT_TITLE)
    if (rows.length === 1) break
    await page.waitForTimeout(700)
  }
  if (rows.length !== 1) throw new Error(`expected exactly one ${RESIDENT_TITLE} row after restart, found ${rows.length}`)
  if (/未分组|Ungrouped/.test(rows[0].groupLabel)) throw new Error(`resident ungrouped after restart: ${JSON.stringify(rows[0])}`)
  console.log('RESIDENT-ROW-AFTER-RESTART:', JSON.stringify(rows[0]))
  await shot.set({ name: 'proactive-resident-after-restart' })
})
