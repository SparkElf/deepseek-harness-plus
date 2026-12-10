// Session export-mode picker acceptance on the isolated :3091 carrier (web profile).
// Kit globals come from the generated run-ego entry; helpers are the kit's own.
// The UI drives the real picker: default full, cancel exports nothing, brief/full
// confirmations download real ZIPs captured through ego's native download event.
import { acknowledgeOverlays, cleanupBackdrop } from '../scripts/deploy/verify-kit/ego-page.mjs'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
const { test } = globalThis.__VERIFY_KIT__

const NEW_SESSION = ['新建会话', 'New session']
const SEND = ['发送消息', 'Send message']
const STOP = ['停止生成', 'Stop generating']
const MORE_ACTIONS = ['更多操作', 'More actions']
const DOWNLOAD_ROW = ['下载会话日志', 'Download session log']
const PICKER_TITLES = ['导出会话日志', 'Export session log']
const SUCCESS_TITLES = ['会话导出已开始下载', 'Session download started']
const CONFIRM = ['确认导出', 'Confirm export']
const CANCEL = ['取消', 'Cancel']
const CLOSE = ['关闭', 'Close']

async function bodyHead(page, n = 400) {
  return page.evaluate(limit => (document.body.innerText || '').replace(/\s+/gu, ' ').slice(0, limit), n)
}

async function clearOverlays(page) {
  await acknowledgeOverlays(page, { rounds: 2 })
  await cleanupBackdrop(page)
}

async function waitForAppReady(page) {
  for (let i = 0; i < 90; i++) {
    const state = await page.evaluate(labels => {
      const text = document.body.innerText || ''
      return {
        newSession: [...document.querySelectorAll('button[aria-label]')].some(b => labels.includes(b.getAttribute('aria-label'))),
        workspace: text.includes('export-picker-acceptance'),
      }
    }, NEW_SESSION)
    if (state.newSession && state.workspace) return
    await page.waitForTimeout(1000)
  }
  throw new Error(`app did not become ready; body head: ${await bodyHead(page)}`)
}

async function clickByAria(page, candidates) {
  const hit = await page.evaluate(labels => {
    const btn = [...document.querySelectorAll('button[aria-label]')].find(b => labels.includes(b.getAttribute('aria-label')))
    if (!btn) return false
    btn.click()
    return true
  }, candidates)
  if (!hit) throw new Error(`no button with aria-label among [${candidates.join('|')}]; body head: ${await bodyHead(page)}`)
}

async function newSession(page) {
  await clearOverlays(page)
  await clickByAria(page, NEW_SESSION)
  // The main view may land on the workspace picker instead of the composer;
  // activate the seeded workspace and retry until the composer textbox exists.
  for (let i = 0; i < 25; i++) {
    const composer = await page.evaluate(() => Boolean(document.querySelector('[role="textbox"][contenteditable="true"]')))
    if (composer) return
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('button, [role="button"], li, a, div')]
        .find(el => (el.textContent || '').trim() === 'export-picker-acceptance')
      row?.click()
    })
    await page.waitForTimeout(800)
    await clickByAria(page, NEW_SESSION).catch(() => {})
    await page.waitForTimeout(800)
  }
  throw new Error(`composer never appeared; body head: ${await bodyHead(page)}`)
}

/** Focus the composer and insert text through the editor's input path. */
async function compose(page, text) {
  const focused = await page.evaluate(() => {
    const seat = document.querySelector('[data-composer-seat]')
    const box = seat?.querySelector('[role="textbox"][contenteditable="true"]') ?? document.querySelector('[role="textbox"][contenteditable="true"]')
    if (!box) return false
    box.focus()
    return true
  })
  if (!focused) throw new Error(`composer textbox not found; body head: ${await bodyHead(page)}`)
  await page.cdp('Input.insertText', { text })
  await page.waitForTimeout(300)
}

/** Wait for the running indicator to appear then disappear; returns the transcript text. */
async function waitTurn(page, timeoutMs = 180000) {
  const start = Date.now()
  let sawRunning = false
  let idlePolls = 0
  let lastLength = -1
  const initialLength = await page.evaluate(() => (document.body.innerText || '').length)
  while (Date.now() - start < timeoutMs) {
    const state = await page.evaluate(labels => {
      const buttons = [...document.querySelectorAll('button[aria-label]')]
      return {
        running: buttons.some(b => labels.stop.includes(b.getAttribute('aria-label'))),
        sending: buttons.some(b => labels.sending.includes(b.getAttribute('aria-label'))),
        length: (document.body.innerText || '').length,
      }
    }, { stop: STOP, sending: ['正在发送消息', 'Sending message'] })
    if (state.running || state.sending) {
      sawRunning = true
      idlePolls = 0
    } else if (sawRunning) {
      idlePolls += 1
      if (idlePolls >= 2) {
        await page.waitForTimeout(1500)
        return page.evaluate(() => document.body.innerText || '')
      }
    } else {
      const grew = state.length > initialLength
      idlePolls = grew && state.length === lastLength ? idlePolls + 1 : 0
      lastLength = state.length
      if (idlePolls >= 6 && Date.now() - start > 20000) {
        await page.waitForTimeout(1000)
        return page.evaluate(() => document.body.innerText || '')
      }
    }
    await page.waitForTimeout(1000)
  }
  throw new Error(`turn did not settle within ${timeoutMs}ms; body head: ${await bodyHead(page)}`)
}

