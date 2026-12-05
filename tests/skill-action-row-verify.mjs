// Live-3080 acceptance for the skill detail action row (task skill-action-row):
// one browser + context + page reused across the bundled and personal cases,
// closed in finally. Real UI operations only; the personal skill is created and
// deleted through the panel so the run leaves no residue.
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { expect } from 'playwright/test'

const shots = '/root/projects/dsh-ui-shots'
mkdirSync(shots, { recursive: true })
const launchLine = readFileSync('/root/.dsh/supervisor/runtime.log', 'utf8')
  .split('\n').filter(line => line.includes('dsh web: http')).pop()
const launchURL = launchLine.slice(launchLine.indexOf('dsh web: ') + 'dsh web: '.length).trim()

const problems = []
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
try {
  const context = await browser.newContext({ viewport: { width: 1680, height: 1000 }, locale: 'zh-CN' })
  const page = await context.newPage()
  page.on('pageerror', error => problems.push('pageerror: ' + error.message))
  page.on('console', message => { if (message.type() === 'error') problems.push('console: ' + message.text().slice(0, 160)) })
  page.on('requestfailed', request => problems.push('requestfailed: ' + request.url().slice(0, 120)))
  page.on('response', response => { if (response.status() >= 400) problems.push(`http${response.status()}: ` + response.url().slice(0, 140)) })

  await page.goto(launchURL, { waitUntil: 'domcontentloaded', timeout: 90_000 })
  await page.locator('[class*="frame"]').waitFor({ timeout: 60_000 })
  const welcome = page.getByRole('dialog', { name: '内测声明' })
  if (await welcome.isVisible().catch(() => false)) {
    await welcome.getByRole('button', { name: '继续', exact: true }).click()
    await welcome.waitFor({ state: 'hidden', timeout: 15_000 })
  }

  await page.getByRole('button', { name: '技能', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: '技能', exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('heading', { name: /系统内置/ }).first()).toBeVisible({ timeout: 60_000 })

  // Case 1 — bundled skill: exactly one action (the enable toggle), facts in the
  // sidebar, no installation method, no switch, no publish.
  const bundledRow = page.locator('[data-skill-name]').first()
  const bundledName = await bundledRow.getAttribute('data-skill-name')
  await bundledRow.locator('[class*="rowMain"]').click()
  const bundledDetail = page.locator(`[data-skill-detail="${bundledName}"]`)
  await expect(bundledDetail).toBeVisible({ timeout: 30_000 })
  const bundledActions = bundledDetail.locator('aside [class*="sideActionRow"]')
  await expect(bundledActions.getByRole('button')).toHaveCount(1)
  const bundledToggle = bundledActions.getByRole('button').first()
  await expect(bundledToggle).toHaveText(/^(停用技能|启用技能)$/)
  const bundledPressed = await bundledToggle.getAttribute('aria-pressed')
  expect(['true', 'false']).toContain(bundledPressed)
  await expect(bundledActions.getByRole('button', { name: '上架', exact: true })).toHaveCount(0)
  await expect(bundledDetail.locator('aside [class*="switch"]')).toHaveCount(0)
  await expect(bundledDetail.locator('aside').getByRole('heading', { name: '信息', exact: true })).toBeVisible()
  await expect(bundledDetail.locator('aside').getByText('分类', { exact: true })).toBeVisible()
  await expect(bundledDetail.getByText('安装方式', { exact: true })).toHaveCount(0)
  await expect(bundledDetail.locator('[class*="detailMain"]').getByText('分类', { exact: true })).toHaveCount(0)
  await expect(bundledDetail.locator('[class*="previewName"]')).toBeVisible()
  await page.screenshot({ path: `${shots}/skill-detail-builtin-3080.png` })
  await bundledDetail.getByRole('button', { name: '返回', exact: true }).click()

  // Case 2 — personal skill created through the UI: enable + publish in one row,
  // publish opens the plaza dialog, the toggle round-trips, cleanup via the menu.
  await page.getByRole('button', { name: '新建技能', exact: true }).click()
  const create = page.getByRole('dialog', { name: '新建技能' })
  await create.locator('input').nth(0).fill('acceptance-skill-row-3080')
  await create.locator('input').nth(1).fill('Live acceptance skill for the detail action row.')
  await create.getByRole('button', { name: '确定', exact: true }).click()
  await page.getByRole('tab', { name: /个人/ }).click()
  const personalRow = page.locator('[data-skill-name="acceptance-skill-row-3080"]')
  await expect(personalRow).toBeVisible({ timeout: 30_000 })
  await personalRow.locator('[class*="rowMain"]').click()
  const personalDetail = page.locator('[data-skill-detail="acceptance-skill-row-3080"]')
  await expect(personalDetail).toBeVisible({ timeout: 30_000 })
  const personalActions = personalDetail.locator('aside [class*="sideActionRow"]')
  await expect(personalActions.getByRole('button')).toHaveCount(2)
  const personalToggle = personalActions.getByRole('button').nth(0)
  const publish = personalActions.getByRole('button', { name: '上架', exact: true })
  await expect(personalToggle).toHaveText('停用技能')
  await expect(publish).toBeEnabled()
  await expect(personalDetail.locator('aside [class*="switch"]')).toHaveCount(0)
  await page.screenshot({ path: `${shots}/skill-detail-personal-3080.png` })

  await publish.click()
  const shareDialog = page.getByRole('dialog', { name: '上架到技能广场' })
  await expect(shareDialog).toBeVisible({ timeout: 30_000 })
  await expect(shareDialog.locator('input').nth(0)).toHaveValue('acceptance-skill-row-3080')
  await shareDialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(shareDialog).toHaveCount(0)

  await personalToggle.click()
  await expect(personalToggle).toHaveText('启用技能')
  await expect(personalToggle).toHaveAttribute('aria-pressed', 'false')
  await page.screenshot({ path: `${shots}/skill-detail-personal-disabled-3080.png` })
  await personalToggle.click()
  await expect(personalToggle).toHaveText('停用技能')
  await expect(personalToggle).toHaveAttribute('aria-pressed', 'true')
  await personalDetail.getByRole('button', { name: '返回', exact: true }).click()

  page.once('dialog', dialog => { void dialog.accept() })
  await personalRow.getByRole('button', { name: '更多操作', exact: true }).click()
  await page.getByRole('menuitem', { name: '删除', exact: true }).click()
  await expect(personalRow).toHaveCount(0)

  console.log(JSON.stringify({ bundledName, bundledPressed, problems }, null, 1))
} finally {
  await browser.close()
}
