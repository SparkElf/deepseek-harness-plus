// Session toolbar icon / schedule badge corner acceptance on the isolated :3091
// carrier (web profile + task-bus/bot-agent mount overlay, DashScope model
// override). One evidence run: a bot-preset session whose scheduled task is
// created by a real model round, then the toolbar pair, both header surfaces,
// and the sidebar badge corner asserted against the avatar rect. The header
// utilities seat is session-scoped and hides its chrome while the session is
// blank, so the model round precedes the toolbar assertions. The session used
// is the proactive resident (bot avatar + boot-seeded schedules); the composer
// is a Lexical contenteditable, so the prompt lands through keyboard.insertText
// and completion is the active schedule mark on this run's selected row, never
// a text sentinel the prompt itself echoes. Frames double as the PR GIF storyboard.
import { acknowledgeOverlays, cleanupBackdrop } from '../scripts/deploy/verify-kit/ego-page.mjs'
const { test } = globalThis.__VERIFY_KIT__

const FRAMES = process.env.DSH_EVIDENCE_DIR ?? '/root/.dsh/evidence/session-toolbar-icon-dedup/frames'

async function clearOverlays(page) {
  await acknowledgeOverlays(page, { rounds: 2 })
  await cleanupBackdrop(page)
}

async function waitReady(page) {
  for (let i = 0; i < 60; i++) {
    const ready = await page.evaluate(() =>
      [...document.querySelectorAll('button[aria-label]')].some(b => ['新建会话', 'New session'].includes(b.getAttribute('aria-label'))))
    if (ready) return
    await page.waitForTimeout(700)
  }
  throw new Error('app did not become ready (no 新建会话 button)')
}

/** Header utility buttons: the history button by its stable aria-label, the schedule trigger by its sprite clock seam. */
async function headerButtons(page) {
  return page.evaluate(() => {
    const utilities = document.querySelector('[data-slot="conversation.session.header.utilities"]')
    if (utilities === null) return { found: false, utilities: false }
    const labels = [...utilities.querySelectorAll('button[aria-label]')].map(b => b.getAttribute('aria-label'))
    const history = utilities.querySelector('button[aria-label="消息记录"], button[aria-label="Message history"]')
    const schedule = [...utilities.querySelectorAll('button[aria-label]')]
      .find(b => /自动化任务|automation task/iu.test(b.getAttribute('aria-label') || '') && b.querySelector('use[href*="clock"]') !== null)
    if (history === undefined || schedule === undefined) return { found: false, utilities: true, labels, history: Boolean(history), schedule: Boolean(schedule) }
    const h = history.getBoundingClientRect(); const s = schedule.getBoundingClientRect()
    return {
      found: true,
      labels,
      historySvg: history.querySelector('svg')?.innerHTML.slice(0, 400) ?? '',
      historyHasClockSeam: history.querySelector('use[href*="clock"], circle') !== null,
      scheduleHasClockSeam: schedule.querySelector('use[href*="clock"]') !== null,
      historyRect: { x: h.x, y: h.y, width: h.width, height: h.height },
      scheduleRect: { x: s.x, y: s.y, width: s.width, height: s.height },
    }
  })
}

/** The session row whose avatar seat rendered content and whose schedule mark is mounted. */
async function badgeGeometry(page, rowKey) {
  return page.evaluate((key) => {
    const rows = [...document.querySelectorAll('[data-row-key^="session:"]')]
      .filter(row => key === undefined || row.getAttribute('data-row-key') === key)
    for (const row of rows) {
      const avatar = row.querySelector('[data-slot="sidebar.session.row.avatar"] [data-slot-item]:not(:empty)')
      const mark = row.querySelector('[data-session-schedule-mark]')
      if (avatar === null || mark === null) continue
      const wrapper = mark.closest('[class*="rowLeading"]') ?? mark.parentElement
      // The seat Anchor is display:contents; the rendered avatar box is its
      // first element child, equal to the 20px leading cell when populated.
      const a = (avatar.firstElementChild ?? wrapper.parentElement).getBoundingClientRect()
      const m = mark.getBoundingClientRect(); const w = wrapper.getBoundingClientRect()
      const title = row.querySelector('[data-slot="sidebar.session.row.leading"]')?.parentElement?.nextElementSibling?.getBoundingClientRect()
      return {
        found: true,
        rowKey: row.getAttribute('data-row-key'),
        count: Number((mark.textContent || '').match(/\d+/u)?.[0] ?? 0),
        avatar: { l: a.left, t: a.top, r: a.right, b: a.bottom },
        mark: { l: m.left, t: m.top, r: m.right, b: m.bottom },
        wrapper: { l: w.left, t: w.top, r: w.right, b: w.bottom },
        titleLeft: title?.left ?? null,
      }
    }
    return { found: false }
  }, rowKey)
}

