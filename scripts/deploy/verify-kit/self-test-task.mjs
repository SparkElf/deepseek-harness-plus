// Kit self-test task on the isolated :3091 carrier: login mode, root 200, no red banner, shot set.
const { test } = globalThis.__VERIFY_KIT__

test('login and root probe', async ({ page, auth, assert }) => {
  const modes = ['cookie-jar', 'storageState', 'launch-token', 'open']
  if (!modes.includes(auth.mode)) throw new Error(`self-test: unexpected login mode ${auth.mode}`)
  const response = await page.fetch('/')
  if (!response.ok) throw new Error(`self-test: root answered ${String(response.status)}`)
  await assert.assertNoRedBanner(page)
  console.log(JSON.stringify({ loginMode: auth.mode, rootStatus: response.status }))
})

test('nav probe', async ({ page, flows }) => {
  const text = String(await page.snapshot({ scope: 'full_page' }))
  const probe = {
    sessions: /会话|Sessions|New session|新建会话/iu.test(text),
    skills: /技能|Skill/iu.test(text),
    knowledge: /知识库|Knowledge/iu.test(text),
  }
  if (!probe.sessions) throw new Error(`self-test: no session destination on page (head: ${text.slice(0, 200)})`)
  if (probe.skills) await flows.navSkills(page)
  if (probe.knowledge) await flows.navKnowledge(page)
  console.log(JSON.stringify({ navProbe: probe }))
})

test('shot set', async ({ shot }) => {
  const shots = await shot.set({ name: 'kit-selftest' })
  if (shots.length !== 2) throw new Error(`self-test: expected 2 shots, got ${String(shots.length)}`)
  for (const item of shots) {
    if (!/^[a-f0-9]{64}$/u.test(item.sha256) || item.bytes === 0) throw new Error(`self-test: bad shot record ${JSON.stringify(item)}`)
  }
  console.log(JSON.stringify({ shots }))
})
