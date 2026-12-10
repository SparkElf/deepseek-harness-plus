#!/usr/bin/env node
/**
 * 记忆存储降噪 + 元信息/治理权威迁移 CLI（一次性执行入口）。
 *
 *   node scripts/migrate-memory.mjs --actual-root <dir> --index-dir <dir> --user <id> [--apply] [--json]
 *   node scripts/migrate-memory.mjs --actual-root <dir> --index-dir <dir> --user <id> --rollback <backupDir> --apply
 *
 * 默认 dry-run（只读扫描，报告有多少旧 frontmatter 文件待降噪）。`--apply` 执行：
 *   1. 把旧 per-entry/聚合 md 重写成零 frontmatter 干净布局（正文 + ## Sources）；
 *   2. populate SQLite 元信息权威 kb_memory_meta（entry_json，含 status/superseded_by 列升级）；
 *   2b. pitfall→lesson 改名：旧 pitfall/<id>.md 先备份再搬成 lesson/<id>.md（type 重写）；
 *   2c. 干净孤儿恢复：零 frontmatter 且无权威行的存量，从 body+Sources+git 首提交时间推导
 *       entry 并 populate（只写 SQLite，不动文件字节；tombstone 跳过；superseded 不复活）；
 *   3. 旧汇总文件（偏好.md/踩坑.md/事实.md）先备份再删除（存储改纯 per-entry）；
 *   4. 治理计数从 rule-governance.json 迁到 SQLite kb_rule_governance（JSON 降为兼容回退）。
 * 幂等、可回滚：被改写的旧文件先备份，返回 backupDir；`--rollback <backupDir> --apply` 精确还原。
 *
 * 记忆根 = <actual-root>/personal/<user>/个人记忆图谱。本脚本不触碰知识文档与图谱。
 * Node 24 可直接 import TS；Node 22.19 需 --experimental-strip-types，本 wrapper 自动重 exec。
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { readFile, readdir } from 'node:fs/promises'

const scriptPath = fileURLToPath(import.meta.url)

async function loadModules() {
  try {
    const [store, meta, governance, fts, types] = await Promise.all([
      import(new URL('../src/memoryStore.ts', import.meta.url)),
      import(new URL('../src/memoryMetaStore.ts', import.meta.url)),
      import(new URL('../src/ruleGovernance.ts', import.meta.url)),
      import(new URL('../src/ftsIndex.ts', import.meta.url)),
      import(new URL('../src/memoryTypes.ts', import.meta.url)),
    ])
    return { store, meta, governance, fts, types }
  } catch (error) {
    const code = error && typeof error === 'object' ? error.code : undefined
    const message = error instanceof Error ? error.message : String(error)
    const stripUnsupported = code === 'ERR_UNKNOWN_FILE_EXTENSION'
      || code === 'ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING'
      || message.includes('Unknown file extension')
    if (!stripUnsupported || process.env.KB_MEM_MIGRATE_REEXEC === '1') throw error
    const result = spawnSync(
      process.execPath,
      ['--experimental-strip-types', scriptPath, ...process.argv.slice(2)],
      { stdio: 'inherit', env: { ...process.env, KB_MEM_MIGRATE_REEXEC: '1' } },
    )
    process.exit(result.status ?? 1)
  }
}

function usage() {
  return [
    '用法: node scripts/migrate-memory.mjs --actual-root <dir> --index-dir <dir> --user <id> [--apply] [--json]',
    '      node scripts/migrate-memory.mjs --actual-root <dir> --index-dir <dir> --user <id> --rollback <backupDir> --apply',
    '',
    '  --actual-root <dir>  知识实际根（含 personal/<user>/个人记忆图谱）',
    '  --index-dir <dir>    索引目录（kb_memory_meta / kb_rule_governance 所在库）',
    '  --user <id>          记忆 owner 用户 id',
    '  --users-root <dir>   治理 JSON 兼容根（默认 <actual-root>/.memory/users）',
    '  --apply              执行迁移/回滚（默认 dry-run，只读）',
    '  --rollback <dir>     还原某次迁移备份（相对记忆根的 backupDir），需配合 --apply',
    '  --json               以 JSON 输出报告',
  ].join('\n')
}

function parseArgs(argv) {
  const parsed = { actualRoot: undefined, indexDir: undefined, user: undefined, usersRoot: undefined, apply: false, json: false, rollback: undefined, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const takeValue = () => {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error(`${arg} 需要一个参数`)
      index += 1
      return value
    }
    if (arg === '--actual-root') { parsed.actualRoot = takeValue(); continue }
    if (arg === '--index-dir') { parsed.indexDir = takeValue(); continue }
    if (arg === '--user') { parsed.user = takeValue(); continue }
    if (arg === '--users-root') { parsed.usersRoot = takeValue(); continue }
    if (arg === '--rollback') { parsed.rollback = takeValue(); continue }
    if (arg === '--apply') { parsed.apply = true; continue }
    if (arg === '--json') { parsed.json = true; continue }
    if (arg === '--help' || arg === '-h') { parsed.help = true; continue }
    throw new Error(`未知参数: ${arg}`)
  }
  return parsed
}

/**
 * 只读扫描：统计待迁移文件。汇总文件只要存在就会被删除（无论是否已降噪），
 * per-entry 文件按是否仍带 frontmatter（含 entry marker）计数；旧 pitfall/
 * 目录的全部文件都待改名搬成 lesson/（无论是否已降噪）。
 * 另扫干净孤儿：零 frontmatter 且 SQLite 权威缺失（或类型不符）的 per-entry 文件，
 * 迁移的恢复遍会从 body+Sources+git 证据推导并 populate。
 */
