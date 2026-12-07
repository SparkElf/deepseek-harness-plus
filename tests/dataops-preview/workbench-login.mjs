// DataOps preview portal (8080) login → AI workbench acceptance via the shared verify kit.
// Run from the repo root (carrier port is a parameter; the old DATAOPS_PREVIEW_* env overrides are gone):
//   node scripts/deploy/verify-kit/run-ego.mjs --task tests/dataops-preview/workbench-login.mjs \
//     --portal-url http://127.0.0.1:8080 --upload --shot-branch dataops-preview-assets
// Credentials come from the portal credentials file (run-ego --credentials-file), never from source or env.
const { test } = globalThis.__VERIFY_KIT__

test('preview workbench login', async ({ page, flows, shot, assert, target }) => {
  const opened = await flows.openAiWorkspace(page, {
    portalUrl: target.portalUrl,
    credentialsFile: target.credentialsFile,
    stateFile: target.stateFile,
  })
  const text = String(await page.snapshot({ scope: 'full_page' }))
  if (/无法启动|Failed to start/iu.test(text)) throw new Error('preview: DSH workbench reports startup failure')
  await assert.assertNoRedBanner(page)
  const checks = { loginMode: opened.login.mode, iframe: opened.iframe, ready: opened.ready.hit }
  const shots = await shot.set({ name: 'preview-workbench' })
  console.log(JSON.stringify({ checks, shots }, null, 1))
})