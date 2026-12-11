// Acceptance relay: the real bridge server with a recording push provider.
// Captures every PushDeliveryRequest to the capture file so the ego task can
// assert the gateway payload is kind-only (zero session content).
// A control server on port+1 pauses/resumes the relay (acceptance offline
// simulation: CDP network emulation does not reach the Service Worker target).
// Usage: tsx tests/fixtures/mobile-p1-relay.mjs <port> <captureFile> <storeFile>
import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
import { createBridgeServer } from '../../downstream/packages/plugins/mobile-bridge-server/src/server.ts'
import { UserStore } from '../../downstream/packages/plugins/mobile-bridge-server/src/store.ts'

const port = Number(process.argv[2] ?? 8799)
const captureFile = process.argv[3] ?? '/tmp/mobile-p1-deliveries.json'
const storeFile = process.argv[4] ?? '/tmp/mobile-p1-relay-users.json'
const secret = 'acceptance-secret-at-least-16-chars'

const deliveries = []
const record = request => {
  deliveries.push({ ...request, at: Date.now() })
  writeFileSync(captureFile, JSON.stringify(deliveries, null, 2))
}
const provider = { deliver: async request => { record(request); return 'accepted' } }

const server = createBridgeServer(new UserStore(storeFile, secret), {
  pushProviders: { fcm: provider, apns: provider, 'push-kit': provider },
})
const sockets = new Set()
server.on('connection', socket => {
  sockets.add(socket)
  socket.on('close', () => sockets.delete(socket))
})
server.listen(port, '127.0.0.1', () => {
  console.log(`[mobile-p1-relay] listening on 127.0.0.1:${port}, capture=${captureFile}`)
})

createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*')
  if (req.url === '/pause') {
    server.close()
    for (const socket of sockets) socket.destroy()
    sockets.clear()
    res.end('paused')
    console.log('[mobile-p1-relay] paused')
    return
  }
  if (req.url === '/resume') {
    server.listen(port, '127.0.0.1')
    res.end('resumed')
    console.log('[mobile-p1-relay] resumed')
    return
  }
  res.writeHead(404)
  res.end()
}).listen(port + 1, '127.0.0.1', () => {
  console.log(`[mobile-p1-relay] control on 127.0.0.1:${port + 1} (/pause /resume)`)
})
