// 诊断并修复 Playwright 的解析问题。
//
// 两种症状，原因完全不同：
//
//   A) 链接悬空 —— node_modules/playwright 指向的版本目录被删了
//      （发行版/宿主升级后常见）。`ls` 能看到名字，解析却失败。
//   B) 链接正常但仍 ERR_MODULE_NOT_FOUND —— 多半是**从别处调用脚本**：
//      bare `import('playwright')` 按**脚本自身所在目录**解析，不是 cwd。
//      从技能目录里跑、项目在别处时，就会假性失败。
//
// 所以本脚本一律用 createRequire(cwd) 解析，判定"项目里能不能用"，
// 而不是"这个脚本文件旁边有没有"。
//
// 用法：
//   node playwright-doctor.mjs            # 只诊断
//   node playwright-doctor.mjs --fix      # 重新链接到找到的安装位置
//   node playwright-doctor.mjs --root <dir> [--fix]

import { createRequire } from 'node:module';
import { existsSync, readdirSync, realpathSync, symlinkSync, unlinkSync, lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const FIX = args.includes('--fix');
const rootArg = args.includes('--root') ? args[args.indexOf('--root') + 1] : null;
const cwd = process.cwd();

const log = (...a) => console.log(...a);

/** 以 cwd 为基准解析 playwright —— 这才是"项目里能不能用"的真判据。 */
function tryImport(fromDir) {
  const req = createRequire(join(fromDir, '__resolve_probe__.js'));
  try {
    const entry = req.resolve('playwright');
    return { ok: true, entry };
  } catch (e) {
    return { ok: false, code: e.code || String(e.message).slice(0, 60) };
  }
}

const isSymlink = (p) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };
const realpathSafe = (p) => { try { return realpathSync(p); } catch { return null; } };

function inspect(p) {
  if (!existsSync(p) && !isSymlink(p)) return { exists: false };
  const link = isSymlink(p);
  const target = link ? realpathSafe(p) : resolve(p);
  return { exists: true, isLink: link, target, broken: link && !target };
}

/** 在 root 下找 playwright 包目录。要能穿过 releases/<版本>/node_modules/.pnpm 这类层级。 */
function findPlaywright(root, maxDepth = 7) {
  const hits = [];
  const seen = new Set();
  const walk = (dir, depth) => {
    if (depth > maxDepth || hits.length > 8 || seen.has(dir)) return;
    seen.add(dir);
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = join(dir, e.name);
      // 候选包目录：playwright 本身，或 .pnpm 里的 playwright@x.y.z/node_modules/playwright
      for (const cand of [full, join(full, 'node_modules', 'playwright')]) {
        const pj = join(cand, 'package.json');
        if (!existsSync(pj)) continue;
        try {
          const j = JSON.parse(readFileSync(pj, 'utf8'));
          if (j.name === 'playwright') { hits.push(cand); }
        } catch {}
      }
      // 只往下走"容器型"目录，避免全盘扫描
      const descend = depth < 2
        || /^node_modules$|^\.pnpm$|^releases$|^plus-|^playwright|^v\d/.test(e.name);
      if (descend) walk(full, depth + 1);
    }
  };
  walk(root, 0);
  return hits;
}

log('cwd:', cwd);
const before = tryImport(cwd);
log('从 cwd 解析 playwright:', before.ok ? `OK → ${before.entry}` : `FAIL (${before.code})`);

const localPw = join(cwd, 'node_modules', 'playwright');
const info = inspect(localPw);
log('node_modules/playwright:', JSON.stringify(info));
if (info.broken) log('  → 断链：目标已删除，这是失败原因。');
else if (info.exists && !before.ok) log('  → 链接完好但解析失败，见文首症状 B（脚本位置 vs cwd）。');

if (before.ok) { log('\n无需修复。'); process.exit(0); }

const searchRoots = rootArg
  ? [rootArg]
  : [cwd, '/root/.dsh/releases/plus', '/root/.dsh/releases', '/usr/local/lib/node_modules', '/usr/lib/node_modules'];

let candidates = [];
for (const r of searchRoots) {
  if (!existsSync(r)) continue;
  const found = findPlaywright(r);
  if (found.length) { candidates = found; log(`\n在 ${r} 找到:`); found.slice(0, 6).forEach(f => log('  ', f)); break; }
}

if (!candidates.length) {
  log('\n未找到 playwright 安装。请先安装：npm i -D playwright');
  process.exit(1);
}

if (!FIX) { log('\n（加 --fix 重新链接到上面第一个候选）'); process.exit(0); }

const target = candidates[0];
const core = join(target, '..', 'playwright-core');
const coreOk = existsSync(join(core, 'package.json'));

const ensure = (name, dest) => {
  const p = join(cwd, 'node_modules', name);
  try { if (isSymlink(p) || existsSync(p)) unlinkSync(p); } catch {}
  try { symlinkSync(dest, p, 'dir'); log(`linked ${name} -> ${dest}`); }
  catch (e) { log(`link ${name} 失败: ${e.message}`); }
};

ensure('playwright', target);
if (coreOk) ensure('playwright-core', core);

const after = tryImport(cwd);
log('\n修复后:', after.ok ? `OK → ${after.entry}` : `仍失败 (${after.code})`);
process.exit(after.ok ? 0 : 1);