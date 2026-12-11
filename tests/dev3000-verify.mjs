// Dev portal (3000) DSH workspace acceptance via the shared verify kit.
// Run from the repo root:
//   node scripts/deploy/verify-kit/run-ego.mjs --task tests/dev3000-verify.mjs \
//     --portal-url http://127.0.0.1:3000 --upload --shot-branch dev3000-verify-assets
const { test } = globalThis.__VERIFY_KIT__

test('dev3000 workspace destinations', async ({ page, flows, shot, target }) => {
  const opened = await flows.openAiWorkspace(page, {
    portalUrl: target.portalUrl,
    credentialsFile: target.credentialsFile,
    stateFile: target.stateFile,
  })
  if (!opened.iframe.found) throw new Error(`dev3000: DSH iframe absent (iframes=${String(opened.iframe.count)})`)
  const checks = { frame: opened.iframe.found, loginMode: opened.login.mode }
  const shots = []
  shots.push(...await shot.set({ name: 'dev-01-home' }))

  const skills = await flows.navSkills(page)
  checks.skills = skills.ready.hit
  shots.push(...await shot.set({ name: 'dev-03-skillcenter' }))

  const knowledge = await flows.navKnowledge(page)
  checks.knowledge = knowledge.ready.hit
  const graph = await flows.navKnowledge(page, { labels: ['图谱', 'Graph'], markers: ['条线', '篇关系', 'nodes', 'edges', '图谱', 'Graph'], timeout: 20000 }).catch(error => ({ error: String(error).slice(0, 160) }))
  checks.graph = graph
  shots.push(...await shot.set({ name: 'dev-05-kg' }))

  const text = String(await page.snapshot({ scope: 'full_page' }))
  checks.noPlugin = !/插件市场|Plugin Market/iu.test(text)
  console.log(JSON.stringify({ checks, shots }, null, 1))
})