test('real schedule_create round, distinct toolbar icons, and the avatar badge corner', async ({ page, shot }) => {
  await clearOverlays(page)
  await waitReady(page)
  // Open a new session on the built-in bot preset so the row owns an avatar.
  // The picker surface is a dialog/listbox, not role=menu; keep it open while
  // the bot preset catalog arrives and only click the chip when it is closed.
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('button[aria-label]')].find(b => ['新建会话', 'New session'].includes(b.getAttribute('aria-label')))
    button?.click()
  })
  await page.waitForTimeout(1200)
  let bot = { ok: false }
  for (let i = 0; i < 60; i++) {
    // Onboarding dialogs can appear after the new-session click and masquerade
    // as the picker surface; dismiss them before addressing the preset chip.
    await acknowledgeOverlays(page, { rounds: 1 })
    bot = await page.evaluate(() => {
      const option = [...document.querySelectorAll('[role="menuitem"], [role="option"], [role="dialog"] button, [role="listbox"] button, [role="menu"] button')]
        .find(el => (el.textContent || '').trim().startsWith('超级助手') && !(el.textContent || '').includes('后台'))
      if (option !== undefined) {
        option.click()
        return { ok: true, label: (option.textContent || '').trim().slice(0, 60), role: option.getAttribute('role') }
      }
      const surfaces = [...document.querySelectorAll('[role="menu"], [role="dialog"], [role="listbox"]')]
      const pickerOpen = surfaces.some(s => /标准模式|Standard mode|内置|Built-in/u.test(s.textContent || ''))
      if (!pickerOpen) {
        const chip = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '标准模式' || (b.textContent || '').trim() === 'Standard mode')
        chip?.click()
      }
      return { ok: false, pickerOpen }
    })
    if (bot.ok) break
    await page.waitForTimeout(1000)
  }
  if (!bot.ok) {
    const diag = await page.evaluate(() => ({
      slotErrors: [...document.querySelectorAll('[data-slot-error]')].map(e => e.getAttribute('data-slot-error')),
      pickerTexts: [...document.querySelectorAll('[role="menuitem"], [role="option"], [role="dialog"] button, [role="listbox"] button')]
        .map(e => (e.textContent || '').trim().slice(0, 40)).slice(0, 40),
    }))
    throw new Error(`built-in bot preset option not found in the picker: ${JSON.stringify(diag)}`)
  }
  await page.waitForTimeout(900)
  console.log('BOT-PRESET:', JSON.stringify(bot))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(700)
  // Preset selection creates the session row but leaves the workspace trigger
  // active; open the row so the composer binds its Lexical editor.
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('[data-row-key^="session:"]')]
      .find(r => (r.textContent || '').includes('超级助手') && !(r.textContent || '').includes('后台'))
    row?.click()
  })
  await page.waitForTimeout(1200)
  console.log('BOT-SESSION: opened bot-preset session row')
  // Scope every completion and geometry assertion to this run's session: the
  // web profile's proactive resident row also carries an avatar and a mark.
  const selectedKey = await page.evaluate(() =>
    document.querySelector('[data-row-key^="session:"][aria-selected="true"]')?.getAttribute('data-row-key'))
  if (selectedKey === undefined || selectedKey === null) throw new Error('opened bot session row is not selected in the sidebar')
  // One real model round: create the scheduled task for this session. The
  // Lexical composer takes keyboard insertion, not DOM text writes; the
  // contenteditable host appears once the draft editor binds after preset switch.
  let composerReady = false
  for (let i = 0; i < 20; i++) {
    composerReady = await page.evaluate(() => {
      const box = document.querySelector('[contenteditable="true"]')
      if (box === null) return false
      box.focus()
      return true
    })
    if (composerReady) break
    await page.waitForTimeout(800)
  }
  if (!composerReady) {
    const diag = await page.evaluate(() => ({
      url: location.pathname,
      editables: [...document.querySelectorAll('[contenteditable]')].map(e => e.getAttribute('contenteditable')),
      textareas: document.querySelectorAll('textarea').length,
      composerCard: document.querySelectorAll('[data-composer-card]').length,
      openMenus: document.querySelectorAll('[role="menu"], [role="dialog"]').length,
      buttons: [...document.querySelectorAll('button[aria-label]')].map(b => b.getAttribute('aria-label')).slice(0, 30),
    }))
    throw new Error(`composer contenteditable not found: ${JSON.stringify(diag)}`)
  }
  // The resident row already carries boot-seeded schedules; completion is the
  // mark count growing past its pre-send value, not mere mark presence.
  const before = await badgeGeometry(page, selectedKey)
  const initialCount = before.found ? before.count : 0
  await page.keyboard.insertText('请用 schedule_create 工具为当前会话创建一个定时任务：标题「图标验收提醒」，每天 09:00（Asia/Shanghai）投递一句「早上好，这是图标验收提醒」。不要做其他事。完成后只回复：已创建。')
  await page.waitForTimeout(500)
  let sendClicked = false
  for (let i = 0; i < 10; i++) {
    sendClicked = await page.evaluate(() => {
      const send = [...document.querySelectorAll('button[aria-label]')].find(b => (b.getAttribute('aria-label') || '') === '发送消息' || (b.getAttribute('aria-label') || '') === 'Send message')
      if (send === undefined) return false
      send.click()
      return true
    })
    if (sendClicked) break
    await page.waitForTimeout(800)
  }
  if (!sendClicked) {
    // The composer keymap sends on Enter; use it when the button face is absent.
    await page.evaluate(() => { document.querySelector('[contenteditable="true"]')?.focus() })
    await page.keyboard.press('Enter')
  }
  let sent = false
  for (let i = 0; i < 20; i++) {
    sent = await page.evaluate(() =>
      [...document.querySelectorAll('[data-slot="conversation.user.text.node"]')].some(n => (n.textContent || '').includes('图标验收提醒')))
    if (sent) break
    await page.waitForTimeout(800)
  }
  if (!sent) {
    const diag = await page.evaluate(() => ({
      active: document.activeElement?.tagName + ':' + (document.activeElement?.getAttribute('contenteditable') ?? ''),
      draft: (document.querySelector('[contenteditable="true"]')?.textContent ?? '').slice(0, 60),
      buttons: [...document.querySelectorAll('button[aria-label]')].map(b => b.getAttribute('aria-label')).slice(0, 25),
    }))
    throw new Error(`prompt never reached the conversation as a user message: ${JSON.stringify(diag)}`)
  }
  // Completion is the active schedule mark on this session's sidebar row: the
  // model round's schedule_create committed and the catalog projected it.
  let geom = { found: false }
  for (let i = 0; i < 50; i++) {
    geom = await badgeGeometry(page, selectedKey)
    if (geom.found && geom.count > initialCount) break
    await page.waitForTimeout(1500)
  }
  if (!geom.found || geom.count <= initialCount) {
    const diag = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('[data-row-key^="session:"]')].map(r => ({
        key: r.getAttribute('data-row-key'),
        text: (r.textContent || '').trim().slice(0, 30),
        avatar: r.querySelector('[data-slot="sidebar.session.row.avatar"] [data-slot-item]:not(:empty)') !== null,
        mark: r.querySelector('[data-session-schedule-mark]') !== null,
      })),
      alerts: [...document.querySelectorAll('[role="alert"]')].map(a => (a.textContent || '').trim().slice(0, 120)),
      conversationTail: (document.querySelector('[data-slot="conversation.chat"]')?.textContent || document.body.innerText || '').slice(-400),
    }))
    throw new Error(`real model round did not produce an active schedule on the bot-preset session row: ${JSON.stringify(diag)}`)
  }
  console.log('MODEL-ROUND: schedule_create committed; sidebar mark mounted')
  await page.waitForTimeout(1500)
  // The persisted session now renders the session-scoped header utilities.
  let buttons = { found: false }
  for (let i = 0; i < 20; i++) {
    buttons = await headerButtons(page)
    if (buttons.found) break
    await page.waitForTimeout(1000)
  }
  if (!buttons.found) throw new Error(`header utility pair missing: ${JSON.stringify(buttons)}`)
  if (buttons.historyHasClockSeam) throw new Error('message-history button still draws a clock glyph')
  if (!buttons.scheduleHasClockSeam) throw new Error('schedule trigger lost its sprite clock')
  if (buttons.historySvg === '') throw new Error('message-history button has no glyph')
  console.log('TOOLBAR-PAIR:', JSON.stringify({ labels: buttons.labels, historyHasClockSeam: buttons.historyHasClockSeam, scheduleHasClockSeam: buttons.scheduleHasClockSeam }))
  await shot.set({ dir: FRAMES, name: '00-toolbar-pair', viewports: ['desktop'], fullPage: false })
  // Hover each button so the storyboard shows the two distinct controls.
  await page.hover('[data-slot="conversation.session.header.utilities"] button[aria-label="消息记录"], [data-slot="conversation.session.header.utilities"] button[aria-label="Message history"]')
  await page.waitForTimeout(500)
  await shot.set({ dir: FRAMES, name: '01-hover-history', viewports: ['desktop'], fullPage: false })
  await page.hover('[data-slot="conversation.session.header.utilities"] button[aria-label*="自动化任务"], [data-slot="conversation.session.header.utilities"] button[aria-label*="automation task"]')
  await page.waitForTimeout(500)
  await shot.set({ dir: FRAMES, name: '02-hover-schedule', viewports: ['desktop'], fullPage: false })
  // Click history: the search modal opens with its locale title.
  await page.evaluate(() => {
    document.querySelector('[data-slot="conversation.session.header.utilities"] button[aria-label="消息记录"], [data-slot="conversation.session.header.utilities"] button[aria-label="Message history"]')?.click()
  })
  await page.waitForTimeout(1200)
  const modal = await page.evaluate(() => {
    const input = document.querySelector('input[aria-label="搜索消息记录"], input[aria-label="Search message history"]')
    return { open: input !== null }
  })
  if (!modal.open) throw new Error('message-history modal did not open')
  await shot.set({ dir: FRAMES, name: '03-history-modal', viewports: ['desktop'], fullPage: false })
  await page.evaluate(() => {
    const close = [...document.querySelectorAll('button[aria-label]')].find(b => ['关闭', 'Close'].includes(b.getAttribute('aria-label')))
    close?.click()
  })
  await page.waitForTimeout(700)
  // Click the schedule trigger: its catalog surface opens.
  await page.evaluate(() => {
    const utilities = document.querySelector('[data-slot="conversation.session.header.utilities"]')
    const schedule = [...utilities.querySelectorAll('button[aria-label]')]
      .find(b => /自动化任务|automation task/iu.test(b.getAttribute('aria-label') || '') && b.querySelector('use[href*="clock"]') !== null)
    schedule?.click()
  })
  await page.waitForTimeout(1500)
  await shot.set({ dir: FRAMES, name: '04-schedule-surface', viewports: ['desktop'], fullPage: false })
  // Badge corner geometry against the avatar rect (same offsets as the status badge).
  geom = await badgeGeometry(page, selectedKey)
  if (!geom.found) throw new Error('badge row vanished before the geometry assertion')
  const cornerRight = geom.wrapper.r - geom.avatar.r
  const cornerBottom = geom.wrapper.b - geom.avatar.b
  if (Math.abs(cornerRight - 2) > 0.75 || Math.abs(cornerBottom - 1) > 0.75) {
    const diag = await page.evaluate((key) => {
      const row = document.querySelector(`[data-row-key="${key}"]`)
      const mark = row?.querySelector('[data-session-schedule-mark]')
      const wrapper = mark?.closest('[class*="rowLeading"]') ?? mark?.parentElement
      const avatar = row?.querySelector('[data-slot="sidebar.session.row.avatar"] [data-slot-item]:not(:empty)')
      const cs = wrapper === undefined || wrapper === null ? null : getComputedStyle(wrapper)
      return {
        wrapperClass: wrapper?.className,
        position: cs?.position,
        width: cs?.width,
        right: cs?.right,
        avatarRect: (({ x, y, width, height }) => ({ x, y, width, height }))(avatar?.getBoundingClientRect() ?? {}),
        wrapperRect: (({ x, y, width, height }) => ({ x, y, width, height }))(wrapper?.getBoundingClientRect() ?? {}),
        markRect: (({ x, y, width, height }) => ({ x, y, width, height }))(mark?.getBoundingClientRect() ?? {}),
        cellRect: (({ x, y, width, height }) => ({ x, y, width, height }))(wrapper?.parentElement?.getBoundingClientRect() ?? {}),
        offsetParentClass: wrapper?.offsetParent?.className?.slice(0, 60),
        avatarDisplay: avatar === null || avatar === undefined ? null : getComputedStyle(avatar).display,
      }
    }, selectedKey)
    throw new Error(`badge wrapper not at the status-badge corner: right=${String(cornerRight)} bottom=${String(cornerBottom)} diag=${JSON.stringify(diag)}`)
  }
  if (geom.mark.l < geom.avatar.r - 8) throw new Error('schedule mark still inline between avatar and title')
  if (geom.titleLeft !== null && geom.titleLeft <= geom.avatar.r) throw new Error('title does not follow the leading cell')
  console.log('BADGE-CORNER:', JSON.stringify(geom))
  await shot.set({ dir: FRAMES, name: '05-sidebar-badge', viewports: ['desktop'], fullPage: false })
  await page.screenshot({
    path: `${FRAMES}/06-row-closeup.png`,
    clip: { x: Math.max(0, geom.avatar.l - 24), y: Math.max(0, geom.avatar.t - 16), width: 320, height: 52 },
  })
  // Hover the row: the hover card keeps the schedule section.
  await page.evaluate((key) => {
    const row = document.querySelector(`[data-row-key="${key}"]`)
    row?.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }))
  }, geom.rowKey)
  await page.waitForTimeout(1400)
  await shot.set({ dir: FRAMES, name: '07-row-hovercard', viewports: ['desktop'], fullPage: false })
})
