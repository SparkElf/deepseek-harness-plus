/** Shared acceptance flows: every repeated UI walk lives here once; carrier URLs and ports are always parameters. */
import { gotoStable, acknowledgeOverlays, cleanupBackdrop, clickByText, clickPanelRow, clickWithFallback, waitForText, pageText } from './ego-page.mjs'
import { loginDsh, loginPortal } from './ego-login.mjs'

/** Nav row labels cover the zh default and the fresh-home English default; panel flows match them exactly, never as substring text. */
const NAV = {
  knowledge: ['知识库', 'Knowledge Base', 'Knowledge'],
  skills: ['技能中心', '技能', 'Skill Center', 'Skills'],
  plugins: ['插件市场', 'Plugin Market', 'Plugins', '插件'],
  agents: ['智能体', 'Agents', '自动化任务', 'Automation'],
}

/**
 * Open a direct DSH web carrier (3080 production, :3091 isolated target, or any spare port).
 * @param page - ego page.
 * @param options - `{url, token?, cookieFile?, stateFile?, distro?, readyTimeout?}`; url is the carrier base, never hardcoded here.
 * @returns `{login, ready}` with the login mode and the matched nav marker.
 */
export async function openDsh(page, { url, token, cookieFile, stateFile, distro, readyTimeout = 45000 }) {
  const login = await loginDsh(page, { baseUrl: url, token, cookieFile, stateFile, distro, readyTimeout })
  await acknowledgeOverlays(page)
  const ready = await waitForText(page, [...NAV.knowledge, ...NAV.skills, '会话', 'Sessions', 'New session', '新建会话'], { timeout: readyTimeout })
  return { login, ready }
}

/**
 * Open the portal-embedded AI workspace: portal login → `/ai/dsh` → DSH iframe ready.
 * @param page - ego page.
 * @param options - `{portalUrl, credentialsFile, dshPath?, loginQuery?, stateFile?, distro?, readyTimeout?}`.
 * @returns `{login, iframe, ready}`; iframe reports whether a DSH iframe was found.
 */
export async function openAiWorkspace(page, { portalUrl, credentialsFile, dshPath = '/ai/dsh', loginQuery = '?test=true', stateFile, distro, readyTimeout = 90000 }) {
  const login = await loginPortal(page, { baseUrl: portalUrl, credentialsFile, loginQuery, stateFile, distro, readyTimeout })
  await gotoStable(page, portalUrl.replace(/\/$/u, '') + dshPath, { timeout: readyTimeout })
  try {
    await page.waitForSelector('iframe', { timeout: readyTimeout })
  } catch (error) {
    const head = String(await page.snapshot()).slice(0, 200)
    throw new Error(`flows: DSH iframe never appeared at ${dshPath} within ${String(readyTimeout)}ms (page head: ${head})`)
  }
  const iframe = await page.evaluate(() => {
    const frames = [...document.querySelectorAll('iframe')]
    const dsh = frames.find(frame => /\/dsh|:32000/iu.test(frame.src || ''))
    // The embed URL carries a short-lived tab JWT; evidence keeps only the route prefix.
    const src = dsh ? dsh.src.replace(/(\/dsh\/t\/).*/u, '$1<redacted>') : null
    return { found: Boolean(dsh), src, count: frames.length }
  })
  const ready = await waitForText(page, [...NAV.knowledge, ...NAV.skills, '会话', 'Sessions'], { timeout: readyTimeout })
  await acknowledgeOverlays(page)
  return { login, iframe, ready }
}

async function navTo(page, candidates, markers, timeout) {
  const clicked = await clickByText(page, candidates, { timeout: 10000 })
  const ready = await waitForText(page, markers, { timeout })
  return { clicked, ready }
}

/** Panel destinations resolve through exact sidebar-row labels so session titles containing the label never win the click. */
async function navToPanel(page, candidates, markers, timeout) {
  const clicked = await clickPanelRow(page, candidates, { timeout: 10000 })
  const ready = await waitForText(page, markers, { timeout })
  return { clicked, ready }
}

/**
 * Navigate to the knowledge base destination.
 * @param page - ego page on a DSH carrier (direct or portal iframe; ego actions search frames).
 * @param options - `{labels?, markers?, timeout?}`; labels are exact sidebar row labels (aria-label, then exact row text), never substring text.
 * @returns `{clicked, ready}` evidence.
 */
