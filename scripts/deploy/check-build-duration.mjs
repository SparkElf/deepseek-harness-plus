#!/usr/bin/env node
/**
 * 构建时长台账预算校验（治理 G①③）：lead 检查点运行，把 build-durations.tsv 分段时长对照
 *  canonical 预算（personal-mirror≤1800s／team-image≤2700s 含 VM 编译），超预算段标红。
 *  OVER 行必须带归因（attribution），否则红牌待归因——超即停报 lead 派治理子代理，不等 1h。
 *
 * 用法：
 *   node scripts/deploy/check-build-duration.mjs [--ledger-dir <dir>] [--json]
 *   --ledger-dir  台账目录，默认 /root/.dsh/evidence/governance-ledger（读 build-durations.tsv）
 *
 * 台账行（8 列 TSV，# 注释/空行跳过）：
 *   recorded_at_utc  batch  kind  segment  seconds  budget_seconds  verdict  attribution
 *   kind ∈ personal-mirror|team-image；segment ∈ mirror-build|base-compile|install|profile|carry|
 *   publish-wave|heavy-wait|vm-crash-retry|defect-loop|other；verdict ∈ PASS|OVER。
 * 退出码：0 无红牌；1 存在未归因 OVER（或其它需归因）红牌；2 台账不可用/行非法/预算或 verdict 被篡改。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** canonical 预算（秒）：用户明令 base 不变 personal mirror≤30min、team 镜像≤45min 含 VM。 */
export const KIND_BUDGETS = { 'personal-mirror': 1800, 'team-image': 2700 }

/** 分段词汇（G③）：mirror-build 为 dsh-plus-mirror 自动整建段；defect-loop 为缺陷循环等待段。 */
export const SEGMENTS = new Set([
  'mirror-build', 'base-compile', 'install', 'profile', 'carry',
  'publish-wave', 'heavy-wait', 'vm-crash-retry', 'defect-loop', 'other',
])

const DEFAULT_LEDGER_DIR = '/root/.dsh/evidence/governance-ledger'

/**
 * 解析时长台账。
 * @param {string} text TSV 全文
 * @returns {{recordedAt: string, batch: string, kind: string, segment: string, seconds: number, budget: number, verdict: string, attribution: string, line: number}[]}
 * @throws 列数≠8、非整数秒/预算、未知 kind/segment/verdict 时抛错（坏台账不得静默放行）。
 */
export function parseDurations(text) {
  const rows = []
  const lines = String(text).split('\n')
  for (let i = 0; i < lines.length; i++) {
    // Strip only the line ending: a trailing empty attribution column is a real 8th field,
    // so trimming the whole line would collapse an unattributed OVER row to 7 columns.
    const line = lines[i].replace(/\r$/, '')
    if (line.trim() === '' || line.trim().startsWith('#')) continue
    const fields = line.split('\t')
    if (fields.length !== 8) throw new Error(`台账第 ${i + 1} 行须 8 列：${line}`)
    const [recordedAt, batch, kind, segment, secondsRaw, budgetRaw, verdict, attribution] = fields
    if (!(kind in KIND_BUDGETS)) throw new Error(`台账第 ${i + 1} 行未知 kind：${kind}`)
    if (!SEGMENTS.has(segment)) throw new Error(`台账第 ${i + 1} 行未知 segment：${segment}`)
    if (verdict !== 'PASS' && verdict !== 'OVER') throw new Error(`台账第 ${i + 1} 行 verdict 须 PASS|OVER：${verdict}`)
    const seconds = Number(secondsRaw)
    const budget = Number(budgetRaw)
    if (!Number.isInteger(seconds) || seconds < 0) throw new Error(`台账第 ${i + 1} 行 seconds 须非负整数：${secondsRaw}`)
    if (!Number.isInteger(budget) || budget < 0) throw new Error(`台账第 ${i + 1} 行 budget_seconds 须非负整数：${budgetRaw}`)
    if (batch.trim() === '') throw new Error(`台账第 ${i + 1} 行 batch 为空`)
    rows.push({ recordedAt, batch, kind, segment, seconds, budget, verdict, attribution, line: i + 1 })
  }
  return rows
}

