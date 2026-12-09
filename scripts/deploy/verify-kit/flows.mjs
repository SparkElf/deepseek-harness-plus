/** Shared acceptance flows: every repeated UI walk lives here once; carrier URLs and ports are always parameters. */
import { gotoStable, acknowledgeOverlays, clickByText, clickPanelRow, clickWithFallback, waitForText, pageText } from './ego-page.mjs'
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

/**
 * Open Settings and reach the Memory section.
 * @param page - ego page on a DSH carrier with the memory capability.
 * @param options - `{settingsLabels?, memoryLabels?, markers?, timeout?}`.
 * @returns `{clicked, ready}` evidence.
 */
export async function openMemorySettings(page, { settingsLabels = ['设置', 'Settings'], memoryLabels = ['记忆', 'Memory'], markers = ['记忆', 'Memory', '守护', 'guardian', '偏好', 'Preferences'], timeout = 30000 } = {}) {
  await clickByText(page, settingsLabels, { timeout: 10000 })
  await page.waitForTimeout(800)
  return navTo(page, memoryLabels, markers, timeout)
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
