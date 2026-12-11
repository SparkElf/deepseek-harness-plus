import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { sendSupervisorCommand } from '../runtime/client.mjs'
import { resolveRecoveryMode, runSupervisor } from '../runtime/supervisor.mjs'

const fakeWeb = fileURLToPath(new URL('./fixtures/fake-web.mjs', import.meta.url))

async function freePort() {
  return await new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

/** Materialize one manifest and run a Supervisor against a fake Web child. */
async function startFixture(t, { sessionRecovery, webMode }) {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-supervisor-recovery-'))
  let supervisor
  // One teardown owner: close the Supervisor (it writes status into the manifest)
  // before removing the directory it lives in.
  t.after(async () => {
    if (supervisor !== undefined) await supervisor.close()
    await rm(directory, { recursive: true, force: true })
  })
  const port = await freePort()
  const supervisorPort = await freePort()
  const socketPath = join(directory, 'runtime.sock')
  const requestLog = join(directory, 'recovery-requests.jsonl')
  const manifest = {
    dshHome: directory,
    port,
    supervisorPort,
    socketPath,
    runtime: {
      command: process.execPath,
      args: [fakeWeb, String(port), webMode, requestLog],
      cwd: directory,
    },
  }
  if (sessionRecovery !== undefined) manifest.sessionRecovery = sessionRecovery
  const manifestPath = join(directory, 'runtime.json')
  await writeFile(manifestPath, JSON.stringify(manifest))
  supervisor = await runSupervisor(manifestPath)
  return { socketPath, requestLog, manifestPath }
}

async function readRequests(requestLog) {
  let text
  try {
    text = await readFile(requestLog, 'utf8')
  } catch (error) {
    // The fake Web creates the log on its first recovery request; ENOENT means none arrived.
    if (error.code !== 'ENOENT') throw error
    return []
  }
  return text.split('\n').filter(Boolean).map(line => JSON.parse(line))
}

test('resolveRecoveryMode defaults absent manifests to the endpoint composition', () => {
  assert.equal(resolveRecoveryMode({}), 'endpoint')
  assert.equal(resolveRecoveryMode({ sessionRecovery: 'endpoint' }), 'endpoint')
  assert.equal(resolveRecoveryMode({ sessionRecovery: 'auto-resume' }), 'auto-resume')
  assert.throws(() => resolveRecoveryMode({ sessionRecovery: 'bogus' }), /sessionRecovery/)
})

test('absent sessionRecovery keeps the endpoint composition: restart captures and recovers', { timeout: 20000 }, async t => {
  const { socketPath, requestLog } = await startFixture(t, { webMode: 'endpoint' })
  const status = await sendSupervisorCommand(socketPath, 'restart')
  assert.equal(status.state, 'running')
  assert.equal(status.sessionRecovery, 'endpoint')
  assert.equal(status.phase.key, 'restart.complete')
  assert.equal(status.phase.values.recovered, 1)
  assert.equal(status.phase.values.failed, 0)
  // startWeb probes the endpoint with one capture of its own, so the explicit
  // restart capture is the first request and the recovery prompt is the last.
  const operations = (await readRequests(requestLog)).map(entry => entry.operation)
  assert.equal(operations[0], 'capture')
  assert.equal(operations.at(-1), 'recover')
  assert.ok(operations.every(operation => operation === 'capture' || operation === 'recover'))
})

test('explicit endpoint mode behaves like the absent field', { timeout: 20000 }, async t => {
  const { socketPath, requestLog } = await startFixture(t, { sessionRecovery: 'endpoint', webMode: 'endpoint' })
  const status = await sendSupervisorCommand(socketPath, 'restart')
  assert.equal(status.sessionRecovery, 'endpoint')
  assert.equal(status.phase.values.recovered, 1)
  const operations = (await readRequests(requestLog)).map(entry => entry.operation)
  assert.equal(operations[0], 'capture')
  assert.equal(operations.at(-1), 'recover')
})

test('auto-resume mode never touches the recovery endpoint', { timeout: 20000 }, async t => {
  const { socketPath, requestLog } = await startFixture(t, { sessionRecovery: 'auto-resume', webMode: 'plain' })
  const status = await sendSupervisorCommand(socketPath, 'restart')
  assert.equal(status.state, 'running')
  assert.equal(status.sessionRecovery, 'auto-resume')
  assert.equal(status.phase.key, 'restart.complete')
  assert.equal(status.phase.values.recovered, undefined)
  assert.deepEqual(await readRequests(requestLog), [])
})

test('reload captures under the outgoing mode and recovers under the adopted one', { timeout: 20000 }, async t => {
  const { socketPath, requestLog, manifestPath } = await startFixture(t, { webMode: 'endpoint' })
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  manifest.sessionRecovery = 'auto-resume'
  manifest.runtime.args = [fakeWeb, String(manifest.port), 'plain', requestLog]
  await writeFile(manifestPath, JSON.stringify(manifest))
  const status = await sendSupervisorCommand(socketPath, 'reload')
  assert.equal(status.sessionRecovery, 'auto-resume')
  assert.equal(status.phase.key, 'reload.complete')
  assert.equal(status.phase.values.recovered, undefined)
  // The initial endpoint startWeb probes the endpoint with one capture, and reload
  // captures once more under the outgoing mode; the adopted auto-resume composition
  // leaves continuation to the Web profile, so no recover follows.
  assert.deepEqual((await readRequests(requestLog)).map(entry => entry.operation), ['capture', 'capture'])
})

test('an unknown sessionRecovery value fails loud at load', { timeout: 20000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-supervisor-recovery-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const manifestPath = join(directory, 'runtime.json')
  await writeFile(manifestPath, JSON.stringify({
    dshHome: directory,
    port: 1,
    supervisorPort: 2,
    socketPath: join(directory, 'runtime.sock'),
    sessionRecovery: 'bogus',
    runtime: { command: process.execPath, args: [fakeWeb, '1', 'plain', join(directory, 'log.jsonl')], cwd: directory },
  }))
  await assert.rejects(runSupervisor(manifestPath), /sessionRecovery/)
})
