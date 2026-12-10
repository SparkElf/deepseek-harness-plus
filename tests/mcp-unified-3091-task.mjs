// External Access panel acceptance: unified URLs, credential guide, client snippets,
// and one-time API key issuance through the real portal proxy. Kit globals only.
const { test } = globalThis.__VERIFY_KIT__

/** Click one settings nav row by its localized label inside the settings modal. */
async function openSection(page, labels) {
  const clicked = await page.evaluate((candidates) => {
    const modal = document.querySelector('[data-shortcut-modal="settings"]')
    if (!modal) return null
    const rows = [...modal.querySelectorAll('button, [role=tab], a')]
    const row = rows.find(node => candidates.some(label => (node.textContent || '').trim() === label))
    if (!row) return null
    row.click()
    return (row.textContent || '').trim()
  }, labels)
  if (clicked === null) throw new Error(`settings nav row [${labels.join('|')}] not found`)
  await page.waitForTimeout(900)
  return clicked
}

/** Set a React controlled input's value through the native setter and fire input. */
async function fillInput(page, ariaLabel, value) {
  const ok = await page.evaluate(({ ariaLabel, value }) => {
    const input = document.querySelector(`input[aria-label="${ariaLabel}"]`)
    if (!input) return false
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  }, { ariaLabel, value })
  if (!ok) throw new Error(`input [${ariaLabel}] not found`)
}

/** Click one button by its exact visible text. */
async function clickButton(page, text) {
  const ok = await page.evaluate((label) => {
    const button = [...document.querySelectorAll('button')].find(node => (node.textContent || '').trim() === label)
    if (!button) return false
    button.click()
    return true
  }, text)
  if (!ok) throw new Error(`button [${text}] not found`)
}

test('external access panel renders URLs, guide, snippets and issues a one-time key', async ({ page, flows, shot, assert }) => {
  await flows.openMemorySettings(page)
  await openSection(page, ['对外接入', 'External Access'])

  await assert.assertTextPresent(page, '统一 MCP URL')
  await assert.assertTextPresent(page, '/api/ai/knowledge-mcp')
  await assert.assertTextPresent(page, '/api/ai/data-query/mcp')
  await assert.assertTextPresent(page, '/api/ai/agent-tools-mcp')
  await assert.assertTextPresent(page, '选择凭据')
  await assert.assertTextPresent(page, 'MCP API Key')

  // The default snippet is the remote-server shape; switching to Claude Desktop
  // regenerates the mcp-remote bridge shape.
  const snippetBefore = await page.evaluate(() => document.querySelector('pre')?.textContent ?? '')
  if (!snippetBefore.includes('"mcpServers"') || !snippetBefore.includes('wanxiang-agent')) {
    throw new Error('default snippet missing mcpServers/wanxiang-agent')
  }
  await clickButton(page, 'Claude Desktop')
  await page.waitForTimeout(400)
  const snippetAfter = await page.evaluate(() => document.querySelector('pre')?.textContent ?? '')
  if (!snippetAfter.includes('mcp-remote') || !snippetAfter.includes('--header')) {
    throw new Error('Claude Desktop snippet missing mcp-remote bridge args')
  }
  await shot.set({ name: 'external-access-snippet-claude', viewports: ['desktop'] })

  // Issue a key through the portal proxy; the plaintext appears exactly once.
  await fillInput(page, 'key 名称，如 Claude Desktop', 'acceptance-3091')
  await clickButton(page, '签发 key')
  await page.waitForTimeout(1500)
  await assert.assertTextPresent(page, '新 key（仅展示一次）：')
  const issued = await page.evaluate(() => {
    const codes = [...document.querySelectorAll('code')].map(node => node.textContent || '')
    return codes.find(text => text.startsWith('wxmcp_') && text.length > 20) ?? null
  })
  if (issued === null) throw new Error('issued one-time key not displayed')
  await assert.assertTextPresent(page, 'acceptance-3091')
  await shot.set({ name: 'external-access-panel', viewports: ['desktop'] })
  await assert.assertNoRedBanner(page)
})