// 最小 CDP 客户端：列页面、执行 JS、真实鼠标点击。
//
// 为什么不用 Playwright 的 connectOverCDP：
// 浏览器进程多时它会在 "ws connected" 之后卡在浏览器级握手直到超时，
// 而页面级 WebSocket 一直可用。本模块只做页面级操作，没有那段握手。
//
// 连接地址优先级：$CDP_BASE > http://127.0.0.1:9333
// WSL 访问 Windows 上的 Chrome 时，通常需要先起 win-relay.ps1，
// 然后把 CDP_BASE 指到 http://<windows-host-ip>:9334 。

const BASE = (process.env.CDP_BASE || 'http://127.0.0.1:9333').replace(/\/+$/, '');

const openWs = (url, timeoutMs = 15000) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const t = setTimeout(() => reject(new Error(`ws open timeout: ${url.slice(0, 80)}`)), timeoutMs);
    ws.addEventListener('open', () => { clearTimeout(t); resolve(ws); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(t); reject(new Error('ws error')); }, { once: true });
  });

const rpc = (ws, method, params, timeoutMs = 30000) =>
  new Promise((resolve, reject) => {
    const id = rpc._id = (rpc._id || 0) + 1;
    const t = setTimeout(() => { ws.removeEventListener('message', onMsg); reject(new Error(`${method} timeout`)); }, timeoutMs);
    const onMsg = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.id !== id) return;
      clearTimeout(t);
      ws.removeEventListener('message', onMsg);
      resolve(m);
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id, method, params }));
  });

export async function listPages() {
  const r = await fetch(`${BASE}/json/list`);
  const all = await r.json();
  return all.filter(t => t.type === 'page');
}

export async function findPage(match) {
  const pages = await listPages();
  if (typeof match === 'function') return pages.find(p => match(p.url));
  if (match instanceof RegExp) return pages.find(p => match.test(p.url));
  return pages.find(p => p.url.includes(match));
}

/** 在指定页面求值。expression 内可用 await。 */
export async function evalInPage(wsUrl, expression, { timeout = 60000 } = {}) {
  const ws = await openWs(wsUrl);
  try {
    const msg = await rpc(ws, 'Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true, userGesture: true, timeout,
    }, timeout + 5000);
    if (msg.error) throw new Error(JSON.stringify(msg.error).slice(0, 200));
    const r = msg.result;
    if (r?.exceptionDetails) throw new Error('page exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
    return r?.result?.value;
  } finally {
    ws.close();
  }
}

/**
 * 真实鼠标点击（CDP Input 域）。
 * 对 Vue/React 绑定的处理器有效；合成事件常常无效，或者更糟——
 * 只把 DOM 的 checked 改掉而应用状态没变。
 */
export async function clickAt(wsUrl, x, y, { button = 'left', clickCount = 1 } = {}) {
  const ws = await openWs(wsUrl);
  try {
    await rpc(ws, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await rpc(ws, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount });
    await rpc(ws, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount });
  } finally {
    ws.close();
  }
}

/** 便捷：按 URL 片段找页面并求值。 */
export async function run(match, expression, opts) {
  const page = await findPage(match);
  if (!page) throw new Error(`no page matching ${match}`);
  return evalInPage(page.webSocketDebuggerUrl, expression, opts);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , match, ...rest] = process.argv;
  if (!match) {
    console.error('usage: node cdp-lite.mjs <pageUrlSubstring> "<js expression>"');
    console.error('       CDP_BASE 可覆盖默认 http://127.0.0.1:9333');
    process.exit(2);
  }
  try {
    const out = await run(match, rest.join(' '));
    console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 1));
  } catch (e) {
    console.error('ERROR:', e.message);
    process.exit(1);
  }
}