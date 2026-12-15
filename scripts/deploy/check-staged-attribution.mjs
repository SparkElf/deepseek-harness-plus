#!/usr/bin/env node
/**
 * staged 归属机械核对（治理 F①）：lead 集成/合 PR 前把 staged 清单对照在途批路径台账，
 * 命中他批在途路径即拒绝并提示报 lead 协调（AGENTS「并行施工单链协调」「提交只显式路径」）。
 * 不建新 hook 系统：lead 合序例行运行本核对，台账由 lead 维护。
 *
 * 用法：
 *   node scripts/deploy/check-staged-attribution.mjs --batch <集成批名> [--ledger <tsv>] [--repo <dir>] [--json]
 *   node scripts/deploy/check-staged-attribution.mjs --files-from <清单文件> [--batch <批名>] ...
 *
 *   --batch      本次集成所属批名；省略时任何台账命中都视为他批（保守拒绝）
 *   --ledger     在途批路径台账，默认 /root/.dsh/evidence/governance-ledger/inflight-paths.tsv
 *                行格式：批名<TAB>路径前缀（仓库相对；# 注释与空行跳过）
 *   --repo       git 仓库目录，默认当前目录（staged 模式跑 git diff --cached --name-only -z）
 *   --files-from 改读文件清单（每行一个仓库相对路径；供 PR changed-files 核对）
 *   --json       机器可读输出
 *
 * 前缀按目录或精确文件匹配：path === prefix 或 path 以 prefix + '/' 开头即命中。
 * 退出码：0 无他批命中；1 命中他批在途路径（不碰不提交）；2 台账/输入不可用（核对无效，须先修台账）。
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const DEFAULT_LEDGER = '/root/.dsh/evidence/governance-ledger/inflight-paths.tsv'

/** 归一仓库相对路径：反斜杠→'/'，去首尾空白与尾部 '/'。 */
function normalizePath(value) {
  return String(value).trim().replaceAll('\\', '/').replace(/\/+$/, '')
}

/**
 * 解析在途批路径台账。
 * @param {string} text TSV 全文
 * @returns {{batch: string, prefix: string}[]} 归属行（同批同前缀去重）
 * @throws 行格式非法（列数≠2、空前缀、绝对路径、含 '..' 段）时抛错；核对不得静默放行坏台账。
 */
export function parseLedger(text) {
  const rows = []
  const seen = new Set()
  const lines = String(text).split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (line === '' || line.startsWith('#')) continue
    const fields = line.split('\t')
    if (fields.length !== 2) throw new Error(`台账第 ${i + 1} 行须为「批名<TAB>路径前缀」两列：${line}`)
    const batch = fields[0].trim()
    const prefix = normalizePath(fields[1])
    if (batch === '') throw new Error(`台账第 ${i + 1} 行批名为空`)
    if (prefix === '') throw new Error(`台账第 ${i + 1} 行路径前缀为空`)
    if (prefix.startsWith('/') || /^[A-Za-z]:/.test(prefix)) throw new Error(`台账第 ${i + 1} 行前缀须仓库相对：${prefix}`)
    if (prefix.split('/').includes('..')) throw new Error(`台账第 ${i + 1} 行前缀含 '..' 段：${prefix}`)
    const key = `${batch}\t${prefix}`
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({ batch, prefix })
  }
  return rows
}

/**
 * 把路径清单按台账分类。一个路径可命中多批（前缀重叠）；命中含他批即归 foreign。
 * @param {string[]} paths 仓库相对路径
 * @param {{batch: string, prefix: string}[]} rows parseLedger 输出
 * @param {string|null} batch 本次集成批名；null/空＝任何命中都视为他批
 * @returns {{foreign: {path: string, batch: string, prefix: string}[], own: {path: string, batch: string, prefix: string}[], unowned: string[]}}
 */
