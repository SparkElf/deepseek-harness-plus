#!/usr/bin/env node
/**
 * graph.json → Relate migration CLI (the graph-store seam's offline operator path).
 *
 *   node scripts/migrate-graph-store.mjs --root <scope-root> [--apply] [--json]
 *   node scripts/migrate-graph-store.mjs --root <scope-root> --rollback [--apply] [--json]
 *   node scripts/migrate-graph-store.mjs --root <scope-root> --export [--out <dir>]
 *
 * The default is a dry run: it only reports what each `.graphs/<id>` would do.
 * `--apply` performs the migration (idempotent: an existing `graph.rl` is skipped,
 * the source `graph.json` is renamed to a `.pre-relate.bak` backup after the
 * imported store reads back identically). `--rollback --apply` restores the
 * backup as `graph.json` and removes `graph.rl`; the backup file is kept.
 * `--export` prints each stored manifest as `graph.json` text (or writes
 * `<out>/<graphId>.graph.json` with `--out`); the store stays authoritative.
 *
 * Run migration/rollback while the DSH host is STOPPED: Relate's single-writer
 * lease is exclusive across processes, so a store the host holds open refuses
 * every other open and is reported as blocked. Exit code 1 means at least one
 * graph was blocked or failed; exit code 2 is a usage error.
 *
 * Node 24 can import the TypeScript store directly. Node 22.19 needs
 * `--experimental-strip-types`; this wrapper re-executes itself with that flag
 * so the documented plain `node scripts/migrate-graph-store.mjs` command works.
 */

import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const scriptPath = fileURLToPath(import.meta.url)

async function loadStore() {
  try {
    return await import(new URL('../src/graphStore.ts', import.meta.url))
  } catch (error) {
    const code = error && typeof error === 'object' ? error.code : undefined
    const message = error instanceof Error ? error.message : String(error)
    const stripUnsupported = code === 'ERR_UNKNOWN_FILE_EXTENSION'
      || code === 'ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING'
      || message.includes('Unknown file extension')
    if (!stripUnsupported || process.env.KB_MIGRATE_REEXEC === '1') throw error
    const result = spawnSync(
      process.execPath,
      ['--experimental-strip-types', scriptPath, ...process.argv.slice(2)],
      { stdio: 'inherit', env: { ...process.env, KB_MIGRATE_REEXEC: '1' } },
    )
    process.exit(result.status ?? 1)
  }
}

function usage() {
  return [
    '用法: node scripts/migrate-graph-store.mjs --root <scope-root> [--apply] [--json]',
    '      node scripts/migrate-graph-store.mjs --root <scope-root> --rollback [--apply] [--json]',
    '      node scripts/migrate-graph-store.mjs --root <scope-root> --export [--out <dir>]',
    '',
    '  --root <dir>  .graphs/ 所在的 scope 根目录（必填）',
    '  --apply       执行迁移/回滚（默认 dry-run，只读）',
    '  --rollback    回滚模式：恢复 .pre-relate.bak 为 graph.json 并删除 graph.rl',
    '  --export      导出模式：把 store 中的 manifest 以 graph.json 文本输出',
    '  --out <dir>   导出落盘目录（<dir>/<graphId>.graph.json）；缺省打印到 stdout',
    '  --json        以 JSON 输出报告',
    '',
    '注意: 迁移/回滚请在宿主进程停止时执行（Relate 单写者租约跨进程互斥）。',
  ].join('\n')
}

function parseArgs(argv) {
  const parsed = { root: undefined, apply: false, json: false, rollback: false, export: false, out: undefined, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root' || arg === '--out') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error(`${arg} 需要一个目录参数`)
      if (arg === '--root') parsed.root = value
      else parsed.out = value
      index += 1
      continue
    }
    if (arg === '--apply') { parsed.apply = true; continue }
    if (arg === '--json') { parsed.json = true; continue }
    if (arg === '--rollback') { parsed.rollback = true; continue }
    if (arg === '--export') { parsed.export = true; continue }
    if (arg === '--help' || arg === '-h') { parsed.help = true; continue }
    throw new Error(`未知参数: ${arg}`)
  }
  if (parsed.rollback && parsed.export) throw new Error('--rollback 与 --export 互斥')
  if (parsed.out !== undefined && !parsed.export) throw new Error('--out 仅用于 --export')
  return parsed
}

