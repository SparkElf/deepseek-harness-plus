/** Test double for one Plus Web runtime: serves the recovery endpoint only in endpoint mode. */

import { appendFileSync } from 'node:fs'
import { createServer } from 'node:http'

const [port, mode, requestLog] = process.argv.slice(2)

function json(response, value) {
  response.writeHead(200, { 'content-type': 'application/json' })
  response.end(JSON.stringify(value))
}

const server = createServer((request, response) => {
  if (request.method === 'POST' && request.url === '/api/plus-supervisor/recovery') {
    // A profile without the Host recovery wrapper answers 404: the route is not registered.
    if (mode !== 'endpoint') {
      response.writeHead(404)
      response.end('not found')
      return
    }
    let body = ''
    request.on('data', chunk => { body += chunk })
    request.on('end', () => {
      const input = JSON.parse(body)
      appendFileSync(requestLog, JSON.stringify({ operation: input.operation }) + '\n')
      if (input.operation === 'capture') json(response, { sessionIds: ['session-1'] })
      else json(response, { recovered: input.sessionIds, failed: [] })
    })
    return
  }
  response.writeHead(200)
  response.end('ok')
})
server.listen(Number(port), '127.0.0.1')