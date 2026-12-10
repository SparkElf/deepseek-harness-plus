/**
 * Contract test: the curl templates shipped in the skill references must run
 * against a DolphinScheduler 3.3 API surface and produce the documented call
 * chain. A stateful node:http mock implements the 3.3 endpoints (envelope,
 * PageInfo pagination, 201 creates, literal `token` header auth); the test
 * extracts the ```bash blocks from the references verbatim, executes them in
 * workflow order, and asserts the recorded requests, parameters, and responses.
 *
 * The version-probe block from SKILL.md is exercised against three mock
 * variants (3.3 naming, legacy naming, bad token) to prove the routing branch.
 */

import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const SKILL_DIR = fileURLToPath(new URL('../skills/dolphinscheduler-ops/', import.meta.url))
const TOKEN = 'test-token-abc'

/** One request as the mock received it. */
interface Recorded {
  method: string
  path: string
  query: Record<string, string>
  body: Record<string, string>
  token: string | undefined
  cookie: string | undefined
  status: number
}

/** Extract the fenced bash blocks of a document, in order. */
function bashBlocks(file: string): string[] {
  const text = readFileSync(file, 'utf8')
  return [...text.matchAll(/```bash\n([\s\S]*?)```/gu)].map(match => match[1]!)
}

function pageInfo(totalList: unknown[]) {
  return { totalList, total: totalList.length, totalPage: 1, pageSize: 10, currentPage: 1, pageNo: 1 }
}

/**
 * A stateful DS 3.3 mock. `mode: 'v2'` serves the legacy process-* naming and
 * 404s workflow-*; the default serves the 3.3 surface the references document.
 */