export function classifyPaths(paths, rows, batch) {
  const foreign = []
  const own = []
  const unowned = []
  const integrating = batch ? String(batch).trim() : ''
  for (const raw of paths) {
    const path = normalizePath(raw)
    if (path === '') continue
    const hits = rows.filter(row => path === row.prefix || path.startsWith(`${row.prefix}/`))
    if (hits.length === 0) {
      unowned.push(path)
      continue
    }
    const foreignHits = hits.filter(hit => hit.batch !== integrating)
    if (foreignHits.length > 0) {
      for (const hit of foreignHits) foreign.push({ path, batch: hit.batch, prefix: hit.prefix })
    } else {
      for (const hit of hits) own.push({ path, batch: hit.batch, prefix: hit.prefix })
    }
  }
  return { foreign, own, unowned }
}

/** 读取核对输入：--files-from 清单或 git staged 清单（-z NUL 分隔，免 core.quotePath 转义）。 */
function readPaths(argv) {
  const filesFromIndex = argv.indexOf('--files-from')
  if (filesFromIndex !== -1) {
    const file = argv[filesFromIndex + 1]
    if (!file) fail('--files-from 缺文件参数')
    return readFileSync(file, 'utf8').split('\n')
  }
  const repoIndex = argv.indexOf('--repo')
  const repo = repoIndex !== -1 ? argv[repoIndex + 1] : process.cwd()
  const result = spawnSync('git', ['-C', repo, 'diff', '--cached', '--name-only', '-z'], { encoding: 'utf8' })
  if (result.status !== 0) fail(`git diff --cached 失败（repo=${repo}）：${result.stderr || result.error?.message || ''}`)
  return result.stdout.split('\0')
}

function fail(message) {
  console.error(`[staged-attr] ${message}`)
  process.exit(2)
}

function main() {
  const argv = process.argv.slice(2)
  const json = argv.includes('--json')
  const batchIndex = argv.indexOf('--batch')
  const batch = batchIndex !== -1 ? argv[batchIndex + 1] : null
  if (batchIndex !== -1 && !batch) fail('--batch 缺批名参数')
  const ledgerIndex = argv.indexOf('--ledger')
  const ledgerPath = ledgerIndex !== -1 ? argv[ledgerIndex + 1] : DEFAULT_LEDGER
  if (ledgerIndex !== -1 && !ledgerPath) fail('--ledger 缺路径参数')

  let text
  try {
    text = readFileSync(ledgerPath, 'utf8')
  } catch (error) {
    fail(`台账不可读：${ledgerPath}（${error.message}）；lead 须先建立在途批路径台账`)
  }
  let rows
  try {
    rows = parseLedger(text)
  } catch (error) {
    fail(error.message)
  }
  if (rows.length === 0) fail(`台账无归属行，核对无效（空台账＝放行一切）；lead 须先登记在途批路径：${ledgerPath}`)

  const paths = readPaths(argv)
  const { foreign, own, unowned } = classifyPaths(paths, rows, batch)

  if (json) {
    console.log(JSON.stringify({ ok: foreign.length === 0, batch: batch ?? null, ledger: ledgerPath, foreign, own, unowned }, null, 2))
    process.exit(foreign.length > 0 ? 1 : 0)
  }
  if (foreign.length > 0) {
    console.error(`[staged-attr] 拒绝提交：${foreign.length} 个 staged 路径命中他批在途面（不碰不提交，报 lead 协调）：`)
    for (const hit of foreign) console.error(`  ${hit.path}  ← 批 ${hit.batch}（前缀 ${hit.prefix}）`)
    console.error('[staged-attr] 处置：git restore --staged <path> 退出他批文件，或报 lead 统一合序；本批只提交自有路径。')
    process.exit(1)
  }
  console.log(`[staged-attr] PASS：staged ${own.length + unowned.length} 路径，本批命中 ${own.length}，无台账归属 ${unowned.length}，他批命中 0。`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