export async function navKnowledge(page, { labels = NAV.knowledge, markers = ['知识库', 'Knowledge', '图谱', 'Graph', '文档', 'Documents'], timeout = 30000 } = {}) {
  return navToPanel(page, labels, markers, timeout)
}

/**
 * Navigate to the skill center destination.
 * @param page - ego page on a DSH carrier.
 * @param options - `{labels?, markers?, timeout?}`; labels are exact sidebar row labels (aria-label, then exact row text), never substring text.
 * @returns `{clicked, ready}` evidence.
 */
export async function navSkills(page, { labels = NAV.skills, markers = ['技能', 'Skill', '内置', 'Built-in', '个人', 'Personal'], timeout = 30000 } = {}) {
  return navToPanel(page, labels, markers, timeout)
}

/**
 * Navigate to the plugin market destination.
 * @param page - ego page on a DSH carrier.
 * @param options - `{labels?, markers?, timeout?}`; labels are exact sidebar row labels (aria-label, then exact row text), never substring text.
 * @returns `{clicked, ready}` evidence.
 */
export async function navPlugins(page, { labels = NAV.plugins, markers = ['插件', 'Plugin', '市场', 'Market', '安装', 'Install'], timeout = 30000 } = {}) {
  return navToPanel(page, labels, markers, timeout)
}

/**
 * Navigate to the agents/automation destination.
 * @param page - ego page on a DSH carrier.
 * @param options - `{labels?, markers?, timeout?}`; labels are exact sidebar row labels (aria-label, then exact row text), never substring text.
 * @returns `{clicked, ready}` evidence.
 */
export async function navAgents(page, { labels = NAV.agents, markers = ['智能体', 'Agent', '自动化', 'Automation', '工作流', 'Workflow'], timeout = 30000 } = {}) {
  return navToPanel(page, labels, markers, timeout)
}

/**
 * Open the built-in super assistant entry.
 * @param page - ego page on a DSH carrier with the bot capability.
 * @param options - `{labels?, markers?, timeout?}`.
 * @returns `{clicked, ready}` evidence.
 */
export async function openSuperAssistant(page, { labels = ['超级助手', 'Super Assistant', 'Super assistant'], markers = ['超级助手', 'Super Assistant', '对话', 'Chat', '会话'], timeout = 30000 } = {}) {
  return navTo(page, labels, markers, timeout)
}

/**
 * Open the share panel from the current session/page.
 * @param page - ego page on a DSH carrier.
 * @param options - `{labels?, markers?, timeout?}`.
 * @returns `{clicked, ready}` evidence.
 */
export async function openSharePanel(page, { labels = ['分享', 'Share'], markers = ['分享', 'Share', '链接', 'Link', '复制', 'Copy'], timeout = 20000 } = {}) {
  return navTo(page, labels, markers, timeout)
}

/**
 * Open a cockpit share link as an external visitor (no login).
 * @param page - ego page.
 * @param options - `{shareUrl, markers?, timeout?}`; shareUrl is the full external link.
 * @returns `{ready}` evidence from the external view.
 */
export async function openCockpitShare(page, { shareUrl, markers = ['驾驶舱', 'Cockpit', '分享', 'Share', '会话'], timeout = 60000 }) {
  if (!shareUrl) throw new Error('flows: openCockpitShare requires shareUrl')
  await gotoStable(page, shareUrl, { strategy: 'commit', timeout })
  const ready = await waitForText(page, markers, { timeout })
  return { ready }
}

/**
 * Read the model selector's current value and options without changing the selection.
 * @param page - ego page on a DSH carrier.
 * @param options - `{selectors?, timeout?}`; selectors are CSS candidates for the selector trigger.
 * @returns `{current, options}` read from the opened panel; Escape closes it.
 */