/** List `.graphs/<id>` directories without opening any store. */
async function graphDirs(scopeRoot) {
  const graphsDir = join(scopeRoot, '.graphs')
  let entries
  try {
    entries = await readdir(graphsDir, { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter(entry => entry.isDirectory())
    .map(entry => join(graphsDir, entry.name))
    .sort()
}

async function isFile(path) {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

async function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    console.error(usage())
    process.exit(2)
  }
  if (args.help) {
    console.log(usage())
    return
  }
  if (args.root === undefined) {
    console.error('缺少 --root 参数')
    console.error(usage())
    process.exit(2)
  }
  const scopeRoot = resolve(args.root)
  try {
    if (!(await stat(scopeRoot)).isDirectory()) throw new Error('not a directory')
  } catch {
    console.error(`--root 不是可读目录: ${scopeRoot}`)
    process.exit(2)
  }

  const store = await loadStore()
  const dirs = await graphDirs(scopeRoot)

  if (args.export) {
    let failures = 0
    for (const dir of dirs) {
      const text = await store.exportGraphJson(dir)
      if (text === undefined) continue
      const id = dir.split('/').pop()
      if (args.out === undefined) {
        process.stdout.write(`=== ${id} ===\n${text}`)
      } else {
        const outDir = resolve(args.out)
        await mkdir(outDir, { recursive: true })
        await writeFile(join(outDir, `${id}.graph.json`), text, 'utf8')
        console.log(`已导出 ${id} -> ${join(outDir, `${id}.graph.json`)}`)
      }
    }
    process.exitCode = failures === 0 ? 0 : 1
    return
  }

  if (args.rollback) {
    const results = []
    for (const dir of dirs) {
      if (!args.apply) {
        // Dry run: report eligibility from files alone, never open a store.
        const hasStore = await isFile(join(dir, store.GRAPH_STORE_FILE))
        const entries = await readdir(dir).catch(() => [])
        const backup = entries.find(name => name.startsWith('graph.json.') && name.endsWith('.pre-relate.bak'))
        results.push({
          graphDir: dir,
          wouldRollBack: hasStore && backup !== undefined,
          reason: !hasStore ? 'no graph.rl' : backup === undefined ? 'no pre-relate backup' : undefined,
        })
        continue
      }
      results.push(await store.rollbackGraphMigration(dir))
    }
    if (args.json) {
      process.stdout.write(`${JSON.stringify({ mode: 'rollback', apply: args.apply, results }, null, 2)}\n`)
    } else {
      for (const result of results) {
        const state = args.apply
          ? (result.rolledBack ? '已回滚' : `未回滚（${result.reason}）`)
          : (result.wouldRollBack ? '可回滚' : `不可回滚（${result.reason}）`)
        console.log(`${result.graphDir}: ${state}`)
      }
    }
    if (args.apply && results.some(result => !result.rolledBack && result.reason !== 'no graph.rl')) {
      process.exitCode = 1
    }
    return
  }

  if (!args.apply) {
    // Dry run: classify each graph from files alone, never open a store.
    const results = []
    for (const dir of dirs) {
      const hasStore = await isFile(join(dir, store.GRAPH_STORE_FILE))
      const hasJson = await isFile(join(dir, store.GRAPH_JSON_FILE))
      results.push({
        graphDir: dir,
        outcome: hasStore ? 'already' : hasJson ? 'would-migrate' : 'no-source',
      })
    }
    if (args.json) {
      process.stdout.write(`${JSON.stringify({ mode: 'migrate', apply: false, results }, null, 2)}\n`)
    } else {
      for (const result of results) console.log(`${result.graphDir}: ${result.outcome}`)
    }
    return
  }

  const results = await store.migrateScopeGraphs(scopeRoot)
  if (args.json) {
    process.stdout.write(`${JSON.stringify({ mode: 'migrate', apply: true, results }, null, 2)}\n`)
  } else {
    for (const result of results) {
      const detail = result.backupPath === undefined ? '' : `（备份 ${result.backupPath}）`
      const issue = result.issue === undefined ? '' : `：${result.issue}`
      console.log(`${result.graphDir}: ${result.outcome}${detail}${issue}`)
    }
  }
  if (results.some(result => result.outcome === 'blocked')) process.exitCode = 1
}

await main().catch(error => {
  console.error(`迁移失败: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})