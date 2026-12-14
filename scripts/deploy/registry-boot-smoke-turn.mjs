// Real-turn acceptance for the registry boot-smoke gate, run through the shared verify kit.
// The gate boots an isolated carrier from a registry install and hands this task its URL/token;
// the kit injects `globalThis.__VERIFY_KIT__` (test/flows/assert/shot). The task creates a session,
// asks the model to run one bash command, and proves the tool output reached the conversation —
// the end-to-end fact a boot-only check cannot see. The marker is parameterized so two gate runs
// never collide on a stale string.
const { test, flows } = globalThis.__VERIFY_KIT__
const FRAMES = process.env.DSH_EVIDENCE_DIR ?? '/root/.dsh/evidence/ci-gates-shiftleft/boot-smoke-turn'
const MARKER = process.env.DSH_BOOT_SMOKE_MARKER ?? 'hello-boot-smoke'

test('registry boot-smoke real turn: bash tool produces the marker', async ({ page, shot }) => {
  await flows.clearOverlays(page)
  await flows.waitAppReady(page, { timeout: 60000 })
  await shot.set({ dir: FRAMES, name: '00-ready', viewports: ['desktop'], fullPage: false })

  // A fresh standalone carrier asks for a workspace before the composer is reachable.
  const needWorkspace = await page.evaluate(() => /选择工作区|Select a workspace/u.test(document.body.innerText || ''))
  if (needWorkspace) {
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('button')]
        .find(x => /选择工作区|Select a workspace|选择一个工作区/u.test(x.textContent || ''))
      button?.click()
    })
    await page.waitForTimeout(1500)
    await page.evaluate(() => {
      const row = document.querySelector('[data-row-key^="workspace:"]')
      if (row) { row.click(); return }
      const input = document.querySelector('[role="dialog"] input, dialog input')
      if (input) {
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set
        setter.call(input, process.env.DSH_BOOT_SMOKE_WORKSPACE ?? '/root/projects')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
    })
    await page.waitForTimeout(800)
    await page.evaluate(() => {
      const ok = [...document.querySelectorAll('button')]
        .find(x => /^(确定|确认|打开|选择|Open|Confirm|OK|Select)$/u.test((x.textContent || '').trim()))
      ok?.click()
    })
    await page.waitForTimeout(1500)
    await flows.clearOverlays(page)
  }

  await page.evaluate(() => {
    const button = [...document.querySelectorAll('button[aria-label]')]
      .find(x => ['新建会话', 'New session'].includes(x.getAttribute('aria-label')))
    button?.click()
  })
  await page.waitForTimeout(1500)
  await flows.clearOverlays(page)

  let ready = false
  for (let i = 0; i < 25; i += 1) {
    ready = await page.evaluate(() => {
      const box = document.querySelector('[contenteditable="true"]')
      if (box) { box.focus(); return true }
      return false
    })
    if (ready) break
    await page.waitForTimeout(800)
  }
  if (!ready) throw new Error('composer contenteditable not found')
  await page.keyboard.insertText(`请用 bash 工具执行命令 echo ${MARKER}，然后把输出告诉我。只做这一件事。`)
  await page.waitForTimeout(500)

  let sent = false
  for (let i = 0; i < 10; i += 1) {
    sent = await page.evaluate(() => {
      const button = [...document.querySelectorAll('button[aria-label]')]
        .find(b => ['发送消息', 'Send message'].includes(b.getAttribute('aria-label')))
      if (button) { button.click(); return true }
      return false
    })
    if (sent) break
    await page.waitForTimeout(800)
  }
  if (!sent) {
    await page.evaluate(() => document.querySelector('[contenteditable="true"]')?.focus())
    await page.keyboard.press('Enter')
  }

  let ok = false
  for (let i = 0; i < 60; i += 1) {
    ok = await page.evaluate(marker => (document.body.innerText || '').includes(marker), MARKER)
    if (ok) break
    await page.waitForTimeout(1500)
  }
  await shot.set({ dir: FRAMES, name: '01-turn-result', viewports: ['desktop'], fullPage: false })
  if (!ok) {
    const tail = await page.evaluate(() => (document.body.innerText || '').slice(-500))
    throw new Error('real turn did not produce the marker ' + MARKER + ': ' + tail)
  }
  console.log('REAL-TURN-PASS: bash tool produced ' + MARKER)
})