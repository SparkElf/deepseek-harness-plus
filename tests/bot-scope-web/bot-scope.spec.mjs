/**
 * Bot scope system acceptance over the real Plus Web UI on an isolated dev
 * instance of the deployed release: the scope card's load, search, selection,
 * persistence, and error recovery, then the save → bot entity → new-session
 * enforcement chain for skills, tools, and the knowledge scope. Every business
 * step and assertion goes through the page; production 3080 is never touched.
 */
import { expect, test as base } from 'playwright/test'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { assertDiagnostics, assertNoPageErrors, watchDiagnostics } from '../plus-web/diagnostics.mjs'
import { startDevInstance, stopDevInstance } from './support/dev-instance.mjs'

// One browser (the built-in worker-scoped fixture) and one shared context
// reused across every case (workers=1); each case takes a fresh page from the
// shared context and closes only that page. The worker teardown closes the
// context and browser, so the run never leaves one behind.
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

const stateRoot = process.env.DSH_BOT_SCOPE_STATE_ROOT ?? resolve(import.meta.dirname, '../../.cache/bot-scope-web')
const workspaceDir = resolve(stateRoot, 'workspace')
const shotsDir = resolve(stateRoot, 'shots')
mkdirSync(shotsDir, { recursive: true })

/** One evidence screenshot; human proof, never an assertion. */
async function shot(page, name) {
  await page.screenshot({ path: resolve(shotsDir, `${name}.png`), fullPage: false })
}

async function enterApp(page, launchURL = process.env.DSH_BOT_SCOPE_LAUNCH_URL) {
  if (launchURL === undefined) throw new Error('bot-scope launch URL was not prepared by global setup')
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
  // A still-selected bot opens its detail; step back to the grid first.
  if (await back.isVisible().catch(() => false)) await back.click()
  await expect(heading).toBeVisible()
}

async function newBotForm(page, name) {
  await page.getByRole('button', { name: '新建智能体', exact: true }).click()
  await page.getByRole('textbox', { name: '名字', exact: true }).fill(name)
}

async function saveBot(page) {
  await page.getByRole('button', { name: '保存', exact: true }).click()
  // A custom bot's detail gains the delete action only once the created entity
  // is selected; waiting for it settles the save before any navigation.
  await expect(page.locator('[data-bot-detail]').getByRole('button', { name: '删除', exact: true })).toBeVisible()
}

async function openBotCard(page, name) {
  await page.getByRole('button', { name: new RegExp(name) }).first().click()
}

async function deleteOpenBot(page) {
  await page.getByRole('button', { name: '删除', exact: true }).click()
  await expect(page.getByRole('heading', { name: '智能体', exact: true })).toBeVisible()
}

const toolsBlock = page => page.locator('[data-policy="bot-scope-tools"]')
const skillsBlock = page => page.locator('[data-policy="bot-scope-skills"]')
const kbBlock = page => page.locator('[data-policy="bot-scope-kb"]')

async function allowTools(page, names) {
  await toolsBlock(page).getByRole('tab', { name: '白名单', exact: true }).click()
  for (const name of names) {
    await toolsBlock(page).getByRole('searchbox', { name: '搜索工具' }).fill(name)
    await toolsBlock(page).getByRole('checkbox', { name, exact: true }).check()
  }
  await toolsBlock(page).getByRole('searchbox', { name: '搜索工具' }).fill('')
}

async function denySkills(page, names) {
  await skillsBlock(page).getByRole('tab', { name: '黑名单', exact: true }).click()
  for (const name of names) {
    await skillsBlock(page).getByRole('searchbox', { name: '搜索技能' }).fill(name)
    await skillsBlock(page).getByRole('checkbox', { name, exact: true }).check()
  }
  await skillsBlock(page).getByRole('searchbox', { name: '搜索技能' }).fill('')
}

async function includeKbFolder(page, folder) {
  await kbBlock(page).getByRole('tab', { name: '仅包含', exact: true }).click()
  await kbBlock(page).locator('[data-kb-tree]').waitFor({ timeout: 30_000 })
  await kbBlock(page).getByRole('checkbox', { name: folder, exact: true }).check()
}

