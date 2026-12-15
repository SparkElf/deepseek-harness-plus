/** Keyless in-process mock for the DeepSeek Messages API, used by journey runs that need a live model turn. */
import { createServer } from 'node:http'

const messageStart = {
  type: 'message_start',
  message: {
    id: 'msg_journey_mock',
    type: 'message',
    role: 'assistant',
    model: 'deepseek-chat',
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 0 },
  },
}
const blockStart = (index) => ({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } })
const textDelta = (index, text) => ({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } })
const blockStop = (index) => ({ type: 'content_block_stop', index })
const messageDelta = (stopReason) => ({
  type: 'message_delta',
  delta: { stop_reason: stopReason, stop_sequence: null },
  usage: { output_tokens: 8 },
})
const messageStop = { type: 'message_stop' }

function sendText(res, text) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  const events = [
    messageStart,
    blockStart(0),
    textDelta(0, text),
    blockStop(0),
    messageDelta('end_turn'),
    messageStop,
  ]
  for (const event of events) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
  res.end()
}

/**
 * Start the mock Messages endpoint on an ephemeral loopback port.
 * @returns {Promise<{ port: number, close: () => Promise<void>, responses: string[] }>}
 */
export async function startJourneyMockLlm() {
  const responses = []
  const server = createServer((req, res) => {
    if (req.method !== 'POST' || !req.url?.includes('/messages')) {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: `mock: no route ${req.method} ${req.url}` } }))
      return
    }
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      let body = {}
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        body = {}
      }
      const messages = Array.isArray(body.messages) ? body.messages : []
      const userText = messages
        .filter((message) => message?.role === 'user')
        .map((message) => {
          if (typeof message.content === 'string') return message.content
          if (Array.isArray(message.content)) {
            return message.content.filter((part) => part?.type === 'text').map((part) => part.text).join(' ')
          }
          return ''
        })
        .join(' ')
      const reply = `mock-llm-ok: ${userText.slice(0, 80)}`
      responses.push(reply)
      sendText(res, reply)
    })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('journey-mock-llm: failed to bind an ephemeral port')
  return {
    port: address.port,
    responses,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    }),
  }
}