/**
 * 校验时长行：canonical 预算不得被改、verdict 不得与秒数矛盾、OVER（及 other 段）必须带归因。
 * @param {ReturnType<typeof parseDurations>} rows
 * @returns {{errors: string[], red: {line: number, batch: string, kind: string, segment: string, seconds: number, reason: string}[]}}
 */
export function validateDurations(rows) {
  const errors = []
  const red = []
  for (const row of rows) {
    const canonical = KIND_BUDGETS[row.kind]
    if (row.budget !== canonical) {
      errors.push(`第 ${row.line} 行 ${row.kind} 预算须 canonical ${canonical}s，实为 ${row.budget}s（改预算掩盖超时＝篡改）`)
      continue
    }
    const expectedVerdict = row.seconds <= row.budget ? 'PASS' : 'OVER'
    if (row.verdict !== expectedVerdict) {
      errors.push(`第 ${row.line} 行 verdict ${row.verdict} 与秒数矛盾（${row.seconds}s vs ${row.budget}s 应为 ${expectedVerdict}）`)
      continue
    }
    if (row.verdict === 'OVER' && row.attribution.trim() === '') {
      red.push({ line: row.line, batch: row.batch, kind: row.kind, segment: row.segment, seconds: row.seconds, reason: 'OVER 缺归因' })
    } else if (row.segment === 'other' && row.attribution.trim() === '') {
      red.push({ line: row.line, batch: row.batch, kind: row.kind, segment: row.segment, seconds: row.seconds, reason: 'other 段缺归因' })
    }
  }
  return { errors, red }
}

function fail(message) {
  console.error(`[build-duration] ${message}`)
  process.exit(2)
}

function main() {
  const argv = process.argv.slice(2)
  const json = argv.includes('--json')
  const dirIndex = argv.indexOf('--ledger-dir')
  const dir = dirIndex !== -1 ? argv[dirIndex + 1] : DEFAULT_LEDGER_DIR
  if (dirIndex !== -1 && !dir) fail('--ledger-dir 缺路径参数')
  const ledgerPath = join(dir, 'build-durations.tsv')
  let text
  try {
    text = readFileSync(ledgerPath, 'utf8')
  } catch (error) {
    fail(`时长台账不可读：${ledgerPath}（${error.message}）`)
  }
  let rows
  try {
    rows = parseDurations(text)
  } catch (error) {
    fail(error.message)
  }
  if (rows.length === 0) fail(`时长台账无行，核对无效；lead 须按批登记分段时长：${ledgerPath}`)
  const { errors, red } = validateDurations(rows)
  if (json) {
    console.log(JSON.stringify({ ok: errors.length === 0 && red.length === 0, rows: rows.length, errors, red }, null, 2))
    process.exit(errors.length > 0 ? 2 : red.length > 0 ? 1 : 0)
  }
  for (const row of rows) {
    const isRed = red.some(item => item.line === row.line)
    const mark = row.verdict === 'OVER' ? (isRed ? '[RED]' : '[OVER]') : '[PASS]'
    console.log(`${mark} ${row.batch} ${row.kind}/${row.segment} ${row.seconds}s (budget ${row.budget}s)${row.attribution ? ` 归因: ${row.attribution}` : ''}`)
  }
  if (errors.length > 0) {
    for (const error of errors) console.error(`[build-duration] ${error}`)
    process.exit(2)
  }
  if (red.length > 0) {
    console.error(`[build-duration] ${red.length} 段红牌待归因：超预算即停报 lead 派治理子代理（不等 1h），归因后复跑本校验。`)
    process.exit(1)
  }
  console.log(`[build-duration] PASS：${rows.length} 段均在预算内或已归因。`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
