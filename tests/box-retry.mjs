// Box (19999) retry-path acceptance via the shared verify kit.
// Run from the repo root:
//   node scripts/deploy/verify-kit/run-ego.mjs --task tests/box-retry.mjs \
//     --portal-url http://127.0.0.1:19999 --upload --shot-branch box-retry-assets
const { test, page: pageHelpers } = globalThis.__VERIFY_KIT__

test('box retry path', async ({ page, flows, shot, assert, target }) => {
  const opened = await flows.openAiWorkspace(page, {
    portalUrl: target.portalUrl,
    credentialsFile: target.credentialsFile,
    stateFile: target.stateFile,
  })
  let retry = 'absent'
  try {
    const clicked = await pageHelpers.clickByText(page, ['重试', 'Retry'], { timeout: 5000 })
    retry = clicked.via
    await page.waitForTimeout(8000)
  } catch (error) {
    retry = `absent (${String(error).slice(0, 120)})`
  }
  await assert.assertNoRedBanner(page)
  const text = String(await page.snapshot({ scope: 'full_page' }))
  const checks = { frame: opened.iframe.found, retry, bodyHead: text.slice(0, 200) }
  const shots = await shot.set({ name: 'box-03-retry' })
  console.log(JSON.stringify({ checks, shots }, null, 1))
})