async function scanLegacy(memoryRoot, marker, metaById) {
  const aggregates = ['偏好.md', '踩坑.md', '事实.md']
  const dirs = ['preference', 'lesson', 'pitfall', 'fact']
  const legacy = { aggregates: [], perEntry: [], pitfallRename: [], cleanOrphans: [] }
  const hasMarker = async (path) => {
    try { return (await readFile(path, 'utf8')).includes(marker) } catch { return false }
  }
  const exists = async (path) => {
    try { await readFile(path); return true } catch { return false }
  }
  for (const name of aggregates) {
    if (await exists(join(memoryRoot, name))) legacy.aggregates.push(name)
  }
  for (const dir of dirs) {
    let names = []
    try { names = (await readdir(join(memoryRoot, dir))).filter(name => name.toLowerCase().endsWith('.md')) } catch { continue }
    for (const name of names) {
      const id = name.slice(0, -3)
      const meta = metaById?.get(id)
      const metaType = meta === undefined ? undefined : (meta.type === 'pitfall' ? 'lesson' : meta.type)
      const dirType = dir === 'pitfall' ? 'lesson' : dir
      const orphan = meta === undefined || metaType !== dirType
      if (dir === 'pitfall') legacy.pitfallRename.push(`${dir}/${name}`)
      else if (await hasMarker(join(memoryRoot, dir, name))) legacy.perEntry.push(`${dir}/${name}`)
      else if (orphan && dir !== 'pitfall') legacy.cleanOrphans.push(`${dir}/${name}`)
    }
  }
  return legacy
}

/**
 * git 首提交时间（--diff-filter=A --follow 的最早一条）作为 createdAt 证据。
 * 仓库不存在/文件未跟踪时返回 undefined（store 回退 Sources 时间/文件 mtime）。
 */
function gitFirstAddIso(memoryRoot, relPath) {
  try {
    const out = execFileSync('git', ['log', '--diff-filter=A', '--follow', '--format=%aI', '--', relPath], {
      cwd: memoryRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    const lines = out.split('\n').filter(Boolean)
    return lines.length > 0 ? lines[lines.length - 1] : undefined
  } catch {
    return undefined
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) { console.log(usage()); return }
  if (!args.actualRoot || !args.indexDir || !args.user) { console.error(usage()); process.exit(1) }
  const { store: storeMod, meta: metaMod, governance: govMod, fts, types } = await loadModules()
  const memoryRoot = join(args.actualRoot, 'personal', args.user, '个人记忆图谱')
  const indexPath = fts.indexPathFor(args.indexDir)
  const seam = new metaMod.SqliteMemoryMetaStore({ indexPath, ownerId: args.user, actualRoot: args.actualRoot, memoryRoot })
  const memoryStore = new storeMod.MemoryStore(memoryRoot, { meta: seam })

  if (args.rollback !== undefined) {
    if (!args.apply) { console.log(JSON.stringify({ dryRun: true, action: 'rollback', backupDir: args.rollback }, null, 2)); return }
    const result = await memoryStore.rollbackMigration(args.rollback)
    console.log(JSON.stringify({ action: 'rollback', backupDir: args.rollback, ...result }, null, 2))
    return
  }

  if (!args.apply) {
    const metaById = await fts.listMemoryEntryMeta(indexPath, args.user)
    const legacy = await scanLegacy(memoryRoot, types.MEMORY_ENTRY_MARKER, metaById)
    const report = { dryRun: true, memoryRoot, indexPath, legacyAggregates: legacy.aggregates, legacyPerEntry: legacy.perEntry, pitfallRename: legacy.pitfallRename, cleanOrphans: legacy.cleanOrphans, wouldMigrate: legacy.aggregates.length + legacy.perEntry.length + legacy.pitfallRename.length, wouldRecover: legacy.cleanOrphans.length }
    console.log(args.json ? JSON.stringify(report, null, 2) : `dry-run: ${report.wouldMigrate} 个文件待迁移（汇总 ${legacy.aggregates.length} 个将备份后删除，per-entry ${legacy.perEntry.length} 个待降噪，pitfall→lesson 改名 ${legacy.pitfallRename.length} 个），干净孤儿 ${report.wouldRecover} 个待恢复 populate。加 --apply 执行。`)
    return
  }

  // 恢复 hints：对无权威行的干净文件取 git 首提交时间作 createdAt 证据。
  const metaById = await fts.listMemoryEntryMeta(indexPath, args.user)
  const legacy = await scanLegacy(memoryRoot, types.MEMORY_ENTRY_MARKER, metaById)
  const recoveryHints = new Map()
  for (const rel of legacy.cleanOrphans) {
    const createdAt = gitFirstAddIso(memoryRoot, rel)
    if (createdAt !== undefined) recoveryHints.set(rel, { createdAt })
  }
  const md = await memoryStore.migrateToPerEntry({ recoveryHints })
  const governance = await govMod.migrateGovernanceToSqlite({ indexPath, usersRoot: args.usersRoot ?? join(args.actualRoot, '.memory', 'users'), userId: args.user })
  const report = { action: 'migrate', memoryRoot, indexPath, ...md, governance }
  console.log(args.json ? JSON.stringify(report, null, 2) : `迁移完成：md ${md.migrated} 条（preference ${md.perType.preference} / lesson ${md.perType.lesson} / fact ${md.perType.fact}），干净孤儿恢复 ${md.recovered} 条（preference ${md.recoveredPerType.preference} / lesson ${md.recoveredPerType.lesson} / fact ${md.recoveredPerType.fact}），治理 ${governance.migrated} 条${governance.skipped ? '（已有权威，跳过）' : ''}${md.backupDir ? `，备份 ${md.backupDir}` : ''}。`)
}

main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1) })
