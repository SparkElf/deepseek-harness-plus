// Runner: boot the isolated :3091 carrier from this checkout, run the resident
// acceptance (named/grouped/unique + heartbeat run-now), assert the durable
// state (single schedule target, workspace membership, pin, round summary),
// then restart the carrier and assert the resident id survives without a leak.
// Prerequisite: the isolated web profile mounts @sparkelf/dsh-proactive-agent
// (its own cordis.patch.yml insert row) and the worktree has built web/client
// artifacts (dsh-verify-3091 gate). Storage paths are the harness's isolated
// runtime home; carrier URL/port stay harness-owned (VERIFY_* exports).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runEgoTask } from '../scripts/deploy/verify-kit/boot-target.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HOME = process.env.VERIFY_HOME ?? '/root/.dsh/verify-3091/runtime-home'
const SUMMARY_DIR = `${HOME}/.memory/users/local/proactive-agent/summary`

function proactiveTasks() {
  const store = JSON.parse(readFileSync(`${HOME}/storages/schedule.json`, 'utf8'))
  return Object.values(store.tables.tasks).filter(task => task.record.title.startsWith('proactive:'))
}

function residentId() {
  const tasks = proactiveTasks()
  if (tasks.length === 0) throw new Error('no proactive schedules in the isolated store')
  const ids = new Set(tasks.map(task => task.target.sessionId))
  if (ids.size !== 1) throw new Error(`proactive schedules target ${ids.size} sessions: ${[...ids].join(', ')}`)
  return [...ids][0]
}

function sessionDirs() {
  const root = `${HOME}/sessions`
  if (!existsSync(root)) return []
  return readdirSync(root).flatMap(bucket =>
    readdirSync(`${root}/${bucket}`).filter(name => name.startsWith('session-')).map(name => `${bucket}/${name}`))
}

function summaryFiles() {
  return existsSync(SUMMARY_DIR) ? readdirSync(SUMMARY_DIR).filter(name => name.endsWith('.md') && name !== 'index.md') : []
}

function assertDurable(label, before) {
  const id = residentId()
  if (id !== before.id) throw new Error(`${label}: resident forked ${before.id} -> ${id}`)
  const added = sessionDirs().filter(entry => !before.sessions.includes(entry))
  if (added.length > 0) throw new Error(`${label}: leaked new sessions: ${added.join(', ')}`)
  const ws = JSON.parse(readFileSync(`${HOME}/storages/workspace.json`, 'utf8'))
  const member = Object.values(ws.tables.workspaces).some(workspace => workspace.sessionIds.includes(id))
  if (!member) throw new Error(`${label}: resident ${id} is in no workspace member list`)
  if (!(ws.global.pinnedSessionIds ?? []).includes(id)) throw new Error(`${label}: resident ${id} is not pinned`)
  console.log(`${label}: resident ${id} single-target, grouped, pinned, no leak`)
  return id
}

const before = { id: residentId(), sessions: sessionDirs(), summaries: summaryFiles() }
console.log('PRE-STATE:', JSON.stringify({ id: before.id, sessions: before.sessions.length, summaries: before.summaries.length }))

const first = await runEgoTask({
  repo,
  mode: 'source',
  profile: 'web',
  keepHome: true,
  mockPort: 3999,
  task: resolve(repo, 'tests/proactive-resident-3091-verify.mjs'),
  readyTimeout: 180,
})
console.log('RUN-EGO-EXIT-1:', first.code)
if (first.code !== 0) process.exit(first.code)

assertDurable('BOOT-1', before)

// The run-now heartbeat turn fails against the dead mock port; the code-enforced
// fallback summary must land even though the model wrote none.
const deadline = Date.now() + 90_000
let fallback
for (;;) {
  fallback = summaryFiles().filter(name => !before.summaries.includes(name) && /fallback-t\d+-/.test(name))
  if (fallback.length > 0 || Date.now() >= deadline) break
  await new Promise(r => setTimeout(r, 2000))
}
if (fallback.length === 0) throw new Error('no code-enforced fallback summary after the heartbeat run-now')
const body = readFileSync(`${SUMMARY_DIR}/${fallback[0]}`, 'utf8')
if (!body.includes('代码兜底登记')) throw new Error(`fallback summary missing the fallback marker: ${fallback[0]}`)
console.log('FALLBACK-SUMMARY:', fallback[0])

const second = await runEgoTask({
  repo,
  mode: 'source',
  profile: 'web',
  keepHome: true,
  mockPort: 3999,
  task: resolve(repo, 'tests/proactive-resident-restart-3091-verify.mjs'),
  readyTimeout: 180,
})
console.log('RUN-EGO-EXIT-2:', second.code)
if (second.code !== 0) process.exit(second.code)

assertDurable('RESTART', before)
console.log('ACCEPTANCE-PASS: named + grouped + single resident across restart; fallback summary written')
process.exit(0)
