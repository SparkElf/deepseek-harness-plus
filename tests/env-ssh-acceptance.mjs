/**
 * Environment-family default-mount acceptance over an isolated :3091 personal-edition target.
 *
 * Selects the harness workspace (the option stays hidden until the draft Session has a working
 * directory — the official "a failed read hides the option" behavior), walks the New Session
 * environment option (default local machine), selects the `verify-local` SSH Host through the
 * remote directory browser, and proves tool execution over the selected environment with one
 * bash call and one read call. The SSH target is the local sshd under the `verify-local` Host
 * alias (key auth, host key already in known_hosts, remote Node on PATH); ssh localhost shares
 * the filesystem, so the bash execution-path discriminator is SSH_CONNECTION, which only a
 * session reached through SSH carries. The last test records the right panel's local files and
 * terminal surfaces while the Session runs on the SSH host: official status quo, disclosed not
 * fixed.
 *
 * Boot, login, screenshots, and teardown belong to tests/env-ssh-acceptance-run.mjs and the
 * shared verify kit; this module only walks the page through the kit fixtures.
 */
const { test, page: helpers } = globalThis.__VERIFY_KIT__

/** SSH Host alias the local sshd is registered under in ~/.ssh/config. */
const HOST_ALIAS = 'verify-local'
/** Remote directory the selection adopts, distinct from the local workspace the right panel shows. */
const REMOTE_DIR = '/root'
/** Marker file the runner seeds before boot; the read call reports its content verbatim. */
const MARKER_PATH = '/tmp/dsh-env-verify-marker.txt'
const MARKER_TEXT = 'DSH-ENV-VERIFY-MARKER-7f3a9c'
/** Path-edit affordance of the directory browser, zh and en. */
const EDIT_PATH_LABELS = ['编辑路径', 'Edit path']
/** Directory browser confirm button, zh and en. */
const OPEN_LABELS = ['打开', 'Open']

/** The harness workspace directory, sibling of the isolated runtime home the target exports. */
function workspaceDir(target) {
  return String(target.home).replace(/\/runtime-home\/?$/u, '/workspace')
}

/**
 * Poll the visible page text until it contains the wanted substring. The semantic snapshot
 * names controls by their aria-label, so a chip's visible text is only reliable in innerText;
 * flex layouts break it across lines, so compare with whitespace collapsed.
 */
async function waitForVisibleText(page, want, timeout) {
  await page.waitForFunction(text => document.body.innerText.replace(/\s+/gu, ' ').includes(text), want, { timeout })
}