export async function readModelSelector(page, { selectors = ['[data-testid="model-selector"]', '[class*="model-select"]', '[aria-label*="model" i]'], timeout = 15000 } = {}) {
  let opened = null
  let lastError
  for (const selector of selectors) {
    try {
      opened = await clickWithFallback(page, selector, { timeout: 5000 })
      break
    } catch (error) {
      lastError = error
    }
  }
  if (!opened) throw new Error(`flows: model selector not found via [${selectors.join('|')}]: ${String(lastError).slice(0, 200)}`)
  await page.waitForTimeout(800)
  const read = await page.evaluate(() => {
    const listboxes = [...document.querySelectorAll('[role=listbox], [role=menu], [class*="dropdown"], [class*="popover"]')]
    const visible = listboxes.filter(el => el.getBoundingClientRect().height > 0)
    const options = visible.flatMap(el => [...el.querySelectorAll('[role=option], [role=menuitem], li, button')].map(node => (node.textContent || '').trim()).filter(Boolean))
    return { options: [...new Set(options)].slice(0, 30) }
  })
  await page.keyboard.press('Escape')
  const text = await pageText(page, { full: false })
  const current = read.options.find(option => text.includes(option)) ?? null
  return { current, options: read.options }
}

/** Account-menu aria-labels (zh/en) owning the Settings entry on the web carrier. */
const ACCOUNT_MENU_LABELS = ['账号菜单', 'Account menu']

/**
 * Open Settings through the account menu and land on the General section, the
 * home of the proactive master switch (`settings.general.item`). The former
 * Memory-section walk is gone from this carrier: a substring 记忆 click matched
 * the 记忆守护会话 sidebar session and opened its schedule detail instead.
 * @param page - ego page on a DSH carrier with the settings shell.
 * @param options - `{accountLabels?, settingsLabels?, markers?, timeout?}`; accountLabels are exact aria-labels, settingsLabels are menu-item text prefixes (the item appends its shortcut keycap), markers are General-section text.
 * @returns `{clicked, ready}` evidence.
 */
export async function openMemorySettings(page, { accountLabels = ACCOUNT_MENU_LABELS, settingsLabels = ['设置', 'Settings'], markers = ['通用设置', 'General', '常规', 'Preferences'], timeout = 30000 } = {}) {
  const accountSelector = accountLabels.map(label => `button[aria-label="${label}"]`).join(', ')
  const account = await clickWithFallback(page, accountSelector, { timeout: 10000 })
  await page.waitForTimeout(700)
  const settings = await page.evaluate(labels => {
    const items = [...document.querySelectorAll('[role=menu] [role=menuitem], [role=menu] button, [role=menuitem], [role=menuitembutton]')]
    const item = items.find(node => labels.some(label => (node.textContent || '').trim().startsWith(label)))
    if (!item) return null
    item.click()
    return (item.textContent || '').trim().slice(0, 40)
  }, settingsLabels)
  if (settings === null) throw new Error(`flows: settings entry [${settingsLabels.join('|')}] not found in the account menu`)
  await page.waitForTimeout(800)
  const open = await page.evaluate(() => Boolean(document.querySelector('[data-shortcut-modal="settings"]')))
  if (!open) throw new Error('flows: settings modal did not open from the account menu')
  const ready = await waitForText(page, markers, { timeout })
  return { clicked: { account, settings }, ready }
}

/** Task-list aria-labels (zh/en/ja) scoping schedule row reads away from sidebar session titles. */
export const SCHEDULE_LIST_LABELS = ['任务列表', 'Task catalog', 'タスク一覧']

/**
 * Read one automation task row inside the task-list container only: a sidebar
 * session titled like a schedule (proactive:heartbeat, 记忆守护会话) never
 * matches. The row is the button whose aria-label equals the task title.
 * @param page - ego page on the automation panel.
 * @param options - `{title, listLabels?, pausedLabels?, timeout?, interval?}`; title is the exact task title, pausedLabels are the row's paused-status markers.
 * @returns `{present, paused, text}`; present=false (paused=null) when the list or row never appeared within timeout.
 */
export async function readScheduleRow(page, { title, listLabels = SCHEDULE_LIST_LABELS, pausedLabels = ['已暂停', 'Paused'], timeout = 10000, interval = 500 } = {}) {
  const deadline = Date.now() + timeout
  for (;;) {
    const row = await page.evaluate(({ title, listLabels, pausedLabels }) => {
      for (const label of listLabels) {
        for (const list of document.querySelectorAll(`ul[aria-label="${label}"]`)) {
          const row = [...list.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === title)
          if (row) {
            const text = (row.textContent || '').replace(/\s+/gu, ' ').trim()
            return { present: true, paused: pausedLabels.some(marker => text.includes(marker)), text: text.slice(0, 200) }
          }
        }
      }
      return { present: false, paused: null, text: '' }
    }, { title, listLabels, pausedLabels })
    if (row.present || Date.now() >= deadline) return row
    await page.waitForTimeout(interval)
  }
}

