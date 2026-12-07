// Box (19999) DSH workspace acceptance via the shared verify kit.
// Run from the repo root (carrier port is a parameter, never hardcoded):
//   node scripts/deploy/verify-kit/run-ego.mjs --task tests/box-verify.mjs \
//     --portal-url http://127.0.0.1:19999 --upload --shot-branch box-verify-assets
// Credentials come from the portal credentials file (run-ego --credentials-file), never from source.
const { test } = globalThis.__VERIFY_KIT__

test('box dsh workspace', async ({ page, flows, shot, target }) => {
  const opened = await flows.openAiWorkspace(page, {
    portalUrl: target.portalUrl,
    credentialsFile: target.credentialsFile,
    stateFile: target.stateFile,
  })
  if (!opened.iframe.found) throw new Error(`box: DSH iframe absent (iframes=${String(opened.iframe.count)})`)
  const knowledge = await flows.navKnowledge(page, { timeout: 20000 }).catch(error => ({ error: String(error).slice(0, 160) }))
  const text = String(await page.snapshot({ scope: 'full_page' }))
  const checks = {
    frame: opened.iframe.found,
    loginMode: opened.login.mode,
    hasKnowledgeBase: /知识库|Knowledge base/iu.test(text),
    // The box edition hides the plugin destination; check the market labels are absent from the workspace text.
    noPluginEntry: !/插件市场|Plugin Market/iu.test(text),
    knowledgeNav: knowledge,
  }
  const shots = await shot.set({ name: 'box-01-home' })
  console.log(JSON.stringify({ checks, shots }, null, 1))
})