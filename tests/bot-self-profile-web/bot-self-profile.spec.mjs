/**
 * Super-assistant self-profile system acceptance over the real Plus Web UI on
 * an isolated dev instance of the deployed release with the repo-built bot lib:
 * the detail card's edit/save/persistence chain, then the session tool
 * read/write chain and the profile's injection into a new session's real reply.
 * Every business step and assertion goes through the page; production 3080 is
 * never touched.
 */
import { expect, test as base } from 'playwright/test'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { assertDiagnostics, watchDiagnostics } from '../plus-web/diagnostics.mjs'

const test = base.extend({
  sharedContext: [async ({ browser }, use) => {
    const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1680, height: 1000 } })
    await use(context)
    await context.close()
  }, { scope: 'worker' }],
  page: async ({ sharedContext }, use) => {
    const page = await sharedContext.newPage()
    await use(page)
    await page.close()
  },
})

const stateRoot = process.env.DSH_BOT_SELF_PROFILE_STATE_ROOT ?? resolve(import.meta.dirname, '../../.cache/bot-self-profile-web')
const workspaceDir = resolve(stateRoot, 'workspace')
const shotsDir = resolve(stateRoot, 'shots')
mkdirSync(shotsDir, { recursive: true })

/** One evidence screenshot; human proof, never an assertion. */
async function shot(page, name) {
  await page.screenshot({ path: resolve(shotsDir, `${name}.png`), fullPage: false })
}

async function enterApp(page) {
  const launchURL = process.env.DSH_BOT_SELF_PROFILE_LAUNCH_URL
  if (launchURL === undefined) throw new Error('self-profile launch URL was not prepared by global setup')
  await page.goto(launchURL)
  await page.locator('[class*="frame"]').waitFor({ timeout: 60_000 })
  const welcome = page.getByRole('dialog', { name: '内测声明' })
  const welcomeVisible = await welcome.waitFor({ timeout: 5_000 }).then(() => true, (error) => {
    if (error?.name !== 'TimeoutError') throw error
    return false
  })
  if (welcomeVisible) {
    await welcome.getByRole('button', { name: '继续', exact: true }).click()
    await welcome.waitFor({ state: 'hidden', timeout: 15_000 })
  }
}

async function connectWorkspace(page) {
  const trigger = page.getByRole('textbox', { name: '选择工作区' })
  if (await trigger.isVisible()) {
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: '选择工作区目录' })
    await dialog.getByRole('button', { name: '编辑路径' }).click()
    const path = dialog.getByRole('textbox', { name: '编辑路径' })
    await path.fill(workspaceDir)
    await path.press('Enter')
    await dialog.getByRole('button', { name: '打开', exact: true }).click()
  }
  await page.locator('[data-composer-input][contenteditable="true"]').waitFor({ timeout: 60_000 })
}

async function openAgents(page) {
  await page.getByRole('button', { name: '智能体', exact: true }).first().click()
  const back = page.getByRole('button', { name: '返回', exact: true })
  const heading = page.getByRole('heading', { name: '智能体', exact: true })
  await expect(back.or(heading)).toBeVisible()
  if (await back.isVisible().catch(() => false)) await back.click()
  await expect(heading).toBeVisible()
}

async function openSuperDetail(page) {
  await page.getByRole('button', { name: /超级助手/ }).first().click()
  await expect(page.locator('[data-bot-detail]')).toBeVisible()
}

const detail = page => page.locator('[data-bot-detail]')
const profileCard = page => detail(page).locator('[data-self-profile]')

/** Save the detail form and wait for the host update to commit. */
async function saveDetail(page) {
  const committed = page.waitForResponse(response =>
    response.url().includes('/bot-agent/api/update') && response.status() === 200)
  await detail(page).getByRole('button', { name: '保存', exact: true }).click()
  await committed
}

/** Set the profile fields through the card's edit toggle and save. */
async function editProfile(page, fields) {
  await detail(page).getByRole('button', { name: '编辑', exact: true }).click()
  const firstLabel = Object.keys(fields)[0]
  // A wrapping label's raw text absorbs the textarea's current value, so the
  // fields are located by their accessible name, the same spelling the detail
  // form's other fields use.
  await expect(detail(page).getByRole('textbox', { name: firstLabel, exact: true })).toBeVisible()
  for (const [label, value] of Object.entries(fields)) {
    await detail(page).getByRole('textbox', { name: label, exact: true }).fill(value)
  }
  await detail(page).getByRole('button', { name: '完成', exact: true }).click()
  await saveDetail(page)
}