async function startMock(mode: 'v33' | 'v2' = 'v33') {
  const recorded: Recorded[] = []
  const projects: Array<Record<string, unknown>> = []
  const definitions: Array<Record<string, unknown>> = []
  const schedules: Array<Record<string, unknown>> = []
  const instances: Array<Record<string, unknown>> = []
  let nextInstanceId = 7

  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://mock')
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const body = Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')))
      const query = Object.fromEntries(url.searchParams)
      const path = url.pathname
      const token = req.headers.token as string | undefined
      const cookie = req.headers.cookie
      const send = (status: number, payload: unknown) => {
        recorded.push({ method: req.method ?? '', path, query, body, token, cookie, status })
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(payload))
      }
      const ok = (data: unknown, status = 200) => send(status, { code: 0, msg: 'success', data })

      if (path === '/dolphinscheduler/login' && req.method === 'POST') {
        ok({ sessionId: 'sess-1', securityConfigType: 'PASSWORD' })
        return
      }
      // Auth: literal token header, or the sessionId cookie for the login chain.
      if (token !== TOKEN && cookie !== 'sessionId=sess-1') {
        send(401, { code: 401, msg: 'unauthorized' })
        return
      }
      if (mode === 'v2') {
        if (path.includes('workflow-')) { send(404, { status: 404, error: 'Not Found' }); return }
        if (path.endsWith('/process-instances') && req.method === 'GET') { ok(pageInfo([])); return }
        send(404, { status: 404, error: 'Not Found' })
        return
      }

      // The version probe uses projectCode=0: DS answers HTTP 200 with a business
      // error envelope for an unknown project (route exists), which is exactly
      // what distinguishes 3.3 naming from a 404 on older versions.
      const probeList = /^\/dolphinscheduler\/projects\/(\d+)\/workflow-instances$/u.exec(path)
      if (probeList && req.method === 'GET' && probeList[1] !== '10001') {
        send(200, { code: 1, msg: 'project not found', data: null })
        return
      }

      if (path === '/dolphinscheduler/access-tokens' && req.method === 'POST') {
        ok({ id: 1, userId: Number(body.userId), token: 'generated-token-xyz', expireTime: body.expireTime })
        return
      }
      if (path === '/dolphinscheduler/projects') {
        if (req.method === 'POST') {
          projects.push({ code: 10001, name: body.projectName, description: body.description })
          ok({ code: 10001, name: body.projectName })
          return
        }
        ok(pageInfo(projects))
        return
      }
      if (path === '/dolphinscheduler/projects/10001' && req.method === 'DELETE') { ok(null); return }

      const definitionBase = '/dolphinscheduler/projects/10001/workflow-definition'
      if (path === definitionBase && req.method === 'POST') {
        definitions.push({ code: 20001, name: body.name, releaseState: 'OFFLINE' })
        ok({ code: 20001, name: body.name }, 201)
        return
      }
      if (path === definitionBase && req.method === 'GET') { ok(pageInfo(definitions)); return }
      if (path === `${definitionBase}/20001/release` && req.method === 'POST') {
        for (const definition of definitions) definition.releaseState = body.releaseState
        ok(true)
        return
      }
      if (path === `${definitionBase}/20001` && req.method === 'DELETE') { ok(null); return }

      const scheduleBase = '/dolphinscheduler/projects/10001/schedules'
      if (path === scheduleBase && req.method === 'POST') {
        schedules.push({ id: 3, workflowDefinitionCode: Number(body.workflowDefinitionCode), schedule: body.schedule })
        ok({ id: 3 }, 201)
        return
      }
      if (path === scheduleBase && req.method === 'GET') { ok(pageInfo(schedules)); return }
      if (path === `${scheduleBase}/preview` && req.method === 'POST') { ok(['2026-12-09 03:00:00']); return }
      if (path === `${scheduleBase}/3/online` && req.method === 'POST') { ok(true); return }
      if (path === `${scheduleBase}/3/offline` && req.method === 'POST') { ok(true); return }
      if (path === `${scheduleBase}/3` && req.method === 'DELETE') { ok(null); return }

      const executorBase = '/dolphinscheduler/projects/10001/executors'
      if (path === `${executorBase}/start-workflow-instance` && req.method === 'POST') {
        const complement = body.execType === 'COMPLEMENT_DATA'
        const count = complement ? 3 : 1
        const ids: number[] = []
        for (let index = 0; index < count; index += 1) {
          const id = nextInstanceId
          nextInstanceId += 1
          ids.push(id)
          instances.push({
            id, name: complement ? `hello-workflow-${index}` : 'hello-workflow',
            state: 'SUCCESS', commandType: complement ? 'COMPLEMENT_DATA' : 'START_PROCESS',
            workflowDefinitionCode: Number(body.workflowDefinitionCode),
          })
        }
        ok(ids)
        return
      }
      if (path === `${executorBase}/execute` && req.method === 'POST') { ok(null); return }

      const instanceBase = '/dolphinscheduler/projects/10001/workflow-instances'
      if (path === instanceBase && req.method === 'GET') { ok(pageInfo([...instances].reverse())); return }
      if (path === `${instanceBase}/10/tasks` && req.method === 'GET') {
        ok({ taskList: [{ id: 11, name: 'hello-shell', state: 'SUCCESS', taskCode: 1234567890123 }], workflowInstanceState: 'SUCCESS' })
        return
      }
      if (path === `${instanceBase}/10` && req.method === 'GET') {
        ok(instances.find(instance => instance.id === 10) ?? null)
        return
      }
      if (path === `${instanceBase}/10` && req.method === 'DELETE') { ok(null); return }

      if (path === '/dolphinscheduler/projects/10001/task-instances' && req.method === 'GET') {
        ok(pageInfo([{ id: 11, name: 'hello-shell', state: 'SUCCESS' }]))
        return
      }
      if (path === '/dolphinscheduler/log/detail' && req.method === 'GET') {
        ok('hello-from-ds-skill\n2026-12-08 16:00:00 INFO - task finished\n')
        return
      }
      if (path === '/dolphinscheduler/log/download-log' && req.method === 'GET') {
        ok('hello-from-ds-skill\n')
        return
      }
      send(404, { status: 404, error: 'Not Found', path })
    })
  })
  server.listen(0, '127.0.0.1')
  await new Promise<void>(resolve => server.once('listening', resolve))
  const port = (server.address() as AddressInfo).port
  return { server, port, recorded }
}

/**
 * Run a template script asynchronously: the mock server lives in this worker's
 * event loop, so a synchronous spawn would block the very responses curl waits
 * for and deadlock until the timeout.
 */
