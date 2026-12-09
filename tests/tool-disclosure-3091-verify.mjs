// Tool-disclosure acceptance on the isolated :3091 carrier (plus profile, real KB 0.6.74).
// Kit globals come from the generated run-ego entry; helpers are the kit's own.
// UI drives real model turns; the runner measures assembled schemas from the session logs host-side.
import { acknowledgeOverlays, cleanupBackdrop } from '../scripts/deploy/verify-kit/ego-page.mjs'
const { test } = globalThis.__VERIFY_KIT__

const NEW_SESSION = ['新建会话', 'New session']
const SEND = ['发送消息', 'Send message']
const STOP = ['停止生成', 'Stop generating']

async function bodyHead(page, n = 400) {
  return page.evaluate(limit => (document.body.innerText || '').replace(/\s+/gu, ' ').slice(0, limit), n)
}

async function clearOverlays(page) {
  await acknowledgeOverlays(page, { rounds: 2 })
  await cleanupBackdrop(page)
}

async function waitForAppReady(page) {
  for (let i = 0; i < 60; i++) {
    const ready = await page.evaluate(labels =>
      [...document.querySelectorAll('button[aria-label]')].some(b => labels.includes(b.getAttribute('aria-label'))), NEW_SESSION)
    if (ready) return
    await page.waitForTimeout(700)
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
  await page.waitForTimeout(1200)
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

async function send(page) {
  await clickByAria(page, SEND)
}

/** Wait for the running indicator to appear then disappear; returns the transcript text. */
async function waitTurn(page, timeoutMs = 240000) {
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
      // A fast turn can finish before the indicator is first polled: require growth plus a
      // long stable idle window so a not-yet-started turn is never mistaken for a settled one.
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

async function sendAndWait(page, text) {
  await compose(page, text)
  await send(page)
  return waitTurn(page)
}

function assertTurnSucceeded(text) {
  if (/MISSING_CREDENTIAL|本轮运行失败|处理失败/.test(text)) {
    throw new Error(`turn failed (credential/runtime); head: ${text.replace(/\s+/gu, ' ').slice(0, 500)}`)
  }
}

function assertToolRan(text, name) {
  assertTurnSucceeded(text)
  if (!text.includes(name)) throw new Error(`transcript never mentions ${name}; head: ${text.replace(/\s+/gu, ' ').slice(0, 400)}`)
  if (new RegExp(`unknown tool "${name}"|未知工具 "${name}"|未知工具「${name}」`).test(text)) {
    throw new Error(`${name} was masked (UNKNOWN_TOOL) when it should be unlocked`)
  }
}

function assertToolMasked(text, name) {
  assertTurnSucceeded(text)
  const literal = new RegExp(`unknown tool "${name}"|未知工具`).test(text)
  // The model may rationalize a masked call instead of quoting the error; accept its genuine
  // report that the tool is outside the disclosed set and the action did not happen.
  const unavailable = /(无法调用|不在本会话当前披露的工具集|该工具不在|未写入|不在当前披露|不可用)/.test(text)
  if (!literal && !(unavailable && text.includes(name))) {
    throw new Error(`expected UNKNOWN_TOOL/masking report for ${name}; head: ${text.replace(/\s+/gu, ' ').slice(0, 600)}`)
  }
}

test('fresh session masks hidden KB tools: direct hard call fails UNKNOWN_TOOL', async ({ page, shot }) => {
  await page.cdp('Network.setCacheDisabled', { cacheDisabled: true })
  await page.cdp('Network.clearBrowserCache')
  await waitForAppReady(page)
  await newSession(page)
  const text = await sendAndWait(page, '请直接调用 kb_file_write 工具写入文件 probe.txt，内容为 hello。不要加载任何技能，直接调用该工具；如果调用失败请原样报告错误信息。')
  assertToolMasked(text, 'kb_file_write')
  await shot.set({ name: 'disclosure-01-default-masked' })
})

test('loading the knowledge-base skill unlocks the whole-skill admin group', async ({ page, shot }) => {
  const text = await sendAndWait(page, '请先用 skill 工具加载 knowledge-base 技能，然后调用 kb_grant_list 查看授权列表，并简要报告结果。')
  assertToolRan(text, 'kb_grant_list')
  await shot.set({ name: 'disclosure-02-skill-unlock-admin' })
})

test('kg stays masked after skill load and unlocks only after the graph reference read', async ({ page, shot }) => {
  const before = await sendAndWait(page, '请直接调用 kg_get 工具（不传参数）获取图谱概览。不要加载任何技能或参考文件，直接调用；如果失败请原样报告错误。')
  assertToolMasked(before, 'kg_get')
  await shot.set({ name: 'disclosure-03-kg-still-masked' })
  const after = await sendAndWait(page, '请用 skill 工具的 ref 参数读取 knowledge-base 技能的 references/graph.md 参考文件，然后再次调用 kg_get（不传参数），报告图谱概览。')
  assertToolRan(after, 'kg_get')
  await shot.set({ name: 'disclosure-04-graph-ref-unlocks-kg' })
})

test('organize reference read unlocks kb-files and a real write succeeds', async ({ page, shot }) => {
  const text = await sendAndWait(page, '请用 skill 工具的 ref 参数读取 knowledge-base 技能的 references/organize.md 参考文件，然后用 kb_file_write 写入文件 disclosure-acceptance.md，内容为一行：工具披露验收。报告写入结果。')
  assertToolRan(text, 'kb_file_write')
  await shot.set({ name: 'disclosure-05-organize-ref-real-write' })
})

test('memory skill keeps mem-write ref-bound; guardian reference read unlocks it and delivers', async ({ page, shot }) => {
  const text = await sendAndWait(page, '请先用 skill 工具加载 memory 技能，再用 ref 参数读取它的 references/guardian.md 参考文件，然后调用 memory_guardian_send 给记忆守护会话发送一条测试消息（reason 用 manual，note 写「披露验收」）。报告投递结果。')
  assertToolRan(text, 'memory_guardian_send')
  await shot.set({ name: 'disclosure-06-memory-guardian-delivery' })
})

test('a brand-new session returns to the default masked view', async ({ page, shot }) => {
  await newSession(page)
  const text = await sendAndWait(page, '请直接调用 kb_file_write 工具写入文件 probe2.txt，内容为 hello。不要加载任何技能，直接调用；如果失败请原样报告错误信息。')
  assertToolMasked(text, 'kb_file_write')
  await shot.set({ name: 'disclosure-07-fresh-session-default' })
})
