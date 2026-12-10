/**
 * 验证 3080 的客户端是否真的能启动。
 *
 * 关键点：HTTP 200 只说明服务在跑；页面能否启动取决于每个 client 模块
 * 能否被 import。上一个版本的重启脚本只探测 200，所以在 "Failed to load
 * plugins" 期间一直报「成功」。
 *
 * 做法：取首页的 __DSH_BOOT__ 清单，逐个抓取被标记 immediately 的入口模块，
 * 检查响应与内容。
 */
const base = process.argv[2] ?? 'http://localhost:3080/';
const authCookie = process.env.DSH_AUTH_COOKIE;
const authOptions = authCookie === undefined || authCookie === '' ? undefined : { headers: { cookie: authCookie } };

function extractBoot(html) {
  const s = html.indexOf('__DSH_BOOT__');
  if (s < 0) return undefined;
  const i = html.indexOf('{', s);
  let d = 0, e = -1, inStr = false, esc = false;
  for (let j = i; j < html.length; j++) {
    const ch = html[j];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') d++;
    else if (ch === '}') { d--; if (!d) { e = j + 1; break; } }
  }
  return JSON.parse(html.slice(i, e));
}

const problems = [];
const res = await fetch(base, authOptions);
const html = await res.text();
const boot = extractBoot(html);
if (boot === undefined) problems.push('首页没有 __DSH_BOOT__ 清单');

const entries = boot?.entries ?? [];
for (const entry of entries) {
  let body;
  try {
    const r = await fetch(new URL(entry.url, base), authOptions);
    body = await r.text();
    if (!r.ok) problems.push(entry.id + ': HTTP ' + r.status);
  } catch (error) {
    problems.push(entry.id + ': ' + String(error));
    continue;
  }
  if (body.length === 0) problems.push(entry.id + ': 空响应');
}

if (problems.length > 0) {
  console.log('CLIENT-VERIFY: FAILED (' + problems.length + ' 项)');
  for (const p of problems) console.log('  - ' + p);
  process.exit(1);
}
console.log('CLIENT-VERIFY: OK (' + entries.length + ' 个客户端模块全部可加载)');
