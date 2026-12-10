// Host-side verifier under the shared :3091 harness: drive the workspace MCP server
// with curl-equivalent fetches using the harness cookie jar, then run the ego UI task.
// Boot, login, and screenshots stay owned by verify-kit; this file only speaks MCP.
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readTargetEnv } from '../scripts/deploy/verify-kit/boot-target.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..')
const target = readTargetEnv()
const evidence = '/root/.dsh/evidence/mcp-unified-impl-20261211'
const out = []
const log = (name, ok, detail) => { out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`) }

/** Read the harness cookie jar (Netscape format) into a Cookie header. */
function cookieHeader() {
  const lines = readFileSync(target.cookieFile, 'utf8').split('\n')
    .map(l => l.startsWith('#HttpOnly_') ? l.slice('#HttpOnly_'.length) : l)
    .filter(l => l.trim() !== '' && !l.startsWith('#'))
  return lines.map(l => l.split('\t')).filter(p => p.length >= 7).map(p => `${p[5]}=${p[6]}`).join('; ')
}

const cookie = cookieHeader()
// The carrier trusts the localhost authority (trusted-host); 127.0.0.1 is a different
// authority and the web admission refuses it.
const url = `http://localhost:${String(target.port)}/agent-tools-mcp`
const post = async (body, sessionId, extra = {}) => {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', cookie, ...extra }
  if (sessionId !== undefined) headers['mcp-session-id'] = sessionId
  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })
  const text = await response.text()
  const dataLine = text.split('\n').find(l => l.startsWith('data:'))
  let json
  try { json = dataLine ? JSON.parse(dataLine.slice(5).trim()) : JSON.parse(text) } catch { json = undefined }
  return { status: response.status, headers: response.headers, json, text }
}
const parseSse = async (r) => r

const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: { elicitation: {} }, clientInfo: { name: 'acceptance-3091', version: '0.0.1' } } }

// The web root answers before every plugin route registers; wait for the MCP route itself.
let r
for (let attempt = 0; attempt < 40; attempt += 1) {
  r = await post(INIT)
  if (r.status === 200) break
  await new Promise(resolvePromise => { setTimeout(resolvePromise, 1500) })
}

// initialize → session id
const session = r.headers.get('mcp-session-id')
log('initialize returns 200 + Mcp-Session-Id', r.status === 200 && typeof session === 'string' && session.length > 0, `status=${r.status}`)
log('initialize result serverInfo=dsh_agent_tools', r.json?.result?.serverInfo?.name === 'dsh_agent_tools', `name=${r.json?.result?.serverInfo?.name}`)
log('initialize advertises tools.listChanged', r.json?.result?.capabilities?.tools?.listChanged === true)

// tools/list = disclosure projection
r = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, session)
const tools = r.json?.result?.tools ?? []
log('tools/list returns the projection', r.status === 200 && Array.isArray(tools) && tools.length > 0, `count=${tools.length} names=${tools.slice(0, 6).map(t => t.name).join(',')}`)
const skillTool = tools.find(t => t.name === 'skill')
log('skill tool disclosed (entry)', skillTool !== undefined)

// masked/unknown tool hard call → unknown tool refusal before execution
r = await post({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'definitely_not_a_tool', arguments: {} } }, session)
log('unknown tool call refused isError', r.status === 200 && r.json?.result?.isError === true && JSON.stringify(r.json?.result?.content ?? []).includes('unknown tool'), `status=${r.status}`)

// visible tool with invalid arguments → executor validation refusal (execute path)
if (skillTool !== undefined) {
  r = await post({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'skill', arguments: {} } }, session)
  log('skill call without name refused by executor validation', r.status === 200 && r.json?.result?.isError === true, `status=${r.status}`)
}

// GET opens the standalone SSE notification stream
const getResponse = await fetch(url, { method: 'GET', headers: { accept: 'text/event-stream', cookie, 'mcp-session-id': session } })
const contentType = getResponse.headers.get('content-type') ?? ''
log('GET opens SSE notification stream', getResponse.status === 200 && contentType.includes('text/event-stream'), `status=${getResponse.status} type=${contentType}`)
await getResponse.body?.cancel().catch(() => undefined)

// session isolation: a foreign session id is refused
r = await post({ jsonrpc: '2.0', id: 5, method: 'tools/list' }, 'foreign-session-id')
log('foreign session id → 404', r.status === 404, `status=${r.status}`)

// DELETE terminates; the session id is gone afterwards
const del = await fetch(url, { method: 'DELETE', headers: { cookie, 'mcp-session-id': session } })
log('DELETE terminates the session', del.status === 200 || del.status === 204, `status=${del.status}`)
r = await post({ jsonrpc: '2.0', id: 6, method: 'tools/list' }, session)
log('terminated session id → 404', r.status === 404, `status=${r.status}`)

// no credential → web admission refuses
const anonymous = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(INIT) })
log('no credential → 401', anonymous.status === 401, `status=${anonymous.status}`)

writeFileSync(join(evidence, 'workspace-mcp-3091-verify.txt'), out.join('\n') + '\n')
console.log(out.join('\n'))
const protocolFailed = out.some(line => line.startsWith('FAIL'))

// UI acceptance through the kit (boot/login/shot owned by the kit).
const ego = spawn(process.execPath, [join(repo, 'scripts/deploy/verify-kit/run-ego.mjs'), '--task', join(repo, 'tests/mcp-unified-3091-task.mjs')], { stdio: 'inherit', env: process.env })
const egoCode = await new Promise(resolvePromise => { ego.on('exit', code => resolvePromise(code ?? 1)) })
console.log('EGO-TASK-EXIT:', egoCode)
process.exit(protocolFailed || egoCode !== 0 ? 1 : 0)