#!/usr/bin/env node
/**
 * 客户端包重建 wrapper：强制官方构建 env，防「裸 tsdown 丢 official 门控」事故。
 *
 * 背景（2026-12-05 品牌事故）：ui-brand-official 的 apply 以
 * `process.env.DSH_CLIENT_BUILD_PROFILE !== 'official'` 早退；裸 tsdown 重建会把
 * undefined bake 进 lib，官方品牌 slot 不注册，3080 回退「DSH 本地构建」。
 * 本 wrapper 统一注入官方 env + 版本/commit + 重建 + node --check，client 包重建
 * 一律走它，禁止裸 tsdown。
 *
 * 用法：node scripts/rebuild-client.mjs <pkg-dir> [<pkg-dir> ...]
 *   pkg-dir 相对仓库根（如 packages/client/ui-brand-official）或绝对路径。
 * 退出码：0 全部成功；1 任一失败。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dirs = process.argv.slice(2)
if (dirs.length === 0) {
  console.error('usage: node scripts/rebuild-client.mjs <pkg-dir> [...]')
  process.exit(1)
}
const git = spawnSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' })
const commit = (git.stdout ?? '').trim() || undefined
const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const env = {
  ...process.env,
  DSH_CLIENT_BUILD_PROFILE: 'official',
  DSH_CLIENT_TITLE: 'DeepSeek Harness',
  DSH_CLIENT_VERSION: process.env.DSH_CLIENT_VERSION ?? rootPkg.version,
  ...(commit ? { DSH_CLIENT_COMMIT_HASH: commit } : {}),
}
let failed = 0
for (const d of dirs) {
  const dir = path.resolve(root, d)
  const name = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name
  const build = spawnSync('npx', ['tsdown', '--config', 'tsdown.config.ts'], { cwd: dir, env, encoding: 'utf8', stdio: 'inherit' })
  if (build.status !== 0) { console.error(`[rebuild-client] FAIL build ${name}`); failed++; continue }
  for (const entry of ['lib/client.js', 'lib/index.js']) {
    const f = path.join(dir, entry)
    if (!fs.existsSync(f)) continue
    const check = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' })
    if (check.status !== 0) { console.error(`[rebuild-client] FAIL node --check ${name}/${entry}`); failed++; continue }
    const src = fs.readFileSync(f, 'utf8')
    if (entry === 'lib/client.js' && /process\.env\.DSH_CLIENT_BUILD_PROFILE/.test(src)) {
      console.error(`[rebuild-client] FAIL ${name}: 构建 env 未 bake（tsdown config 缺 define？）`)
      failed++
    }
  }
  console.log(`[rebuild-client] OK ${name} (official env baked)`)
}
process.exit(failed === 0 ? 0 : 1)