/**
 * Dismiss visible toasts and onboarding overlays without taking the foreground.
 * @param page - ego page.
 * @param options - `{rounds?}` passed to acknowledgeOverlays.
 * @returns dismissed overlay descriptors.
 */
export async function dismissToast(page, { rounds = 3 } = {}) {
  const toasts = await page.evaluate(() => {
    const closed = []
    for (const toast of document.querySelectorAll('[class*="toast"], [class*="notification"], [role=status]')) {
      const close = [...toast.querySelectorAll('button')].find(button => /close|关闭/iu.test(button.getAttribute('aria-label') || '') || button.querySelector('svg'))
      if (close) {
        close.click()
        closed.push((toast.textContent || '').trim().slice(0, 60))
      }
    }
    return closed
  })
  const overlays = await acknowledgeOverlays(page, { rounds })
  return { toasts, overlays }
}

/**
 * Acknowledge onboarding/preview overlays and clean the backdrop/inert leftovers in one walk.
 * @param page - ego page.
 * @param options - `{rounds?}` passed to acknowledgeOverlays.
 * @returns `{overlays, cleaned}`: dismissed overlay descriptors and cleanup labels.
 */
export async function clearOverlays(page, { rounds = 2 } = {}) {
  const overlays = await acknowledgeOverlays(page, { rounds })
  const cleaned = await cleanupBackdrop(page)
  return { overlays, cleaned }
}

/**
 * Poll for the app shell's new-session button, the readiness marker acceptance walks use
 * after login or reload.
 * @param page - ego page on a DSH carrier.
 * @param options - `{labels?, timeout?, interval?}`; labels are exact button aria-labels (zh/en).
 * @returns `{ready}` with the matched aria-label.
 * @throws when no marker button appears within timeout.
 */
export async function waitAppReady(page, { labels = ['新建会话', 'New session'], timeout = 28000, interval = 700 } = {}) {
  const deadline = Date.now() + timeout
  for (;;) {
    const ready = await page.evaluate(candidates => {
      const hit = [...document.querySelectorAll('button[aria-label]')]
        .find(button => candidates.includes(button.getAttribute('aria-label')))
      return hit ? hit.getAttribute('aria-label') : null
    }, labels)
    if (ready !== null) return { ready }
    if (Date.now() >= deadline) throw new Error(`flows: app did not become ready (no [${labels.join('|')}] button within ${String(timeout)}ms)`)
    await page.waitForTimeout(interval)
  }
}

/**
 * Create and open a fresh session chat from the home shell: new-session button → first
 * session row → right-column affordance. The expand button renders only while the right
 * column is collapsed; an already-open panel (the state persists in the browser profile
 * across runs) is equally ready. The header chrome (panel toggle) stays hidden until a
 * message is sent ({@link revealSessionChrome}). Readiness is waited on selectors, never a fixed sleep.
 * @param page - ego page on a DSH carrier at the home shell.
 * @param options - `{newSessionLabels?, readyTimeout?, rowTimeout?, expandTimeout?}`; labels are exact button aria-labels (zh/en).
 * @returns `{created: true}` after the session row is selected and the right column is addressable (collapsed expand button or open panel).
 * @throws when the shell never becomes ready, the new-session button is absent, or the row/right-column selectors never appear.
 */
export async function openSessionChat(page, { newSessionLabels = ['新建会话', 'New session'], readyTimeout = 28000, rowTimeout = 30000, expandTimeout = 30000 } = {}) {
  await waitAppReady(page, { timeout: readyTimeout })
  await clearOverlays(page)
  const clicked = await page.evaluate(labels => {
    const hit = [...document.querySelectorAll('button[aria-label]')].find(button => labels.includes(button.getAttribute('aria-label')))
    if (hit === undefined) return false
    hit.click()
    return true
  }, newSessionLabels)
  if (!clicked) throw new Error(`flows: new-session button [${newSessionLabels.join('|')}] not found`)
  await page.waitForSelector('[data-row-key^="session:"]', { timeout: rowTimeout })
  await page.evaluate(() => { document.querySelector('[data-row-key^="session:"]')?.click() })
  await page.waitForSelector('[data-sidebar-right-expand], [data-sidebar-right-panel][data-sidebar-right-open]', { timeout: expandTimeout })
  return { created: true }
}

