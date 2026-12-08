// Ego acceptance on the running personal-edition carrier (3080 direct): the plaza
// tab browses ClawHub out of the box, shows the skills.sh needs-auth hint without
// emptying the page, and installs one public skill only through the confirmation
// dialog. Evidence archives locally; nothing uploads.
const { test } = globalThis.__VERIFY_KIT__
const KIT = 'file://wsl.localhost/Ubuntu-24.04/root/projects/dsh-skill-market-wt/scripts/deploy/verify-kit'
const { clickWithFallback, clickByText } = await import(`${KIT}/ego-page.mjs`)

/** The installed entry is a small native ClawHub skill whose name collides with no bundled skill. */
const TARGET_QUERY = 'research-growth-signals'
const TARGET_NAME = 'research-growth-signals'

/** Open the skill center via the left-nav 技能 entry (the personal-edition entry point). */
async function openSkillCenter(page) {
  await clickByText(page, ['技能', '技能中心', 'Skills', 'Skill Center'], { timeout: 10000 })
  await page.waitForTimeout(2500)
}

test('plaza browses ClawHub out of the box', async ({ page, shot, assert }) => {
  await openSkillCenter(page)
  await clickWithFallback(page, '[data-tab="plaza"]')
  await page.waitForTimeout(4000)
  const text = String(await page.snapshot({ scope: 'full_page' }))
  if (!/公开技能市场|Public skill markets/u.test(text)) throw new Error('market section missing from plaza tab')
  if (/服务未就绪|not available yet/u.test(text)) throw new Error('the old whole-page fallback is still present')
  if (!/未配置 Vercel OIDC token|no Vercel OIDC token/u.test(text)) throw new Error('skills.sh needs-auth hint missing')
  await assert.assertNoRedBanner(page)
  const shots = await shot.set({ name: 'plaza-market-browse' })
  console.log(JSON.stringify({ browse: 'ok', shots }))
})

test('search reaches the target entry and install passes the confirmation gate', async ({ page, shot }) => {
  const input = 'input[type="search"], input[placeholder*="搜索"], input[placeholder*="Search"]'
  await clickWithFallback(page, input)
  await page.keyboard.insertText(TARGET_QUERY)
  await page.waitForTimeout(3500)
  const found = String(await page.snapshot({ scope: 'full_page' }))
  if (!found.includes(TARGET_NAME)) throw new Error(`search did not surface ${TARGET_NAME}`)
  await clickWithFallback(page, `[data-market-card="${TARGET_NAME}"] button`)
  await page.waitForTimeout(1000)
  const dialog = String(await page.snapshot({ scope: 'full_page' }))
  if (!/第三方公开内容|Third-party public content/u.test(dialog)) throw new Error('risk notice missing in confirm dialog')
  if (!/ClawHub/u.test(dialog)) throw new Error('source badge missing in confirm dialog')
  const confirmShots = await shot.set({ name: 'plaza-market-confirm' })
  await clickWithFallback(page, '[data-market-confirm]')
  await page.waitForTimeout(8000)
  const after = String(await page.snapshot({ scope: 'full_page' }))
  if (!/已安装到用户技能目录|Installed into your user skill root/u.test(after)) throw new Error('install success notice missing')
  const shots = await shot.set({ name: 'plaza-market-installed' })
  console.log(JSON.stringify({ install: 'ok', target: TARGET_NAME, confirmShots, shots }))
})

test('the installed skill appears in the personal skill list', async ({ page, shot }) => {
  await clickWithFallback(page, '[data-tab="personal"]')
  await page.waitForTimeout(2500)
  const text = String(await page.snapshot({ scope: 'full_page' }))
  if (!text.includes(TARGET_NAME)) throw new Error(`installed skill ${TARGET_NAME} absent from personal list`)
  const shots = await shot.set({ name: 'plaza-market-in-list' })
  console.log(JSON.stringify({ listed: 'ok', shots }))
})