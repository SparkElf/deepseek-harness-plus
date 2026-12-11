#!/usr/bin/env node
/**
 * 客户端包重建 wrapper：强制官方构建 env + 清理陈旧产物 + 产物内容门。
 *
 * 背景（2026-12-05 品牌事故）：ui-brand-official 的 apply 以
 * `process.env.DSH_CLIENT_BUILD_PROFILE !== 'official'` 早退；裸 tsdown 重建会把
 * undefined bake 进 lib，官方品牌 slot 不注册，3080 回退「DSH 本地构建」。
 *
 * 陈旧产物根因：共享 tsdown 预设 clean:false（浏览器半区与独立发射的 Node 半区
 * 共用 lib/，clean:true 会连 tsc 产物 lib/types 一起删掉，自毁构建入口）。因此
 * 改名的 chunk、删除的 asset、上一次失败构建的残留不会被 tsdown 自动清除。本
 * wrapper 在重建前备份并清空 lib/ 下除 types/ 外的全部产物，再跑 tsc + tsdown，
 * 使每次重建都从干净输出开始。
 *
 * 产物内容门：按 package.json exports 声明的 lib/*.js 目标逐一断言「存在 + 非空
 * + node --check」，浏览器 client 产物额外断言官方 env 已 bake（无
 * process.env.DSH_CLIENT_BUILD_PROFILE 残留）。任一不满足即失败，禁止裸 tsdown。
 *
 * 用法：node scripts/rebuild-client.mjs <pkg-dir> [<pkg-dir> ...]
 *   pkg-dir 相对仓库根（如 packages/client/ui-brand-official）或绝对路径。
 * 退出码：0 全部成功；1 任一失败。备份路径打印到 stderr 供恢复。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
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

/** 收集 package.json exports 里声明的 lib/*.js 产物目标（相对包目录）。 */
function expectedLibArtifacts(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
  const targets = new Set()
  const walk = (value) => {
    if (typeof value === 'string') {
      if (value.startsWith('./lib/') && value.endsWith('.js')) targets.add(value.slice(2))
      return
    }
    if (value !== null && typeof value === 'object') for (const v of Object.values(value)) walk(v)
  }
  walk(manifest.exports)
  return { name: manifest.name, artifacts: [...targets].sort() }
}

/** 备份 lib/ 到临时目录，返回备份路径；lib 不存在时返回 undefined。 */
function backupLib(dir) {
  const libDir = path.join(dir, 'lib')
  if (!fs.existsSync(libDir)) return undefined
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-rebuild-client-'))
  fs.cpSync(libDir, path.join(backupDir, 'lib'), { recursive: true })
  return backupDir
}

/** 清空 lib/ 下除 types/（tsc 产物，tsdown 入口）外的全部陈旧输出。 */
function removeStaleOutputs(dir) {
  const libDir = path.join(dir, 'lib')
  if (!fs.existsSync(libDir)) return
  for (const entry of fs.readdirSync(libDir)) {
    if (entry === 'types') continue
    fs.rmSync(path.join(libDir, entry), { recursive: true, force: true })
  }
}

let failed = 0
const resolved = dirs.map(d => path.resolve(root, d))

// 先刷新 lib/types（tsdown 的构建入口），确保 bake 反映当前源码而非陈旧 tsc 产物。
const tsc = spawnSync('pnpm', ['exec', 'tsc-compat', '-b', ...resolved], { cwd: root, env, stdio: 'inherit' })
if (tsc.status !== 0) {
  console.error('[rebuild-client] FAIL tsc-compat -b（lib/types 刷新失败）')
  process.exit(1)
}

for (const dir of resolved) {
  const { name, artifacts } = expectedLibArtifacts(dir)
  if (artifacts.length === 0) {
    console.error(`[rebuild-client] FAIL ${name}: package.json exports 未声明任何 lib/*.js 产物目标`)
    failed++
    continue
  }
  const backupDir = backupLib(dir)
  removeStaleOutputs(dir)
  const build = spawnSync('npx', ['tsdown', '--config', 'tsdown.config.ts'], { cwd: dir, env, encoding: 'utf8', stdio: 'inherit' })
  if (build.status !== 0) {
    console.error(`[rebuild-client] FAIL build ${name}（备份在 ${backupDir ?? '无'}）`)
    failed++
    continue
  }
  let pkgFailed = false
  for (const rel of artifacts) {
    const f = path.join(dir, rel)
    if (!fs.existsSync(f) || fs.statSync(f).size === 0) {
      console.error(`[rebuild-client] FAIL ${name}: 产物缺失或为空 ${rel}`)
      pkgFailed = true
      continue
    }
    const check = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' })
    if (check.status !== 0) {
      console.error(`[rebuild-client] FAIL node --check ${name}/${rel}`)
      pkgFailed = true
      continue
    }
    if (path.basename(rel).includes('client') && /process\.env\.DSH_CLIENT_BUILD_PROFILE/.test(fs.readFileSync(f, 'utf8'))) {
      console.error(`[rebuild-client] FAIL ${name}: ${rel} 构建 env 未 bake（tsdown config 缺 define？）`)
      pkgFailed = true
    }
  }
  if (pkgFailed) {
    console.error(`[rebuild-client] FAIL ${name} 内容门未过（备份在 ${backupDir ?? '无'}）`)
    failed++
    continue
  }
  console.log(`[rebuild-client] OK ${name} (official env baked, ${artifacts.length} artifact(s) verified)`)
}
process.exit(failed === 0 ? 0 : 1)