/** One short real turn creates the session the picker exports. */
async function createSessionWithTurn(page) {
  await newSession(page)
  await compose(page, '请只回复一句话：会话导出验收。不要调用任何工具。')
  await clickByAria(page, SEND)
  const text = await waitTurn(page)
  if (/MISSING_CREDENTIAL|本轮运行失败|处理失败/.test(text)) {
    throw new Error(`turn failed (credential/runtime); head: ${text.replace(/\s+/gu, ' ').slice(0, 500)}`)
  }
  await waitForHeader(page)
}

/** Poll until the conversation header more-actions trigger exists (the session view has loaded). */
async function waitForHeader(page, timeoutMs = 30000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const present = await page.evaluate(labels => {
      const header = document.querySelector('[data-conversation-header-corner]')?.parentElement
      return Boolean(header?.querySelector('button[data-context-menu-trigger]'))
        || [...document.querySelectorAll('button[data-context-menu-trigger]')].some(b => labels.includes(b.getAttribute('aria-label')))
    }, MORE_ACTIONS)
    if (present) return
    await page.waitForTimeout(500)
  }
  throw new Error(`conversation header never appeared; body head: ${await bodyHead(page)}`)
}

/** Open the Session Header more-actions menu and click the download row. */
async function openPicker(page) {
  await waitForHeader(page)
  const opened = await page.evaluate(labels => {
    // Scope to the conversation header so a same-labelled row menu never wins.
    const header = document.querySelector('[data-conversation-header-corner]')?.parentElement
    const trigger = header?.querySelector('button[data-context-menu-trigger]')
      ?? [...document.querySelectorAll('button[data-context-menu-trigger]')]
        .find(b => labels.includes(b.getAttribute('aria-label')))
    if (!trigger) return false
    trigger.click()
    return true
  }, MORE_ACTIONS)
  if (!opened) throw new Error(`no sessionHeader more-actions trigger; body head: ${await bodyHead(page)}`)
  let clicked = false
  for (let i = 0; i < 30; i++) {
    clicked = await page.evaluate(labels => {
      const row = [...document.querySelectorAll('button[role="menuitem"]')]
        .find(b => labels.some(label => (b.textContent || '').includes(label)))
      if (!row) return false
      row.click()
      return true
    }, DOWNLOAD_ROW)
    if (clicked) break
    await page.waitForTimeout(300)
  }
  if (!clicked) throw new Error(`download menu row never appeared; body head: ${await bodyHead(page)}`)
  await waitForDialog(page, PICKER_TITLES)
}

/** Wait for a dialog whose aria-label is one of the candidates; return its snapshot. */
async function waitForDialog(page, titles, timeoutMs = 15000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const state = await page.evaluate(labels => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')]
        .find(d => labels.includes(d.getAttribute('aria-label')))
      if (!dialog) return null
      const radios = [...dialog.querySelectorAll('input[type="radio"]')].map(r => ({ value: r.value, checked: r.checked }))
      return { title: dialog.getAttribute('aria-label'), text: dialog.textContent || '', radios }
    }, titles)
    if (state !== null) return state
    await page.waitForTimeout(300)
  }
  throw new Error(`dialog [${titles.join('|')}] did not appear; body head: ${await bodyHead(page)}`)
}

async function dialogGone(page, titles) {
  for (let i = 0; i < 20; i++) {
    const present = await page.evaluate(labels =>
      [...document.querySelectorAll('[role="dialog"]')].some(d => labels.includes(d.getAttribute('aria-label'))), titles)
    if (!present) return
    await page.waitForTimeout(250)
  }
  throw new Error(`dialog [${titles.join('|')}] still present`)
}

async function clickDialogButton(page, titles, labels) {
  const hit = await page.evaluate(({ titles: dialogTitles, labels: buttonLabels }) => {
    const dialog = [...document.querySelectorAll('[role="dialog"]')]
      .find(d => dialogTitles.includes(d.getAttribute('aria-label')))
    if (!dialog) return false
    const button = [...dialog.querySelectorAll('button')]
      .find(b => buttonLabels.some(label => (b.textContent || '').trim() === label))
    if (!button) return false
    button.click()
    return true
  }, { titles, labels })
  if (!hit) throw new Error(`no dialog button [${labels.join('|')}] in [${titles.join('|')}]`)
}