/**
 * Open the right sidebar when collapsed and wait until its panel is open; an already-open
 * panel is left untouched. The expand affordance only renders while the column is collapsed,
 * and the open/collapsed state persists in the browser profile across acceptance runs.
 * @param page - ego page with a session chat open ({@link openSessionChat}).
 * @param options - `{timeout?}` for the open-panel wait.
 * @returns `{clicked}`; clicked=true means the expand button was pressed.
 * @throws when the panel never reaches the open state within timeout.
 */
export async function openRightSidebar(page, { timeout = 15000 } = {}) {
  const clicked = await page.evaluate(() => {
    const expand = document.querySelector('[data-sidebar-right-expand]')
    if (expand === null) return false
    expand.click()
    return true
  })
  await page.waitForSelector('[data-sidebar-right-panel][data-sidebar-right-open]', { timeout })
  return { clicked }
}

/**
 * Reveal the header chrome a blank session hides: when the panel toggle is absent, send one
 * composer message and wait for the toggle to render; an already-visible toggle is left untouched
 * and no message is sent. The message rides ego's keyboard insertText so the composer receives
 * real input events.
 * @param page - ego page with a session chat open ({@link openSessionChat}).
 * @param options - `{message?, composerSelector?, toggleSelector?, timeout?, settle?}`; settle is the post-toggle animation stabilization in milliseconds.
 * @returns `{revealed, alreadyVisible}`; revealed=true means one message was sent to bring the chrome up.
 * @throws when the toggle never renders within timeout after the message.
 */
export async function revealSessionChrome(page, { message = 'hello', composerSelector = '[data-composer-input]', toggleSelector = '[data-session-panel-toggle]', timeout = 30000, settle = 600 } = {}) {
  const visible = await page.evaluate(selector => Boolean(document.querySelector(selector)), toggleSelector)
  if (visible) return { revealed: false, alreadyVisible: true }
  await page.focus(composerSelector)
  await page.keyboard.insertText(message)
  await page.press(composerSelector, 'Enter')
  await page.waitForSelector(toggleSelector, { timeout })
  await page.waitForTimeout(settle)
  return { revealed: true, alreadyVisible: false }
}

/**
 * Clear the carrier origin's localStorage at the browser level so an acceptance run starts from
 * factory defaults. The ego browser profile persists DSH layout and preference keys across runs,
 * and an in-app `localStorage.removeItem` is defeated by the store's pagehide flush on reload;
 * a CDP origin clear on the not-yet-mutated login page survives the next reload (verified on :3091).
 * @param page - ego page already on the carrier origin (post-login, before any store mutation).
 * @returns `{origin}` whose local storage was cleared.
 */
export async function resetCarrierStorage(page) {
  const origin = new URL(await page.url()).origin
  await page.cdp('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage' })
  return { origin }
}

/**
 * Expand one collapsed sidebar workspace group by its header text prefix.
 * @param page - ego page on a DSH carrier.
 * @param options - `{label, settle?}`; label is the workspace header text prefix (e.g. `projects`), matched only on `data-row-key^="workspace:"` header rows, never session rows; settle is the post-click wait in milliseconds.
 * @returns `{found, expanded}`; expanded is the header's aria-expanded state before the click.
 */
export async function expandSidebarGroup(page, { label, settle = 900 } = {}) {
  if (!label) throw new Error('flows: expandSidebarGroup requires label')
  const state = await page.evaluate(prefix => {
    const header = [...document.querySelectorAll('[data-row-key^="workspace:"]')]
      .find(row => (row.textContent || '').replace(/\s+/gu, ' ').trim().startsWith(prefix))
    if (header === undefined) return { found: false, expanded: false }
    const expanded = header.getAttribute('aria-expanded') === 'true'
    if (!expanded) header.click()
    return { found: true, expanded }
  }, label)
  if (state.found && !state.expanded) await page.waitForTimeout(settle)
  return state
}

/**
 * Read sidebar session rows whose text contains a title, with their group, pin, and bot avatar.
 * @param page - ego page on a DSH carrier.
 * @param options - `{title, ungroupedLabels?, pinnedLabels?}`; title is the session-title substring selecting rows; ungroupedLabels mark the default bucket; pinnedLabels are the pin icon aria-labels (zh/en).
 * @returns one `{key, groupLabel, ungrouped, pinned, avatar}` per matched row; groupLabel walks back to the nearest workspace header, avatar is the `data-bot-avatar` value or null.
 */