function runBash(script: string, port: number, extraEnv: Record<string, string> = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('bash', ['-c', script], {
      env: {
        ...process.env,
        API: `http://127.0.0.1:${port}/dolphinscheduler`,
        DS_BASE_URL: `http://127.0.0.1:${port}`,
        DS_TOKEN: TOKEN,
        DS_USER: 'admin',
        DS_PASSWORD: 'ds-test-password',
        ...extraEnv,
      },
      timeout: 25_000,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error) {
        console.error('CHAIN STDOUT TAIL:\n', String(stdout).slice(-2000))
        console.error('CHAIN STDERR TAIL:\n', String(stderr).slice(-2000))
        reject(error)
        return
      }
      resolve(stdout)
    })
  })
}

const mocks: Array<{ server: Server }> = []
async function mock(mode: 'v33' | 'v2' = 'v33') {
  const started = await startMock(mode)
  mocks.push(started)
  return started
}
afterAll(() => {
  for (const { server } of mocks) server.close()
})

describe('reference curl templates against the 3.3 mock', () => {
  it('runs the full login→project→definition→schedule→run→complement→log→operate→cleanup chain', async () => {
    const { port, recorded } = await mock()
    const auth = bashBlocks(`${SKILL_DIR}references/auth-token.md`)
    const workflow = bashBlocks(`${SKILL_DIR}references/workflow-ops.md`)
    const instance = bashBlocks(`${SKILL_DIR}references/instance-ops.md`)
    expect(auth.length).toBeGreaterThanOrEqual(2)
    expect(workflow).toHaveLength(7)
    expect(instance.length).toBeGreaterThanOrEqual(5)

    const script = [
      'set -e',
      auth[0],
      'DS_SESSION_ID=$(curl -s -X POST "${API}/login" -d "userName=${DS_USER}" -d "userPassword=${DS_PASSWORD}" | jq -r ".data.sessionId")',
      auth[1],
      ...workflow.slice(0, 6),
      // Bridge: resolve the instance/task ids the instance-ops templates consume.
      'WORKFLOW_INSTANCE_ID=$(curl -s -H "token: ${DS_TOKEN}" "${API}/projects/${PROJECT_CODE}/workflow-instances?pageNo=1&pageSize=10&workflowDefinitionCode=${WORKFLOW_DEFINITION_CODE}" | jq -r ".data.totalList[0].id")',
      'TASK_INSTANCE_ID=$(curl -s -H "token: ${DS_TOKEN}" "${API}/projects/${PROJECT_CODE}/workflow-instances/${WORKFLOW_INSTANCE_ID}/tasks" | jq -r ".data.taskList[0].id")',
      ...instance,
      workflow[6],
    ].join('\n')
    const stdout = await runBash(script, port)
    expect(stdout).toContain('PROJECT_CODE=10001')
    expect(stdout).toContain('WORKFLOW_DEFINITION_CODE=20001')

    const paths = recorded.map(entry => `${entry.method} ${entry.path}`)
    const ordered = [
      'POST /dolphinscheduler/login',
      'POST /dolphinscheduler/access-tokens',
      'POST /dolphinscheduler/projects',
      'GET /dolphinscheduler/projects',
      'POST /dolphinscheduler/projects/10001/workflow-definition',
      'GET /dolphinscheduler/projects/10001/workflow-definition',
      'POST /dolphinscheduler/projects/10001/workflow-definition/20001/release',
      'POST /dolphinscheduler/projects/10001/schedules',
      'POST /dolphinscheduler/projects/10001/schedules/3/online',
      'POST /dolphinscheduler/projects/10001/schedules/preview',
      'POST /dolphinscheduler/projects/10001/executors/start-workflow-instance',
      'GET /dolphinscheduler/projects/10001/workflow-instances',
      'GET /dolphinscheduler/projects/10001/workflow-instances/10',
      'GET /dolphinscheduler/projects/10001/workflow-instances/10/tasks',
      'GET /dolphinscheduler/log/detail',
      'POST /dolphinscheduler/projects/10001/executors/execute',
      'DELETE /dolphinscheduler/projects/10001/workflow-instances/10',
      'POST /dolphinscheduler/projects/10001/schedules/3/offline',
      'DELETE /dolphinscheduler/projects/10001/schedules/3',
      'DELETE /dolphinscheduler/projects/10001/workflow-definition/20001',
      'DELETE /dolphinscheduler/projects/10001',
    ]
    let cursor = 0
    for (const expected of ordered) {
      const found = paths.indexOf(expected, cursor)
      expect(found, `missing ${expected} after index ${cursor}; got ${paths.join(' | ')}`).toBeGreaterThanOrEqual(0)
      cursor = found + 1
    }

    // Every authenticated call carried the literal token header (or session cookie).
    for (const entry of recorded) {
      if (entry.path === '/dolphinscheduler/login') continue
      expect(entry.token === TOKEN || entry.cookie === 'sessionId=sess-1', `${entry.path} lost auth`).toBe(true)
    }
    // Creates answer 201 per the source @ResponseStatus(CREATED).
    const definitionCreate = recorded.find(entry => entry.method === 'POST' && entry.path.endsWith('/workflow-definition'))
    expect(definitionCreate?.status).toBe(201)
    const scheduleCreate = recorded.find(entry => entry.method === 'POST' && entry.path.endsWith('/schedules'))
    expect(scheduleCreate?.status).toBe(201)
    // No 401/404 anywhere in the happy chain.
    expect(recorded.filter(entry => entry.status === 401 || entry.status === 404)).toEqual([])
  }, 30_000)

  it('sends complement as execType=COMPLEMENT_DATA with a date-range scheduleTime', async () => {
    const { port, recorded } = await mock()
    const workflow = bashBlocks(`${SKILL_DIR}references/workflow-ops.md`)
    const script = [
      'set -e',
      'PROJECT_CODE=10001',
      'WORKFLOW_DEFINITION_CODE=20001',
      workflow[5]!,
    ].join('\n')
    await runBash(script, port)
    const start = recorded.find(entry => entry.path.endsWith('/start-workflow-instance'))
    expect(start?.body.execType).toBe('COMPLEMENT_DATA')
    expect(start?.body.scheduleTime).toBe('{"complementStartDate":"2026-12-01 00:00:00","complementEndDate":"2026-12-04 00:00:00"}')
    expect(start?.body.runMode).toBe('RUN_MODE_SERIAL')
    expect(start?.body.expectedParallelismNumber).toBe('1')
    expect(start?.status).toBe(200)
  }, 15_000)

  it('queries the log with taskInstanceId, skipLineNum and limit', async () => {
    const { port, recorded } = await mock()
    const instance = bashBlocks(`${SKILL_DIR}references/instance-ops.md`)
    const script = ['set -e', 'PROJECT_CODE=10001', 'WORKFLOW_INSTANCE_ID=10', 'TASK_INSTANCE_ID=11', instance[2]!].join('\n')
    const stdout = await runBash(script, port)
    expect(stdout).toContain('hello-from-ds-skill')
    const log = recorded.find(entry => entry.path === '/dolphinscheduler/log/detail')
    expect(log?.query).toMatchObject({ taskInstanceId: '11', skipLineNum: '0', limit: '1000' })
  }, 15_000)

  it('rejects a request without the literal token header with 401', async () => {
    const { port } = await mock()
    const stdout = await runBash(
      `curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${port}/dolphinscheduler/projects?pageNo=1&pageSize=10"`,
      port)
    expect(stdout).toBe('401')
  }, 15_000)
})

describe('version probe routing branch', () => {
  const probe = bashBlocks(`${SKILL_DIR}SKILL.md`)
  it('ships exactly one probe block in the thin main file', () => {
    expect(probe).toHaveLength(1)
    expect(probe[0]).toContain('workflow-instances')
    expect(probe[0]).toContain('process-instances')
  })

  it('routes v33 when workflow-instances answers 200', async () => {
    const { port } = await mock('v33')
    expect((await runBash(probe[0]!, port)).trim()).toBe('v33')
  }, 15_000)

  it('routes v2 when workflow-* 404s and process-instances answers 200', async () => {
    const { port } = await mock('v2')
    expect((await runBash(probe[0]!, port)).trim()).toBe('v2')
  }, 15_000)

  it('routes unknown when the token is rejected', async () => {
    const { port } = await mock('v33')
    const stdout = await runBash(probe[0]!, port, { DS_TOKEN: 'wrong-token' })
    expect(stdout.trim()).toBe('unknown')
  }, 15_000)
})
