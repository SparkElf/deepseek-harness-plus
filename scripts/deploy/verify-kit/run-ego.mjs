#!/usr/bin/env node
/** WSL-side orchestrator: prepare the Windows-side ego entry, run it through PowerShell, collect results, upload shots. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { winToWsl, wslToWin, wslToFileUrl, wslToUnc, WSL_DISTRO } from './paths.mjs'
import { readTargetEnv } from './boot-target.mjs'
import { archiveShots, EVIDENCE_ROOT, listShots, uploadShots, verifyUpload } from './shot.mjs'

const KIT_DIR = dirname(fileURLToPath(import.meta.url))
/** Windows ego-browser executable; override with EGO_BROWSER_EXE. */
const EGO_EXE = process.env.EGO_BROWSER_EXE ?? 'C:\\Program Files\\Citro Labs\\ego lite\\Application\\Current\\ego-browser.exe'
/** Windows-side run directory base; override with EGO_VERIFY_RUN_BASE. */
const RUN_BASE_WIN = process.env.EGO_VERIFY_RUN_BASE ?? 'C:/Users/Administrator/ego/verify-kit'
/** Portal credentials file (two lines: username/password); override with --credentials-file. */
const DEFAULT_CREDENTIALS = '/root/projects/dataops/docs/.local/万相admin账号密码.txt'

function parseArgs(argv) {
  const args = { extra: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index]
    if (!key.startsWith('--')) throw new Error(`run-ego: unexpected argument '${key}'`)
    const name = key.slice(2)
    if (['prepare-only', 'collect', 'upload', 'public-ok', 'no-auth', 'wait-external'].includes(name)) {
      args[name] = true
      continue
    }
    const value = argv[index + 1]
    if (value === undefined) throw new Error(`run-ego: missing value for --${name}`)
    args[name] = value
    index += 1
  }
  return args
}

function buildTarget(args) {
  const target = { distro: args.distro ?? WSL_DISTRO, carrier: 'dsh' }
  if (process.env.VERIFY_URL) Object.assign(target, readTargetEnv())
  if (args.url) target.url = args.url
  if (args.token) target.token = args.token
  if (args['cookie-file']) target.cookieFile = args['cookie-file']
  if (args['portal-url']) {
    target.carrier = 'portal'
    target.portalUrl = args['portal-url']
    target.credentialsFile = args['credentials-file'] ?? DEFAULT_CREDENTIALS
  }
  if (target.carrier === 'dsh' && !target.url) throw new Error('run-ego: no target — run under dsh-verify-3091 or pass --url/--portal-url')
  if (args['no-auth']) target.noAuth = true
  if (target.cookieFile) target.cookieFileUnc = wslToUnc(target.cookieFile, target.distro)
  if (target.credentialsFile) target.credentialsFileUnc = wslToUnc(target.credentialsFile, target.distro)
  target.spaceName = args['space-name'] ?? `verify-${basename(args.task ?? 'task', '.mjs')}`
  return target
}

function entrySource(runDirWin, taskImportUrl) {
  return `const fs = await import('node:fs/promises')
const RUN = ${JSON.stringify(runDirWin)}
const target = JSON.parse(await fs.readFile(RUN + '/target.json', 'utf8'))
const kitBase = target.kitImportBase
const fixtures = await import(kitBase + '/fixtures.mjs')
const login = await import(kitBase + '/ego-login.mjs')
const pageHelpers = await import(kitBase + '/ego-page.mjs')
const flows = await import(kitBase + '/flows.mjs')
const shot = await import(kitBase + '/shot.mjs')
const assert = await import(kitBase + '/assert.mjs')
fixtures.configure({ target, runDir: RUN })
globalThis.__VERIFY_KIT__ = { test: fixtures.test, target, login, page: pageHelpers, flows, shot, assert }
let summary
try {
  await import(${JSON.stringify(taskImportUrl)})
  summary = await fixtures.test.run()
} catch (error) {
  summary = { total: 0, passed: 0, failed: 1, results: [{ name: 'entry', status: 'failed', error: String(error && error.stack || error).slice(0, 2000) }] }
}
await fs.writeFile(RUN + '/result.json', JSON.stringify(summary, null, 1))
console.log('[verify-kit] summary ' + JSON.stringify(summary))
process.exitCode = summary.failed > 0 ? 1 : 0
`
}