export async function readSessionRows(page, { title, ungroupedLabels = ['未分组', 'Ungrouped'], pinnedLabels = ['已置顶', 'Pinned'] } = {}) {
  if (!title) throw new Error('flows: readSessionRows requires title')
  return page.evaluate(({ title, ungroupedLabels, pinnedLabels }) => {
    const rows = [...document.querySelectorAll('[data-row-key^="session:"]')]
    const named = rows.filter(row => (row.textContent || '').includes(title))
    return named.map(row => {
      const group = row.closest('[role="group"]')
      let header = group?.previousElementSibling
      while (header != null && !header.getAttribute('data-row-key')?.startsWith('workspace:')) header = header.previousElementSibling
      const label = header == null ? '(no header)' : (header.textContent || '').replace(/\s+/gu, ' ').trim()
      const pinSelector = pinnedLabels.map(value => `span[role="img"][aria-label="${value}"]`).join(', ')
      const pin = row.querySelector(pinSelector)
      const avatar = row.querySelector('[data-bot-avatar]')
      return {
        key: row.getAttribute('data-row-key'),
        groupLabel: label.slice(0, 80),
        ungrouped: ungroupedLabels.some(marker => label.includes(marker)),
        pinned: pin !== null,
        avatar: avatar === null ? null : avatar.getAttribute('data-bot-avatar'),
      }
    })
  }, { title, ungroupedLabels, pinnedLabels })
}

/**
 * Run one automation task now: automation panel → All tab → task row → actions menu → Run now.
 * @param page - ego page on a DSH carrier with the automation panel.
 * @param options - `{title, navLabels?, allTabLabels?, actionLabels?, runLabels?, rowTimeout?, attempts?, retryInterval?, settle?}`; title is the exact task title; the label lists are zh/en candidates; attempts bounds the Run-now retry loop that reopens the actions menu while the item is missing or disabled; settle is the post-click wait in milliseconds.
 * @returns `{title, runClicked: true}` after the Run-now click settled.
 * @throws when the nav row, task row, actions menu, or a clickable Run-now item never appears.
 */
export async function runScheduleNow(page, {
  title,
  navLabels = ['自动化任务', 'Automation tasks'],
  allTabLabels = ['全部', 'All'],
  actionLabels = ['自动化任务操作', 'Automation task actions'],
  runLabels = ['立即执行', 'Run now'],
  rowTimeout = 15000,
  attempts = 30,
  retryInterval = 3000,
  settle = 6000,
} = {}) {
  if (!title) throw new Error('flows: runScheduleNow requires title')
  const nav = await page.evaluate(labels => {
    const hit = [...document.querySelectorAll('button, a, [role="treeitem"], [role="button"]')]
      .find(el => labels.includes((el.getAttribute('aria-label') || el.textContent || '').trim()))
    if (hit === undefined) return { ok: false }
    hit.click()
    return { ok: true }
  }, navLabels)
  if (!nav.ok) throw new Error('flows: automation panel navigation row not found')
  await page.evaluate(labels => {
    const tab = [...document.querySelectorAll('button, [role="tab"]')].find(el => labels.includes((el.textContent || '').trim()))
    tab?.click()
  }, allTabLabels)
  await page.waitForTimeout(600)
  const row = await readScheduleRow(page, { title, timeout: rowTimeout })
  if (!row.present) throw new Error(`flows: ${title} task row not present in the task list`)
  await page.evaluate(({ title, listLabels }) => {
    for (const label of listLabels) {
      for (const list of document.querySelectorAll(`ul[aria-label="${label}"]`)) {
        const button = [...list.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === title)
        if (button !== undefined) { button.click(); return }
      }
    }
    throw new Error('flows: task row button vanished')
  }, { title, listLabels: SCHEDULE_LIST_LABELS })
  await page.waitForTimeout(800)
  const openMenu = async () => page.evaluate(labels => {
    const button = [...document.querySelectorAll('button[aria-label]')].find(b => labels.includes(b.getAttribute('aria-label')))
    if (button === undefined) return { ok: false }
    button.click()
    return { ok: true }
  }, actionLabels)
  const more = await openMenu()
  if (!more.ok) throw new Error('flows: task detail actions menu button not found')
  await page.waitForTimeout(500)
  let run = { ok: false }
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    run = await page.evaluate(labels => {
      const item = [...document.querySelectorAll('button, [role="menuitem"], [role="menuitembutton"]')]
        .find(el => labels.includes((el.textContent || '').trim()))
      if (item === undefined) return { ok: false, missing: true }
      if (item.disabled === true || item.getAttribute('aria-disabled') === 'true') return { ok: false, disabled: true }
      item.click()
      return { ok: true }
    }, runLabels)
    if (run.ok) break
    await page.waitForTimeout(retryInterval)
    if (run.missing) {
      await openMenu()
      await page.waitForTimeout(500)
    }
  }
  if (!run.ok) throw new Error(`flows: run-now menu item not clickable: ${JSON.stringify(run)}`)
  await page.waitForTimeout(settle)
  return { title, runClicked: true }
}

