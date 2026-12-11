import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { readSupervisorManifest, writeSupervisorManifest } from '../runtime/manifest.mjs'
import { decodeProcessOutput } from '../runtime/process-output-encoding.mjs'
import { portQuery } from '../runtime/supervisor.mjs'

test('publishes and reads one complete manifest atomically', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-supervisor-manifest-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const path = join(directory, 'runtime.json')
  const value = { dshHome: directory, port: 3080, supervisorPort: 3082, socketPath: join(directory, 'runtime.sock') }

  writeSupervisorManifest(path, JSON.stringify(value))

  assert.deepEqual(await readSupervisorManifest(path), value)
  assert.equal(existsSync(path + '.next'), false)
  assert.equal(JSON.parse(await readFile(path, 'utf8')).port, 3080)
})

test('decodes UTF-8 and UTF-16 process output', () => {
  assert.equal(decodeProcessOutput(Buffer.from('启动完成', 'utf8')), '启动完成')
  assert.equal(decodeProcessOutput(Buffer.from('ready', 'utf16le')), 'ready')
})

test('Linux port query filters ss to the configured port so the 16 KiB tail keeps the LISTEN line', () => {
  const { command, args } = portQuery('linux', 3080)
  assert.equal(command, 'ss')
  assert.deepEqual(args, ['-ltnp', 'sport', '=', ':3080'])
  // The unfiltered table is the regression: on a busy host it exceeds run()'s
  // 16 KiB tail and drops the port's LISTEN line, hiding the owner.
  assert.notDeepEqual(args, ['-ltnp'])
})

test('port query keeps the platform-specific tools for darwin and win32', () => {
  assert.deepEqual(portQuery('darwin', 3080), {
    command: 'lsof',
    args: ['-nP', '-iTCP:3080', '-sTCP:LISTEN', '-t'],
  })
  assert.deepEqual(portQuery('win32', 3080), { command: 'netstat', args: ['-ano', '-p', 'tcp'] })
})