async function startBotSession(page) {
  await detail(page).getByRole('button', { name: '新建会话', exact: true }).click()
  await page.locator('[data-composer-input][contenteditable="true"]').waitFor({ timeout: 60_000 })
}

async function sendPrompt(page, prompt) {
  const composer = page.locator('[data-composer-input][contenteditable="true"]')
  await composer.fill(prompt)
  await page.getByRole('button', { name: /发送消息|Send message/ }).click()
  await expect(page.getByText(prompt, { exact: true }).first()).toBeVisible({ timeout: 30_000 })
}

async function waitTurnEnd(page) {
  const send = page.getByRole('button', { name: /发送消息|Send message/ })
  const stop = page.getByRole('button', { name: /停止生成|Stop generating/ })
  await expect(stop.or(send)).toBeVisible({ timeout: 30_000 })
  await expect(send).toBeVisible({ timeout: 8 * 60_000 })
}

test.beforeEach(async ({ page }) => {
  watchDiagnostics(page)
})

test.afterEach(async ({ page }, testInfo) => {
  await assertDiagnostics(page, testInfo)
})

test('the self-profile card edits, saves, and survives reload', async ({ page }) => {
  await enterApp(page)
  await openAgents(page)
  await openSuperDetail(page)
  await expect(profileCard(page)).toBeVisible()
  await shot(page, '01-profile-card-initial')

  await editProfile(page, { 称呼: '画像验收员', 详略: '结论先行，默认三句以内' })
  await expect(profileCard(page)).toContainText('画像验收员')
  await expect(profileCard(page)).toContainText('结论先行，默认三句以内')
  await shot(page, '02-profile-card-edited')

  await page.reload()
  await page.locator('[class*="frame"]').waitFor({ timeout: 60_000 })
  await openAgents(page)
  await openSuperDetail(page)
  await expect(profileCard(page)).toContainText('画像验收员')
  await expect(profileCard(page)).toContainText('结论先行，默认三句以内')
  await shot(page, '03-profile-card-after-reload')

  // Leave the built-in clean for the next case.
  await editProfile(page, { 称呼: '', 详略: '' })
  await expect(profileCard(page)).toContainText('画像为空')
})

test('a super-assistant session reads/writes the profile and a new session replies with it', async ({ page }) => {
  await enterApp(page)
  await connectWorkspace(page)
  await openAgents(page)
  await openSuperDetail(page)
  await startBotSession(page)

  // Write through the model-facing tool: structured fields plus a reason.
  await sendPrompt(page, '请立即调用 bot_self_profile_update 工具，address 参数填「老李」，verbosity 参数填「一句话结论」，reason 参数填「用户要求称呼老李并一句话回复」，不要询问我，完成后回复「已更新」。')
  await expect(page.locator('[data-tool="bot_self_profile_update"]').first()).toBeVisible({ timeout: 4 * 60_000 })
  await waitTurnEnd(page)
  await expect(page.getByText('已更新').first()).toBeVisible({ timeout: 30_000 })
  await shot(page, '04-session-profile-update')

  // Read back through the sibling tool in the same session.
  await sendPrompt(page, '请立即调用 bot_self_profile_get 工具，不要询问我，然后只报告返回的 selfProfile 中 address 字段的值。')
  await expect(page.locator('[data-tool="bot_self_profile_get"]').first()).toBeVisible({ timeout: 4 * 60_000 })
  await waitTurnEnd(page)
  await expect(page.getByText('老李').first()).toBeVisible({ timeout: 30_000 })
  await shot(page, '05-session-profile-get')

  // The tool write reached the bot entity: the detail card shows it.
  await openAgents(page)
  await openSuperDetail(page)
  await expect(profileCard(page)).toContainText('老李')
  await shot(page, '06-profile-card-after-tool-write')

  // A NEW session composes the refreshed preset: the injected profile drives
  // the real model reply without the user repeating the setting.
  await startBotSession(page)
  await sendPrompt(page, '根据你的自身画像，你怎么称呼我？只回答称呼本身，不要解释。')
  await waitTurnEnd(page)
  await expect(page.getByText('老李').first()).toBeVisible({ timeout: 30_000 })
  await shot(page, '07-new-session-replies-with-profile')

  // Leave the built-in clean.
  await openAgents(page)
  await openSuperDetail(page)
  await editProfile(page, { 称呼: '', 详略: '' })
  await expect(profileCard(page)).toContainText('画像为空')
})