/**
 * Aggregate the skill center's icon rendering state without changing anything.
 * @param page - ego page on the skill center with `[data-skill-name]` rows loaded.
 * @returns `{total, artwork, brand, semantic, brandNames, sample}`: artwork rows render an img without a brand pin, brand rows an img with `data-skill-brand`, semantic rows a kind glyph; sample maps skill name to its classification (`no-icon` when the row has no icon element).
 */
export async function readSkillIconState(page) {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-skill-name]')]
    const out = { total: rows.length, artwork: 0, brand: 0, semantic: 0, brandNames: [], sample: {} }
    for (const row of rows) {
      const name = row.getAttribute('data-skill-name')
      const icon = row.querySelector('[data-skill-file-icon]')
      if (!icon) { out.sample[name] = 'no-icon'; continue }
      if (icon.querySelector('img')) {
        if (icon.hasAttribute('data-skill-brand')) {
          out.brand += 1
          out.brandNames.push(name + ':' + icon.getAttribute('data-skill-brand'))
          out.sample[name] = 'brand'
        } else {
          out.artwork += 1
          out.sample[name] = 'artwork'
        }
      } else {
        out.semantic += 1
        out.sample[name] = 'kind:' + icon.getAttribute('data-skill-file-icon')
      }
    }
    return out
  })
}

/**
 * Open the skill center and expand the bundled view-all section the icon acceptance walks read.
 * @param page - ego page on a DSH carrier.
 * @param options - `{timeout?, rounds?, viewAllSelector?}`; rounds bounds overlay acknowledgement after the rows load.
 * @returns `{clicked, ready, viewAll}`: the navSkills receipts plus the view-all click receipt.
 */
export async function openSkillsBundled(page, { timeout = 30000, rounds = 4, viewAllSelector = '[data-view-all="bundled"]' } = {}) {
  const nav = await navSkills(page, { timeout })
  await page.waitForSelector('[data-skill-name]', { timeout })
  await acknowledgeOverlays(page, { rounds })
  await page.waitForTimeout(800)
  const viewAll = await clickWithFallback(page, viewAllSelector, { timeout: 10000 })
  return { ...nav, viewAll }
}

/**
 * Switch the palette through the settings appearance row, the real user path: account menu →
 * Settings → General → theme label → Escape, then verify the modal closed.
 * @param page - ego page on a DSH carrier with the settings shell.
 * @param options - `{label, generalLabels?, timeout?, settle?}`; label is the exact theme row text (浅色/深色/Light/Dark); generalLabels land the General section when the modal reopens on its last-used section; settle is the post-click wait in milliseconds.
 * @returns `{label, closed: true}` after the modal closed.
 * @throws when the theme row is not clickable or the settings modal stays open.
 */
export async function setThemePreference(page, { label, generalLabels = ['通用设置', 'General'], timeout = 8000, settle = 900 } = {}) {
  if (!label) throw new Error('flows: setThemePreference requires label')
  await openMemorySettings(page)
  // The modal may reopen on the last-used section; land on General where the appearance row lives.
  await clickByText(page, generalLabels, { timeout })
  await page.waitForTimeout(600)
  await clickByText(page, [label], { timeout })
  await page.waitForTimeout(settle)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(700)
  const stillOpen = await page.evaluate(() => Boolean(document.querySelector('[data-shortcut-modal="settings"]')))
  if (stillOpen) throw new Error('flows: settings modal did not close after the theme switch')
  return { label, closed: true }
}
