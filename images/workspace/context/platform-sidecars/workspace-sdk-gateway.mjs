/**
 * Workspace HTTP gateway: the only network hop between the portal's `/dsh/` proxy and
 * the loopback DSH WebServer.
 *
 * The caller is already authenticated by DataOps and presents the workspace owner's
 * token. This process only adapts two things DSH insists on: the loopback Host/Origin
 * authority and the `dsh-auth-*` cookie minted from the launch token in web.log. It is a
 * byte-stream proxy, not an HTTP state machine: request and response bodies are piped and
 * WebSocket upgrades are relayed over a raw TCP socket.
 */
import { timingSafeEqual } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { connect as netConnect } from 'node:net';

const DSH_HOST = process.env.DATAOPS_DSH_HOST ?? '127.0.0.1';
const DSH_PORT = Number(process.env.DATAOPS_DSH_PORT ?? '3080');
const PORT = Number(process.env.DATAOPS_WORKSPACE_SDK_PORT ?? '43118');
const HOST = process.env.DATAOPS_WORKSPACE_SDK_HOST ?? '0.0.0.0';
const USER_ID = String(process.env.DATAOPS_AI_WORKSPACE_USER_ID ?? '').trim();
const OWNER_TOKEN_FILE = String(process.env.DATAOPS_AI_WORKSPACE_INTERNAL_TOKEN_FILE ?? '').trim();
const OWNER_TOKEN = OWNER_TOKEN_FILE ? readFileSync(OWNER_TOKEN_FILE, 'utf8').trim() : '';
const DSH_HOME = String(process.env.DATAOPS_DSH_HOME ?? '/workspace/.dataops/dsh').trim();
const DSH_LOG_PATH = DSH_HOME + '/logs/web.log';
const DSH_AUTHORITY = '127.0.0.1:' + String(DSH_PORT);
const DSH_ORIGIN = 'http://' + DSH_AUTHORITY;
const INTERNAL_TOKEN_HEADER = 'x-dataops-workspace-internal-token';
const INTERNAL_BEARER_HEADER = 'x-dataops-bearer';

const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);
const DROP_RESPONSE = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'set-cookie',
]);

let launchTokenCache;
let browserSession;

/** Read the launch token only when web.log changes; the file grows on every DSH restart. */
function readLaunchToken() {
  let stat;
  try {
    stat = statSync(DSH_LOG_PATH);
  } catch (error) {
    console.error('[workspace-sdk] DSH log unreadable: ' + error.message);
    return undefined;
  }
  if (launchTokenCache !== undefined
    && launchTokenCache.mtimeMs === stat.mtimeMs
    && launchTokenCache.size === stat.size) {
    return launchTokenCache.token;
  }
  let text;
  try {
    text = readFileSync(DSH_LOG_PATH, 'utf8');
  } catch (error) {
    console.error('[workspace-sdk] DSH log unreadable: ' + error.message);
    return undefined;
  }
  const matches = [...text.matchAll(/dsh web: http[^\s]*[?&]token=([A-Za-z0-9_-]+)/gu)];
  const token = matches.length === 0 ? undefined : matches[matches.length - 1][1];
  launchTokenCache = { mtimeMs: stat.mtimeMs, size: stat.size, token };
  return token;
}

/** Exchange the launch token for DSH's browser cookie, once per DSH process. */
function exchangeBrowserSession(launchToken) {
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      host: DSH_HOST, port: DSH_PORT, method: 'GET',
      path: '/?token=' + encodeURIComponent(launchToken),
      headers: { host: DSH_AUTHORITY, connection: 'close' },
    }, (response) => {
      response.resume();
      response.on('end', () => resolve(response.headers['set-cookie'] ?? []));
    });
    request.on('error', reject);
    request.end();
  });
}

/** The `dsh-auth-*` cookie for the current DSH process, or undefined while it boots. */
async function browserCookie() {
  const launchToken = readLaunchToken();
  if (launchToken === undefined) return undefined;
  if (browserSession !== undefined && browserSession.token === launchToken) {
    return browserSession.cookie;
  }
  const cookies = await exchangeBrowserSession(launchToken);
  for (const raw of Array.isArray(cookies) ? cookies : [cookies]) {
    const pair = String(raw).split(';')[0].trim();
    if (pair.startsWith('dsh-auth-')) {
      browserSession = { token: launchToken, cookie: pair };
      return pair;
    }
  }
  return undefined;
}

/** True when the caller presented this workspace owner's token. */
function authorized(header) {
  if (USER_ID === '' || OWNER_TOKEN === '') return false;
  const provided = String(header ?? '').trim();
  if (provided === '') return false;
  const expected = Buffer.from(OWNER_TOKEN, 'utf8');
  const actual = Buffer.from(provided, 'utf8');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function sendJson(response, status, body) {
  const payload = Buffer.from(JSON.stringify(body), 'utf8');
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(payload.length),
  });
  response.end(payload);
}

function sendError(response, status, code, message) {
  sendJson(response, status, { ok: false, code, message });
}

function browserAuthority(headers) {
  const host = headers['x-forwarded-host'] || headers.host || DSH_AUTHORITY;
  const proto = headers['x-forwarded-proto'] || 'http';
  return { host: String(host), proto: String(proto).split(',')[0].trim() || 'http' };
}

