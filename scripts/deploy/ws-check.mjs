import net from 'node:net';
import { createHash } from 'node:crypto';

const port = Number(process.argv[2] ?? 3080);
const hostHeader = process.env.DSH_TRUSTED_HOST ?? ('localhost:' + port);
const originHeader = process.env.DSH_TRUSTED_ORIGIN ?? ('http://' + hostHeader);
const key = createHash('sha1').update(String(Math.random())).digest('base64').slice(0, 22) + '==';
const headers = [
  'GET /api/remote.mux HTTP/1.1',
  'Host: ' + hostHeader,
  'Origin: ' + originHeader,
];
if (process.env.DSH_AUTH_COOKIE) headers.push('Cookie: ' + process.env.DSH_AUTH_COOKIE);
headers.push(
  'Upgrade: websocket',
  'Connection: Upgrade',
  'Sec-WebSocket-Key: ' + key,
  'Sec-WebSocket-Version: 13',
  '',
  '',
);
const req = headers.join('\r\n');
const sock = net.connect(port, '127.0.0.1');
let done = false;
let received = '';
const finish = (msg) => {
  if (done) return;
  done = true;
  console.log(msg);
  try { sock.destroy(); } catch (_error) { /* socket already closed */ }
};
sock.setTimeout(8000);
sock.on('connect', () => sock.write(req));
sock.on('data', (chunk) => {
  received += chunk.toString('latin1');
  const firstLine = received.split('\r\n', 1)[0] ?? '';
  if (firstLine.includes(' 101 ')) {
    finish('WebSocket 101 OK');
    return;
  }
  if (/^HTTP\/\S+\s+\d{3}\b/.test(firstLine) && received.includes('\r\n\r\n')) {
    finish('WebSocket rejected: ' + firstLine);
  }
});
sock.on('timeout', () => finish('TLS/TCP timeout'));
sock.on('error', (e) => finish('WebSocket ERR ' + e.code));
setTimeout(() => finish('WebSocket 无响应'), 10000);