/** Type an absolute path into the directory browser's path editor and adopt it with Open. */
async function adoptDirectory(page, path) {
  const editClicked = await page.evaluate(labels => {
    const btn = [...document.querySelectorAll('button')].find(b => labels.includes(b.getAttribute('aria-label') || ''))
    if (btn) { btn.click(); return true }
    return false
  }, EDIT_PATH_LABELS)
  if (!editClicked) throw new Error('env-acceptance: directory browser path editor not found')
  const inputSelector = EDIT_PATH_LABELS.map(label => `input[aria-label="${label}"]`).join(', ')
  await page.waitForSelector(inputSelector, { timeout: 10000 })
  await page.evaluate(({ selector, value }) => {
    const input = document.querySelector(selector)
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, { selector: inputSelector, value: path })
  await page.keyboard.press('Enter')
  // Open disables while the listing is in flight; a click on a disabled button commits nothing.
  await page.waitForFunction(labels => {
    const btn = [...document.querySelectorAll('[role=dialog] button')].find(b => labels.includes((b.textContent || '').trim()))
    return btn !== undefined && !btn.disabled
  }, OPEN_LABELS, { timeout: 30000 })
  await helpers.clickByText(page, OPEN_LABELS)
}

test('new session lists the environment option and selects the SSH host', async ({ page, target, shot, assert }) => {
  // The option hides until the draft Session has a working directory: select the harness workspace first.
  await helpers.clickByText(page, ['选择工作区', 'Select workspace'])
  await page.waitForSelector('[role="dialog"] [role="listitem"]', { timeout: 30000 })
  await adoptDirectory(page, workspaceDir(target))
  await page.waitForSelector('[data-environment] button', { timeout: 30000 })
  await assert.assertSelectorUnique(page, '[data-environment] button')
  const chip = await page.evaluate(() => document.querySelector('[data-environment] button').textContent || '')
  if (!chip.includes('本机') && !chip.includes('Local')) throw new Error(`env-acceptance: default chip is not the local machine: ${chip}`)
  await shot.set({ name: '01-new-session-environment-option', viewports: ['desktop'] })

  await helpers.clickWithFallback(page, '[data-environment] button')
  await waitForVisibleText(page, HOST_ALIAS, 15000)
  await shot.set({ name: '02-environment-menu-hosts', viewports: ['desktop'] })
  await helpers.clickWithFallback(page, `text=${HOST_ALIAS}`)

  // The dialog's first listing is the first remote call: it bootstraps the SSH daemon.
  await page.waitForSelector('[role="dialog"]', { timeout: 30000 })
  await assert.assertListLoaded(page, '[role="dialog"] [role="listitem"]', 1, { timeout: 90000 })
  await shot.set({ name: '03-directory-browser-remote-listing', viewports: ['desktop'] })
  await adoptDirectory(page, REMOTE_DIR)

  try {
    await waitForVisibleText(page, `${HOST_ALIAS} · ${REMOTE_DIR}`, 30000)
  } catch (error) {
    const state = await page.evaluate(() => ({
      chip: document.querySelector('[data-environment] button')?.textContent || null,
      refusal: document.querySelector('[data-environment] [role=status]')?.textContent || null,
      dialog: [...document.querySelectorAll('[role=dialog]')].map(d => (d.textContent || '').replace(/\s+/g, ' ').slice(0, 200)),
    }))
    await shot.set({ name: 'debug-selection-failed', viewports: ['desktop'] })
    throw new Error(`${String(error).slice(0, 200)} | state: ${JSON.stringify(state)}`)
  }
  await assert.assertNoRedBanner(page)
  await shot.set({ name: '04-environment-ssh-selected', viewports: ['desktop'] })
}, { timeout: 240000 })

test('bash runs over the selected SSH environment', async ({ page, shot }) => {
  const prompt = `请只调用一次 bash 工具执行这条命令：echo "SSH_CONNECTION=$SSH_CONNECTION"; hostname`
    + '\n然后把命令输出原样贴出来，不要执行任何其他命令。'
  await page.click('[role="textbox"]')
  await page.keyboard.insertText(prompt)
  await page.keyboard.press('Enter')
  // SSH_CONNECTION is set only for a session reached through SSH; a local bash leaves it empty.
  await waitForVisibleText(page, 'SSH_CONNECTION=127.0.0.1', 240000)
  await shot.set({ name: '05-remote-bash-ssh-connection', viewports: ['desktop'] })
}, { timeout: 300000 })

test('read runs over the selected SSH environment', async ({ page, shot }) => {
  const prompt = `请用 read 工具读取文件 ${MARKER_PATH}，把文件内容原样贴出来，不要做任何其他事。`
  await page.click('[role="textbox"]')
  await page.keyboard.insertText(prompt)
  await page.keyboard.press('Enter')
  await waitForVisibleText(page, MARKER_TEXT, 240000)
  await shot.set({ name: '06-remote-read-marker', viewports: ['desktop'] })
}, { timeout: 300000 })

test('right panel files and terminal stay local (official status quo, disclosed not fixed)', async ({ page, shot, assert }) => {
  // Observational: record what the right panel shows while the Session runs on the SSH host.
  // The files tree and terminal are local-workspace surfaces in this release; making them follow
  // the Session environment is separate work. This test records, it does not assert a fix.
  const tabTexts = await page.evaluate(() => [...document.querySelectorAll('[data-dockkit-tab]')].map(t => (t.textContent || '').trim()))
  console.log(`[disclosure] right tabs before expand: ${JSON.stringify(tabTexts)}`)
  if (tabTexts.length === 0) {
    await page.evaluate(() => (document.querySelector('[data-sidebar-right-expand]') ?? document.querySelector('[data-sidebar-right-toggle]'))?.click())
    await page.waitForTimeout(2500)
  }
  const clickTab = label => page.evaluate(want => {
    const tab = [...document.querySelectorAll('[data-dockkit-tab]')].find(t => (t.textContent || '').includes(want))
    if (tab) { tab.click(); return (tab.textContent || '').trim() }
    return null
  }, label)
  // With no tab open the right panel shows its start guide: the tool cards open the tabs.
  const clickGuideCard = label => page.evaluate(want => {
    const card = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === want)
    if (card) { card.click(); return (card.textContent || '').trim() }
    return null
  }, label)
  const filesTab = await clickTab('文件') ?? await clickGuideCard('文件') ?? await clickTab('Files')
  await page.waitForTimeout(3000)
  console.log(`[disclosure] files tab: ${String(filesTab)}`)
  const filesText = await helpers.pageText(page)
  console.log(`[disclosure] files panel shows local-only.txt: ${String(filesText.includes('local-only'))}`)
  console.log(`[disclosure] files panel text head: ${filesText.slice(0, 400).replaceAll('\n', ' | ')}`)
  await shot.set({ name: '07-right-panel-files-local', viewports: ['desktop'] })
  const terminalTab = await clickTab('终端') ?? await clickGuideCard('新建终端') ?? await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes('新建终端'))
    if (btn) { btn.click(); return (btn.textContent || '').trim() }
    return null
  })
  await page.waitForTimeout(3000)
  console.log(`[disclosure] terminal tab: ${String(terminalTab)}`)
  await shot.set({ name: '08-right-panel-terminal-local', viewports: ['desktop'] })
  await assert.assertNoRedBanner(page)
}, { timeout: 120000 })
