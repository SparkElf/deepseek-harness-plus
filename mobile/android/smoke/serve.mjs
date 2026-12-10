// 冒烟夹具服务端：serve index.html + 收集页面 POST /report 写盘后退出。
// 用法：node smoke/serve.mjs [reportPath]；模拟器经 http://10.0.2.2:8899/ 访问。
import { createServer } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const dir = path.dirname(fileURLToPath(import.meta.url))
const reportPath = process.argv[2] ?? path.join(dir, 'smoke-report.json')

const server = createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/report') {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      writeFileSync(reportPath, body + '\n')
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
      console.log('report written to ' + reportPath)
      setTimeout(() => process.exit(0), 100)
    })
    return
  }
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(readFileSync(path.join(dir, 'index.html')))
    return
  }
  res.writeHead(404, { 'content-type': 'text/plain' })
  res.end('not found')
})

server.listen(8899, '127.0.0.1', () => console.log('smoke server on http://127.0.0.1:8899/'))
setTimeout(() => { console.error('no report within 180s'); process.exit(1) }, 180_000)