async function selectRadio(page, value) {
  const hit = await page.evaluate(({ titles, value: radioValue }) => {
    const dialog = [...document.querySelectorAll('[role="dialog"]')]
      .find(d => titles.includes(d.getAttribute('aria-label')))
    const radio = dialog?.querySelector(`input[type="radio"][value="${radioValue}"]`)
    if (!radio) return false
    radio.click()
    return true
  }, { titles: PICKER_TITLES, value })
  if (!hit) throw new Error(`radio ${value} not found in picker`)
}

/** Confirm the open picker and save the browser download into the Windows-local run dir. */
async function confirmAndCapture(page, runDir, name) {
  const downloadPromise = page.waitForEvent('download', { timeout: 30000 })
  await clickDialogButton(page, PICKER_TITLES, CONFIRM)
  const download = await downloadPromise
  const target = join(runDir, name)
  await download.saveAs(target)
  console.log(JSON.stringify({ saved: name, suggestedFilename: download.suggestedFilename(), url: download.url() }))
  return download.suggestedFilename()
}

test('picker defaults to full and cancel exports nothing', async ({ page, shot, target }) => {
  await page.cdp('Network.setCacheDisabled', { cacheDisabled: true })
  await waitForAppReady(page)
  await createSessionWithTurn(page)
  await openPicker(page)
  const picker = await waitForDialog(page, PICKER_TITLES)
  if (picker.radios.length !== 2) throw new Error(`expected two radios, got ${JSON.stringify(picker.radios)}`)
  if (picker.radios[0].value !== 'full' || picker.radios[0].checked !== true) {
    throw new Error(`full must be the default selection: ${JSON.stringify(picker.radios)}`)
  }
  if (picker.radios[1].value !== 'brief' || picker.radios[1].checked !== false) {
    throw new Error(`brief must start unselected: ${JSON.stringify(picker.radios)}`)
  }
  await shot.set({ name: 'export-picker-01-default-full' })
  // A download started by cancel would resolve this wait; only its timeout proves none happened.
  const noDownload = page.waitForEvent('download', { timeout: 4000 }).then(() => 'downloaded', () => 'none')
  await clickDialogButton(page, PICKER_TITLES, CANCEL)
  await dialogGone(page, PICKER_TITLES)
  if (await noDownload !== 'none') throw new Error('cancel exported a ZIP')
  const after = await page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')].map(d => d.getAttribute('aria-label')))
  if (after.length !== 0) throw new Error(`cancel left dialogs open: ${JSON.stringify(after)}`)
  if (existsSync(join(dirname(target.shotDir), 'brief.zip')) || existsSync(join(dirname(target.shotDir), 'full.zip'))) {
    throw new Error('cancel left a captured archive')
  }
})

test('brief selection confirms and downloads the marked archive', async ({ page, shot, target }) => {
  await openPicker(page)
  await selectRadio(page, 'brief')
  const picker = await waitForDialog(page, PICKER_TITLES)
  if (picker.radios[1].checked !== true) throw new Error(`brief radio not checked: ${JSON.stringify(picker.radios)}`)
  const match = /Session[：:]\s*([A-Za-z0-9_-]+)/u.exec(picker.text)
  if (match === null) throw new Error(`picker does not identify the Session: ${picker.text.slice(0, 200)}`)
  console.log(JSON.stringify({ sessionId: match[1] }))
  await shot.set({ name: 'export-picker-02-brief-selected' })
  const filename = await confirmAndCapture(page, dirname(target.shotDir), 'brief.zip')
  if (!filename.endsWith('.zip')) throw new Error(`unexpected download filename ${filename}`)
  await waitForDialog(page, SUCCESS_TITLES)
  await shot.set({ name: 'export-picker-03-brief-download-started' })
  await clickDialogButton(page, SUCCESS_TITLES, CLOSE)
  await dialogGone(page, SUCCESS_TITLES)
})

test('full picker stays the default and cancel exports nothing', async ({ page, shot, target }) => {
  await openPicker(page)
  const picker = await waitForDialog(page, PICKER_TITLES)
  if (picker.radios[0].checked !== true) throw new Error(`full must stay the default: ${JSON.stringify(picker.radios)}`)
  await shot.set({ name: 'export-picker-04-full-default' })
  // Only one browser download per run: a second automatic download raises a
  // browser-owned multi-download permission prompt that ego hands to the user.
  // The full export's bytes are verified host-side from the same session log.
  const noDownload = page.waitForEvent('download', { timeout: 4000 }).then(() => 'downloaded', () => 'none')
  await clickDialogButton(page, PICKER_TITLES, CANCEL)
  await dialogGone(page, PICKER_TITLES)
  if (await noDownload !== 'none') throw new Error('full cancel exported a ZIP')
})