function prepare(args) {
  const taskPath = resolve(args.task)
  if (!existsSync(taskPath)) throw new Error(`run-ego: task file missing: ${taskPath}`)
  const target = buildTarget({ ...args, task: taskPath })
  const slug = basename(taskPath, '.mjs')
  const runDirWin = args['run-dir'] ?? `${RUN_BASE_WIN}/${slug}-${String(Date.now())}`
  const runDirWsl = winToWsl(runDirWin)
  mkdirSync(runDirWsl, { recursive: true })
  mkdirSync(join(runDirWsl, 'shots'), { recursive: true })
  target.shotDir = `${runDirWin}/shots`
  target.stateFile = args['state-file'] ?? `${runDirWin}/state.json`
  target.kitImportBase = wslToFileUrl(KIT_DIR, target.distro)
  target.taskImportUrl = wslToFileUrl(taskPath, target.distro)
  writeFileSync(join(runDirWsl, 'target.json'), JSON.stringify(target, null, 1))
  writeFileSync(join(runDirWsl, 'entry.mjs'), entrySource(runDirWin, target.taskImportUrl))
  const entryWin = `${runDirWin}/entry.mjs`
  const importCommand = `await import('file:///${entryWin}')`
  const cmdWin = `${runDirWin.replaceAll('/', '\\')}\\run-ego.cmd`
  writeFileSync(join(runDirWsl, 'run-ego.cmd'), [
    '@echo off',
    `"${EGO_EXE}" nodejs -e "${importCommand}" > "${runDirWin.replaceAll('/', '\\')}\\ego-stdout.log" 2>&1`,
    '',
  ].join('\r\n'))
  return {
    target,
    runDirWin,
    runDirWsl,
    entryWin,
    powershell: `& '${EGO_EXE}' nodejs -e "${importCommand}"`,
    cuaLaunch: { path: 'C:\\Windows\\System32\\cmd.exe', additional_arguments: ['/c', cmdWin] },
  }
}

function runEgo(prepared, timeoutSeconds) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-Command', prepared.powershell], { stdio: 'inherit' })
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      rejectPromise(new Error(`run-ego: ego run exceeded ${String(timeoutSeconds)}s`))
    }, timeoutSeconds * 1000)
    child.on('error', error => {
      clearTimeout(timer)
      rejectPromise(error)
    })
    child.on('exit', code => {
      clearTimeout(timer)
      resolvePromise(code ?? 1)
    })
  })
}

async function collect(prepared, args) {
  const resultFile = join(prepared.runDirWsl, 'result.json')
  if (!existsSync(resultFile)) {
    throw new Error(`run-ego: result.json missing in ${prepared.runDirWin} — ego run did not complete (interop down? use --prepare-only with the cua launch_app fallback)`)
  }
  const summary = JSON.parse(readFileSync(resultFile, 'utf8'))
  const archives = []
  const uploads = []
  const files = listShots(join(prepared.runDirWsl, 'shots'))
  if (files.length > 0) {
    const slug = basename(args.task ?? 'verify', '.mjs')
    for (const archived of archiveShots(files, { dir: join(EVIDENCE_ROOT, slug) })) {
      archives.push(archived)
      console.log(`[verify-kit] archive ${archived.path}`)
    }
  }
  if (args.upload) {
    if (!args['public-ok']) throw new Error('run-ego: --upload requires --public-ok (GitHub upload is opt-in and private-repo only; default is local archive)')
    if (files.length === 0) throw new Error('run-ego: --upload requested but no screenshots captured')
    const branch = args['shot-branch'] ?? `${basename(args.task ?? 'verify', '.mjs')}-assets`
    for (const { file, url } of uploadShots(files, { branch, append: true, publicOk: true })) {
      const readback = await verifyUpload(url, file)
      uploads.push({ file, url, ...readback })
      console.log(`[verify-kit] upload ${url} readback=${readback.ok ? 'ok' : 'MISMATCH'} via=${readback.via}`)
    }
  }
  console.log(`[verify-kit] collect ${JSON.stringify({ summary, archives, uploads })}`)
  return summary.failed > 0 || uploads.some(upload => !upload.ok) ? 1 : 0
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.collect) {
    if (!args['run-dir']) throw new Error('run-ego: --collect requires --run-dir')
    const runDirWin = args['run-dir']
    const prepared = { runDirWin, runDirWsl: winToWsl(runDirWin) }
    process.exitCode = await collect(prepared, args)
    return
  }
  if (!args.task) throw new Error('run-ego: --task <file.mjs> is required')
  const prepared = prepare(args)
  if (args['prepare-only']) {
    console.log(JSON.stringify({ runDir: prepared.runDirWin, entry: prepared.entryWin, powershell: prepared.powershell, cuaLaunch: prepared.cuaLaunch }, null, 1))
    return
  }
  if (args['wait-external']) {
    console.log(JSON.stringify({ runDir: prepared.runDirWin, entry: prepared.entryWin, powershell: prepared.powershell, cuaLaunch: prepared.cuaLaunch }, null, 1))
    const resultFile = join(prepared.runDirWsl, 'result.json')
    const deadline = Date.now() + Number(args.timeout ?? 600) * 1000
    while (Date.now() < deadline && !existsSync(resultFile)) {
      await new Promise(resolvePromise => setTimeout(resolvePromise, 2000))
    }
    if (!existsSync(resultFile)) throw new Error(`run-ego: external ego run produced no result.json within ${args.timeout ?? 600}s`)
    process.exitCode = await collect(prepared, args)
    return
  }
  console.log(`[verify-kit] run dir ${prepared.runDirWin}`)
  const code = await runEgo(prepared, Number(args.timeout ?? 600))
  if (code !== 0 && !existsSync(join(prepared.runDirWsl, 'result.json'))) {
    throw new Error(`run-ego: ego exited ${String(code)} without result.json (WSL interop or ego carrier failure; retry via --prepare-only + cua launch_app)`)
  }
  process.exitCode = await collect(prepared, args)
}

await main()