/** Request headers for DSH: keep business headers, drop internal and hop-by-hop ones. */
function upstreamRequestHeaders(source, cookie, bearer) {
  const headers = {};
  const browser = browserAuthority(source);
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (HOP_BY_HOP.has(name) || name === INTERNAL_TOKEN_HEADER || name === INTERNAL_BEARER_HEADER) continue;
    headers[name] = value;
  }
  headers.host = DSH_AUTHORITY;
  headers.origin = DSH_ORIGIN;
  // The plugin resolves webBaseUrl from these headers; keep the browser's origin instead
  // of the loopback authority the gateway uses for DSH.
  headers['x-forwarded-host'] = browser.host;
  headers['x-forwarded-proto'] = browser.proto;
  if (cookie !== undefined) headers.cookie = cookie;
  else delete headers.cookie;
  if (bearer !== undefined) headers.authorization = bearer;
  else delete headers.authorization;
  return headers;
}

/** Response headers: drop hop-by-hop and DSH's own Set-Cookie; make loopback redirects relative. */
function downstreamResponseHeaders(source) {
  const headers = {};
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined || DROP_RESPONSE.has(name)) continue;
    headers[name] = value;
  }
  if (typeof headers.location === 'string') {
    try {
      const url = new URL(headers.location, DSH_ORIGIN);
      if (url.hostname === '127.0.0.1' && url.port === String(DSH_PORT)) {
        headers.location = url.pathname + url.search + url.hash;
      }
    } catch {
      // Leave malformed or non-loopback Location untouched.
    }
  }
  return headers;
}

/** WebSocket handshake headers: the raw relay keeps the upgrade and subprotocol fields. */
function upstreamUpgradeHeaders(source, cookie, bearer) {
  const headers = upstreamRequestHeaders(source, cookie, bearer);
  headers.connection = 'Upgrade';
  headers.upgrade = 'websocket';
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (name.startsWith('sec-websocket-')) headers[name] = value;
  }
  return headers;
}

/** The portal mounts this gateway under /dsh; DSH itself serves from the root. */
function upstreamPath(url) {
  const path = url ?? '/'
  if (path === '/dsh') return '/'
  return path.startsWith('/dsh/') ? path.slice(4) : path
}

async function proxyHttp(request, response) {
  const cookie = await browserCookie();
  const bearer = request.headers[INTERNAL_BEARER_HEADER];
  const headers = upstreamRequestHeaders(request.headers, cookie, bearer);
  const upstream = httpRequest({
    host: DSH_HOST, port: DSH_PORT, method: request.method, path: upstreamPath(request.url), headers,
  }, (answer) => {
    response.writeHead(answer.statusCode ?? 502, downstreamResponseHeaders(answer.headers));
    answer.pipe(response);
  });
  upstream.on('error', (error) => {
    if (!response.headersSent) {
      sendError(response, 502, 'DSH_UNREACHABLE', error.message);
    } else if (!response.destroyed) {
      response.destroy(error);
    }
  });
  request.once('aborted', () => upstream.destroy());
  request.pipe(upstream);
}

async function proxyUpgrade(request, socket, head) {
  const cookie = await browserCookie();
  const bearer = request.headers[INTERNAL_BEARER_HEADER];
  const headers = upstreamUpgradeHeaders(request.headers, cookie, bearer);
  const upstream = netConnect({ host: DSH_HOST, port: DSH_PORT }, () => {
    const lines = [`${request.method ?? 'GET'} ${upstreamPath(request.url)} HTTP/1.1`];
    for (const [name, value] of Object.entries(headers)) {
      if (Array.isArray(value)) {
        for (const item of value) lines.push(`${name}: ${item}`);
      } else {
        lines.push(`${name}: ${value}`);
      }
    }
    upstream.write(lines.join('\r\n') + '\r\n\r\n');
    if (head.length > 0) upstream.write(head);
    socket.pipe(upstream);
    upstream.pipe(socket);
  });
  const destroyBoth = () => {
    if (!socket.destroyed) socket.destroy();
    if (!upstream.destroyed) upstream.destroy();
  };
  upstream.on('error', destroyBoth);
  upstream.on('close', destroyBoth);
  socket.on('error', destroyBoth);
  socket.on('close', destroyBoth);
}

const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/health') {
    sendJson(response, 200, { ok: true, status: 'ready', userId: USER_ID });
    return;
  }
  if (!authorized(request.headers[INTERNAL_TOKEN_HEADER])) {
    sendError(response, 401, 'UNAUTHORIZED', 'missing or invalid workspace token');
    return;
  }
  void proxyHttp(request, response).catch((error) => {
    if (!response.headersSent) sendError(response, 502, 'DSH_UNREACHABLE', String(error.message));
    else if (!response.destroyed) response.destroy(error);
  });
});

server.on('upgrade', (request, socket, head) => {
  if (!authorized(request.headers[INTERNAL_TOKEN_HEADER])) {
    socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  void proxyUpgrade(request, socket, head).catch(() => {
    if (!socket.destroyed) socket.destroy();
  });
});

server.on('error', (error) => {
  console.error('[workspace-sdk] listener failed: ' + error.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log('[workspace-sdk] listening on ' + HOST + ':' + String(PORT) + ' for workspace owner ' + USER_ID);
});