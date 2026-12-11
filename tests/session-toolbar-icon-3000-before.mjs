// Read-only before evidence on the running 3000 portal embed (intranet-team
// container): the duplicated header clocks and the inline sidebar row clock.
// No mutation: navigation and capture only; the container is never touched.
// The portal renders DSH in a same-origin iframe, so DOM reads and clicks walk
// iframe contentDocuments the same way the kit's pageText/clickWithFallback do.
const { test } = globalThis.__VERIFY_KIT__

const FRAMES = process.env.DSH_EVIDENCE_DIR ?? '/root/.dsh/evidence/session-toolbar-icon-dedup/before-3000'

test('3000 embed shows the duplicated clocks and the inline row clock (before)', async ({ page, flows, shot }) => {
  const portalUrl = process.env.PORTAL_URL ?? 'http://127.0.0.1:3000'
  const credentialsFile = process.env.PORTAL_CREDENTIALS_FILE ?? '/root/projects/dataops/docs/.local/万相admin账号密码.txt'
  const opened = await flows.openAiWorkspace(page, { portalUrl, credentialsFile })
  if (!opened.iframe.found) throw new Error(`3000 before: DSH iframe absent (iframes=${String(opened.iframe.count)})`)
  for (let i = 0; i < 40; i++) {
    const ready = await page.evaluate(() => {
      let doc = document
      for (const frame of document.querySelectorAll('iframe')) {
        try {
          const candidate = frame.contentDocument
          if (candidate && candidate.querySelector('[data-row-key^="session:"]')) { doc = candidate; break }
        } catch (error) { /* cross-origin iframe: not the DSH embed */ }
      }
      return [...doc.querySelectorAll('button[aria-label]')].some(b => ['新建会话', 'New session'].includes(b.getAttribute('aria-label')))
    })
    if (ready) break
    await page.waitForTimeout(700)
  }
  await page.waitForTimeout(1500)
  // Open the resident session: the header utilities only render for an open
  // conversation, and its row carries the inline clock this evidence records.
  const openedRow = await page.evaluate(() => {
    let doc = document
    for (const frame of document.querySelectorAll('iframe')) {
      try {
        const candidate = frame.contentDocument
        if (candidate && candidate.querySelector('[data-row-key^="session:"]')) { doc = candidate; break }
      } catch (error) { /* cross-origin iframe: not the DSH embed */ }
    }
    const rows = [...doc.querySelectorAll('[data-row-key^="session:"]')]
    const resident = rows.find(row => (row.textContent || '').includes('超级助手后台'))
    if (resident === undefined) return { ok: false, rowCount: rows.length }
    resident.click()
    return { ok: true, rowCount: rows.length }
  })
  if (!openedRow.ok) throw new Error(`resident row not in the embed sidebar DOM: ${JSON.stringify(openedRow)}`)
  await page.waitForTimeout(2500)
  let state = { clockCount: 0, clocks: [], rowGeom: null, offset: { x: 0, y: 0 } }
  // The resident row's mark yields to a status dot while a delivery runs;
  // retry the read until the idle inline clock is observable.
  for (let i = 0; i < 6; i++) {
    state = await page.evaluate(() => {
    let doc = document
    for (const frame of document.querySelectorAll('iframe')) {
      try {
        const candidate = frame.contentDocument
        if (candidate && candidate.querySelector('[data-row-key^="session:"]')) { doc = candidate; break }
      } catch (error) { /* cross-origin iframe: not the DSH embed */ }
    }
    const frame = [...document.querySelectorAll('iframe')].find(f => { try { return f.contentDocument === doc } catch (error) { return false } })
    const offset = frame === undefined ? { x: 0, y: 0 } : frame.getBoundingClientRect()
    const utilities = doc.querySelector('[data-slot="conversation.session.header.utilities"]')
    const clocks = utilities === null ? [] : [...utilities.querySelectorAll('button')]
      .filter(b => b.querySelector('use[href*="clock"], circle') !== null)
      .map(b => ({ label: b.getAttribute('aria-label'), rect: b.getBoundingClientRect() }))
    const rows = [...doc.querySelectorAll('[data-row-key^="session:"]')]
    const resident = rows.find(row => (row.textContent || '').includes('超级助手后台'))
    let rowGeom = null
    if (resident !== undefined) {
      const avatar = resident.querySelector('[data-slot="sidebar.session.row.avatar"] [data-slot-item]:not(:empty)')
      const mark = resident.querySelector('[data-session-schedule-mark]')
      if (avatar !== null && mark !== null) {
        const a = avatar.getBoundingClientRect(); const m = mark.getBoundingClientRect()
        rowGeom = { avatar: { l: a.left, t: a.top, r: a.right, b: a.bottom }, mark: { l: m.left, t: m.top, r: m.right, b: m.bottom }, inline: m.left >= a.right - 1 }
      }
    }
    return { clockCount: clocks.length, clocks: clocks.map(c => c.label), rowGeom, offset: { x: offset.x, y: offset.y } }
    })
    if (state.rowGeom !== null) break
    await page.waitForTimeout(1500)
  }
  console.log('BEFORE-3000:', JSON.stringify(state))
  if (state.clockCount < 2) throw new Error(`expected two clock buttons in the 3000 embed header, found ${String(state.clockCount)}`)
  await shot.set({ dir: FRAMES, name: 'before-3000-toolbar', viewports: ['desktop'], fullPage: false })
  if (state.rowGeom !== null) {
    if (!state.rowGeom.inline) throw new Error('expected the inline row clock on the 3000 embed before the fix')
    await page.screenshot({
      path: `${FRAMES}/before-3000-row-closeup.png`,
      clip: {
        x: Math.max(0, state.offset.x + state.rowGeom.avatar.l - 24),
        y: Math.max(0, state.offset.y + state.rowGeom.avatar.t - 16),
        width: 320,
        height: 52,
      },
    })
  }
})