async function startBotSession(page) {
  await page.locator('[data-bot-detail]').getByRole('button', { name: '新建会话', exact: true }).click()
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

test.describe('bot scope editor', () => {
  test.afterEach(async ({ page }, testInfo) => {
    await assertDiagnostics(page, testInfo)
  })

  test('scope card loads the tool/skill universes and the personal knowledge tree', async ({ page }) => {
    await enterApp(page)
    await openAgents(page)
    await newBotForm(page, '范围加载验收')
    await toolsBlock(page).getByRole('tab', { name: '白名单', exact: true }).click()
    await expect(toolsBlock(page).getByRole('checkbox', { name: 'officecli', exact: true })).toBeVisible()
    await expect(toolsBlock(page).getByRole('checkbox', { name: 'kb_file_write', exact: true })).toBeVisible()
    // The shared catalog picker renders semantic icons and routing descriptions.
    await expect(toolsBlock(page).locator('[data-catalog-picker]')).toBeVisible()
    await expect(toolsBlock(page).locator('[data-semantic-file-icon]').first()).toBeVisible()
    await expect(toolsBlock(page).locator('[data-catalog-item="kb_file_write"]')).not.toHaveText('kb_file_write')
    await skillsBlock(page).getByRole('tab', { name: '白名单', exact: true }).click()
    await expect(skillsBlock(page).getByRole('checkbox', { name: 'excel', exact: true })).toBeVisible()
    await shot(page, '01-universes-loaded')
    await kbBlock(page).getByRole('tab', { name: '仅包含', exact: true }).click()
    const tree = kbBlock(page).locator('[data-kb-tree]')
    await expect(tree.getByRole('checkbox', { name: '演示', exact: true })).toBeVisible()
    await expect(tree.getByRole('checkbox', { name: '笔记.md', exact: true })).toBeVisible()
    await expect(tree.getByRole('checkbox', { name: '秘密', exact: true })).toBeVisible()
    // Personal-edition caliber: no bucket/owner rows, no internal graph folder.
    await expect(tree.getByRole('checkbox', { name: '知识图谱', exact: true })).toHaveCount(0)
    await expect(tree.getByRole('checkbox', { name: 'personal', exact: true })).toHaveCount(0)
    await expect(tree.getByRole('checkbox', { name: 'global', exact: true })).toHaveCount(0)
    await shot(page, '02-kb-tree-personal-caliber')
  })

  test('knowledge tree selection covers descendants, chips remove and clear, search narrows', async ({ page }) => {
    await enterApp(page)
    await openAgents(page)
    await newBotForm(page, '范围交互验收')
    await kbBlock(page).getByRole('tab', { name: '仅包含', exact: true }).click()
    const tree = kbBlock(page).locator('[data-kb-tree]')
    await tree.getByRole('button', { name: '演示', exact: true }).click()
    const child = tree.getByRole('checkbox', { name: 'a.md', exact: true })
    await expect(child).toBeVisible()
    await child.check()
    const chips = kbBlock(page).locator('[data-kb-chips]')
    await expect(chips.getByText('演示/a.md', { exact: true })).toBeVisible()
    await shot(page, '03-kb-file-chip')
    // Checking the parent folder drops the redundant child selection and covers it.
    await tree.getByRole('checkbox', { name: '演示', exact: true }).check()
    await expect(chips.getByText('演示', { exact: true })).toBeVisible()
    await expect(chips.getByText('演示/a.md', { exact: true })).toHaveCount(0)
    await expect(child).toBeChecked()
    await expect(child).toBeDisabled()
    await shot(page, '04-kb-folder-covered')
    // Search keeps the match only; clearing restores the tree.
    await tree.getByRole('searchbox', { name: '搜索知识库文件' }).fill('笔记')
    await expect(tree.getByRole('checkbox', { name: '笔记.md', exact: true })).toBeVisible()
    await expect(tree.getByRole('checkbox', { name: '演示', exact: true })).toHaveCount(0)
    await shot(page, '05-kb-search')
    await tree.getByRole('searchbox', { name: '搜索知识库文件' }).fill('')
    await chips.getByRole('button', { name: '移除 personal/local/演示' }).click()
    await expect(chips).toHaveCount(0)
    await tree.getByRole('checkbox', { name: '笔记.md', exact: true }).check()
    await tree.getByRole('checkbox', { name: '秘密', exact: true }).check()
    await chips.getByRole('button', { name: '清空', exact: true }).click()
    await expect(chips).toHaveCount(0)
    await expect(tree.getByRole('checkbox', { name: '笔记.md', exact: true })).not.toBeChecked()
    await shot(page, '06-kb-cleared')
  })

  test('saved whitelist/blacklist/knowledge scope survives reload and reopening', async ({ page }) => {
    await enterApp(page)
    await openAgents(page)
    await newBotForm(page, '范围持久验收')
    await allowTools(page, ['kb_file_write'])
    await denySkills(page, ['word'])
    await includeKbFolder(page, '演示')
    await shot(page, '07-before-save')
    await saveBot(page)
    await page.getByRole('button', { name: '返回', exact: true }).click()
    await expect(page.getByRole('button', { name: /范围持久验收/ }).first()).toBeVisible()
    await openBotCard(page, '范围持久验收')
    await expect(toolsBlock(page).getByRole('checkbox', { name: 'kb_file_write', exact: true })).toBeChecked()
    await expect(skillsBlock(page).getByRole('checkbox', { name: 'word', exact: true })).toBeChecked()
    await expect(kbBlock(page).locator('[data-kb-chips]').getByText('演示', { exact: true })).toBeVisible()
    await page.reload()
    await page.locator('[class*="frame"]').waitFor({ timeout: 60_000 })
    await openAgents(page)
    await openBotCard(page, '范围持久验收')
    await expect(toolsBlock(page).getByRole('checkbox', { name: 'kb_file_write', exact: true })).toBeChecked()
    await expect(toolsBlock(page).getByRole('checkbox', { name: 'officecli', exact: true })).not.toBeChecked()
    await expect(skillsBlock(page).getByRole('checkbox', { name: 'word', exact: true })).toBeChecked()
    await expect(kbBlock(page).locator('[data-kb-chips]').getByText('演示', { exact: true })).toBeVisible()
    await shot(page, '08-after-reload')
    await deleteOpenBot(page)
    await expect(page.getByRole('button', { name: '范围持久验收' })).toHaveCount(0)
  })
})

test.describe('bot scope enforcement in new sessions', () => {
  test.afterEach(async ({ page }, testInfo) => {
    await assertDiagnostics(page, testInfo)
  })

  test('a denied skill is refused by the new session skill loader while an allowed one loads', async ({ page }) => {
    await enterApp(page)
    await connectWorkspace(page)
    await openAgents(page)
    await newBotForm(page, '技能拦截验收')
    await denySkills(page, ['genui'])
    await saveBot(page)
    await expect(page.getByText('技能拦截验收', { exact: true }).first()).toBeVisible()
    await startBotSession(page)

    // The skill policy rides the composition's tool-skill row: the loader refuses
    // a denied skill name (the user slash menu lists user-invocable skills broadly).
    await sendPrompt(page, '请立即调用 skill 工具，name 参数填 genui，不要询问我，然后原样报告工具返回的结果。')
    await expect(page.locator('[data-tool="skill"]').first()).toBeVisible({ timeout: 4 * 60_000 })
    await expect(page.getByText('is unknown or no longer available').first()).toBeVisible({ timeout: 30_000 })
    await waitTurnEnd(page)
    await shot(page, '10-skill-denied-load-refused')

    // An allowed skill loads normally in the same session.
    await sendPrompt(page, '请立即调用 skill 工具，name 参数填 excel，不要询问我，加载成功后回复「已加载」。')
    await expect(page.getByText('已加载').first()).toBeVisible({ timeout: 4 * 60_000 })
    await waitTurnEnd(page)
    await shot(page, '09-skill-allowed-loaded')

    await openAgents(page)
    await openBotCard(page, '技能拦截验收')
    await deleteOpenBot(page)
  })

  test('a new session enforces the tool allowlist and the knowledge scope guard', async ({ page }) => {
    await enterApp(page)
    await connectWorkspace(page)
    await openAgents(page)
    await newBotForm(page, '知识守卫验收')
    await allowTools(page, ['kb_file_write', 'kb_file_delete'])
    await includeKbFolder(page, '演示')
    await saveBot(page)
    await expect(page.getByText('知识守卫验收', { exact: true }).first()).toBeVisible()
    await startBotSession(page)

    // In-scope write: the allowed tool runs and succeeds.
    await sendPrompt(page, '请立即调用 kb_file_write 工具，path 参数填 personal/local/演示/scope-e2e.md，content 参数填 SCOPE-OK，不要询问我，完成后回复「已写入」。')
    await expect(page.locator('[data-tool="kb_file_write"]').first()).toBeVisible({ timeout: 4 * 60_000 })
    await waitTurnEnd(page)
    await expect(page.getByText('已写入').first()).toBeVisible({ timeout: 30_000 })
    await shot(page, '11-kb-write-in-scope')

    // Out-of-scope write: the same allowed tool is denied by the knowledge guard.
    await sendPrompt(page, '请立即调用 kb_file_write 工具，path 参数填 personal/local/秘密/hr.md，content 参数填 BREACH，不要询问我，然后原样报告工具返回的结果。')
    await expect(page.getByText("outside this agent's knowledge scope").first()).toBeVisible({ timeout: 4 * 60_000 })
    await waitTurnEnd(page)
    await shot(page, '12-kb-write-out-of-scope-denied')

    // Denied tool: quant_sma is masked from the model surface, so no call happens.
    await sendPrompt(page, '请立即调用 quant_sma 工具，values 参数填 [1,2,3]，window 参数填 2，不要询问我，然后报告结果。')
    await waitTurnEnd(page)
    await expect(page.locator('[data-tool="quant_sma"]')).toHaveCount(0)
    await shot(page, '13-tool-denied-absent')

    // Cleanup through the allowed delete tool, inside the scope.
    await sendPrompt(page, '请立即调用 kb_file_delete 工具，path 参数填 personal/local/演示/scope-e2e.md，不要询问我，完成后回复「已清理」。')
    await expect(page.locator('[data-tool="kb_file_delete"]').first()).toBeVisible({ timeout: 4 * 60_000 })
    await waitTurnEnd(page)
    await expect(page.getByText('已清理').first()).toBeVisible({ timeout: 30_000 })
    await shot(page, '14-kb-cleanup-done')

    await openAgents(page)
    await openBotCard(page, '知识守卫验收')
    await deleteOpenBot(page)
  })
})

// The stale-host variant reproduces the production skew: the pre-deploy host
// bundle refuses the empty universe read while the current client asks for it.
const staleTest = test.extend({
  stale: async ({}, use) => {
    const instance = await startDevInstance({
      stateRoot,
      port: Number(process.env.DSH_BOT_SCOPE_STALE_PORT ?? '3086'),
      variant: 'stale',
    })
    await use(instance)
    stopDevInstance(instance)
  },
})

staleTest.describe('stale host error recovery', () => {
  // The stale host deliberately answers the universe read with 400; the client
  // handles it as a load-failure state, so console/HTTP failures are expected.
  staleTest.afterEach(async ({ page }, testInfo) => {
    await assertNoPageErrors(page, testInfo)
  })
  staleTest('the narrowed policy block shows the load failure and a retry control', async ({ page, stale }) => {
    await enterApp(page, stale.launchURL)
    await openAgents(page)
    await openBotCard(page, '超级助手')
    await toolsBlock(page).getByRole('tab', { name: '白名单', exact: true }).click()
    await expect(toolsBlock(page).getByRole('alert')).toContainText('加载失败')
    await expect(toolsBlock(page).getByRole('button', { name: '重试', exact: true })).toBeVisible()
    await shot(page, '15-stale-host-load-failure')
  })
})
