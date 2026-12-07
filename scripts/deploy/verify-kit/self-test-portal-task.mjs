// Kit self-test task on the live portal carrier: portal login → AI workspace iframe → nav flows → shots.
const { test } = globalThis.__VERIFY_KIT__

test('portal ai workspace', async ({ page, flows, shot, assert, target }) => {
  const opened = await flows.openAiWorkspace(page, {
    portalUrl: target.portalUrl,
    credentialsFile: target.credentialsFile,
    stateFile: target.stateFile,
  })
  if (!opened.iframe.found) throw new Error(`self-test: DSH iframe absent (count=${String(opened.iframe.count)})`)
  await assert.assertNoRedBanner(page)
  const knowledge = await flows.navKnowledge(page)
  const skills = await flows.navSkills(page)
  const shots = await shot.set({ name: 'kit-selftest-portal' })
  console.log(JSON.stringify({ loginMode: opened.login.mode, iframe: opened.iframe, knowledge: knowledge.ready.hit, skills: skills.ready.hit, shots }, null, 1))
})
