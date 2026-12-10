// Keyless mock LLM for the bridge acceptance: DeepSeek Messages API
// (POST {base}/v1/messages, Anthropic-style SSE). Scripted by the last user
// message: "FAIL" → HTTP 500 (turn-failed); "APPROVE" → a bash tool_use block
// (approval-needed, then allow → turn-done); a tool_result in the history →
// final text (turn-done); otherwise plain text.
// Usage: node tests/fixtures/mobile-p1-mock-llm.mjs <port>
import { createServer } from 'node:http'

const port = Number(process.argv[2] ?? 3999)

// The adapter merges injected system-reminders into the first user message's
// content array AFTER the typed prompt; the script keys off the FIRST text
// part only (the typed prompt), never the reminder text.
function firstUserText(messages) {
  const message = messages.find(m => m.role === 'user')
  if (!message) return ''
  if (typeof message.content === 'string') return message.content
  if (Array.isArray(message.content)) {
    const part = message.content.find(p => p.type === 'text')
    return part?.text ?? ''
  }
  return ''
}

function toolResultCount(messages) {
  return messages.filter(message => Array.isArray(message.content) && message.content.some(part => part.type === 'tool_result')).length
}

function sse(res, events) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  for (const event of events) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
  res.end()
}

const messageStart = {
  type: 'message_start',
  message: { id: 'msg_mock', type: 'message', role: 'assistant', model: 'deepseek-chat', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } },
}
const blockStart = index => ({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } })
const textDelta = (index, text) => ({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } })
const blockStop = index => ({ type: 'content_block_stop', index })
const messageDelta = stopReason => ({ type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 8 } })
const messageStop = { type: 'message_stop' }

function textEvents(text) {
  return [messageStart, blockStart(0), textDelta(0, text), blockStop(0), messageDelta('end_turn'), messageStop]
}

function toolEvents() {
  return [
    messageStart,
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_mock_1', name: 'bash', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"command":"touch /root/mobile-p1-approval-probe","description":"Mobile P1 acceptance approval probe"}' } },
    blockStop(0),
    messageDelta('tool_use'),
    messageStop,
  ]
}

// The retry carries sandbox_permissions + justification: the bash tool resolves
// the escalation through ctx.approval.request BEFORE executing → approval card.
function escalationToolEvents() {
  return [
    messageStart,
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_mock_2', name: 'bash', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"command":"touch /root/mobile-p1-approval-probe","description":"Mobile P1 acceptance approval probe","sandbox_permissions":"danger-full-access","justification":"Mobile P1 acceptance approval probe"}' } },
    blockStop(0),
    messageDelta('tool_use'),
    messageStop,
  ]
}

createServer((req, res) => {
  if (req.method !== 'POST' || !req.url.includes('/messages')) {
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: `mock: no route ${req.method} ${req.url}` } }))
    return
  }
  const chunks = []
  req.on('data', chunk => chunks.push(chunk))
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const messages = body.messages ?? []
    const text = firstUserText(messages)
    if (/FAIL/iu.test(text)) {
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'mock upstream failure' } }))
      return
    }
    // workspace-write 自动批准 workspace/临时目录内操作；workspace 外写首次被沙箱拒，
    // 带 sandbox_permissions 的重试经审批通道触发审批卡片。
    if (/APPROVE/iu.test(text)) {
      const results = toolResultCount(messages)
      if (results === 0) { sse(res, toolEvents()); return }
      if (results === 1) { sse(res, escalationToolEvents()); return }
    }
    sse(res, textEvents('移动 P1 验收完成。'))
  })
}).listen(port, '127.0.0.1', () => {
  console.log(`[mobile-p1-mock-llm] listening on 127.0.0.1:${port} (Messages API)`)
})
