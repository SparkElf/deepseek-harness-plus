#!/usr/bin/env node
/**
 * Browser-assisted Douyin search helper for the `@sparkelf/dsh-douyin` plugin.
 *
 * Configure it as the plugin's `searchCommand`, for example:
 *   node /path/to/scripts/ego-search.mjs
 *
 * The plugin writes `{ keyword, count, offset, sort, publishTime }` as JSON on
 * stdin. This helper opens the already-logged-in Douyin page in ego-browser and
 * runs the search fetch inside that page, so the page's own security SDK signs
 * `a_bogus`; it prints the raw `/aweme/v1/web/search/item/` JSON envelope on
 * stdout. It requires ego-browser (https://github.com/citro-labs/ego) with a
 * logged-in www.douyin.com tab open in a task space.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SORT_VALUES = { general: '0', most_liked: '1', latest: '2' }
const PUBLISH_TIME_VALUES = { all: '0', day: '1', week: '7', half_year: '180' }
const MARKER = '__DOUYIN_SEARCH_JSON__'
const DEFAULT_EGO_BROWSER_EXE = 'C:\\Program Files\\Citro Labs\\ego lite\\Application\\Current\\ego-browser.exe'
const EGO_BROWSER_TIMEOUT_MS = 90000
const EGO_BROWSER_MAX_BUFFER = 32 * 1024 * 1024

function readStdin() {
  return new Promise((resolve, reject) => {
    let text = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', chunk => { text += chunk })
    process.stdin.on('end', () => resolve(text))
    process.stdin.on('error', reject)
  })
}

function isWsl() {
  try {
    return process.platform === 'linux' && readFileSync('/proc/version', 'utf8').toLowerCase().includes('microsoft')
  } catch {
    return false
  }
}

/**
 * Convert a Windows drive-letter path (`C:\dir\file`) to its WSL mount path
 * (`/mnt/c/dir/file`). Returns undefined for other path forms.
 * @param value - path to convert.
 * @returns the WSL path or undefined.
 */
export function windowsPathToWslPath(value) {
  const match = /^([A-Za-z]):[\\/](.*)$/.exec(value)
  if (match === null) return undefined
  return `/mnt/${match[1].toLowerCase()}/${match[2].replace(/\\/g, '/')}`
}

/**
 * Convert a WSL drive mount path (`/mnt/c/dir/file`) to a Windows path
 * (`C:\dir\file`). Returns undefined for other path forms.
 * @param value - path to convert.
 * @returns the Windows path or undefined.
 */
export function wslPathToWindowsPath(value) {
  const match = /^\/mnt\/([A-Za-z])(?:\/(.*))?$/.exec(value)
  if (match === null) return undefined
  const rest = (match[2] ?? '').replace(/\//g, '\\')
  return `${match[1].toUpperCase()}:\\${rest}`
}

/**
 * Resolve the WSL invocation forms of the ego-browser executable. The direct
 * `/mnt/<drive>/...` path is preferred when it exists; `windowsExe` remains
 * available for the powershell.exe fallback.
 * @param env - environment containing the optional `EGO_BROWSER_BIN` override.
 * @param exists - path-existence check (injectable for tests).
 * @returns direct WSL path when present, plus the Windows path form.
 */
export function resolveWslEgoBrowser(env = process.env, exists = existsSync) {
  const configured = (env.EGO_BROWSER_BIN ?? '').trim()
  const raw = configured === '' ? DEFAULT_EGO_BROWSER_EXE : configured
  const directCandidate = windowsPathToWslPath(raw) ?? (raw.startsWith('/') ? raw : undefined)
  const windowsExe = wslPathToWindowsPath(raw) ?? raw
  return {
    directExe: directCandidate !== undefined && exists(directCandidate) ? directCandidate : undefined,
    windowsExe,
  }
}

function prepareWslPaths(taskFile, outFile) {
  try {
    return {
      winTask: execFileSync('wslpath', ['-w', taskFile], { encoding: 'utf8' }).trim(),
      winOut: execFileSync('wslpath', ['-w', outFile], { encoding: 'utf8' }).trim(),
    }
  } catch {
    throw new Error('ego-search: 在 WSL 中无法用 wslpath 转换临时文件路径。')
  }
}

/**
 * Spawn ego-browser's embedded nodejs runtime for one task module. On WSL the
 * Windows executable is spawned directly through its `/mnt/<drive>` interop
 * path when that path exists (no powershell.exe startup); powershell.exe stays
 * as the fallback when the direct executable is absent.
 * @param taskFile - POSIX path of the task module to import.
 * @param options - host/environment overrides, injectable for tests.
 * @returns the spawnSync result of the ego-browser invocation.
 */
export function spawnEgoNodejs(taskFile, options = {}) {
  const env = options.env ?? process.env
  const spawnOptions = {
    encoding: 'utf8',
    timeout: options.timeout ?? EGO_BROWSER_TIMEOUT_MS,
    maxBuffer: options.maxBuffer ?? EGO_BROWSER_MAX_BUFFER,
  }
  if (options.wsl ?? isWsl()) {
    const winTask = options.winTask
    if (typeof winTask !== 'string' || winTask === '') {
      throw new Error('ego-search: 在 WSL 中无法用 wslpath 转换临时文件路径。')
    }
    const fileUrl = 'file:' + winTask.replace(/\\/g, '/')
    const { directExe, windowsExe } = resolveWslEgoBrowser(env, options.exists ?? existsSync)
    if (directExe !== undefined) {
      return spawnSync(directExe, ['nodejs', '-e', `await import('${fileUrl}')`], spawnOptions)
    }
    const ps = `& '${windowsExe}' nodejs -e "await import('${fileUrl}')"`
    return spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], spawnOptions)
  }
  const bin = env.EGO_BROWSER_BIN || 'ego-browser'
  return spawnSync(bin, ['nodejs', '-e', `await import('${pathToFileURL(taskFile).href}')`], spawnOptions)
}

async function main() {
  const raw = await readStdin()
  let request
  try {
    request = JSON.parse(raw)
  } catch {
    throw new Error('ego-search: stdin 不是合法的 JSON 请求。')
  }
  const keyword = typeof request.keyword === 'string' ? request.keyword.trim() : ''
  if (keyword === '') throw new Error('ego-search: keyword 不能为空。')
  const count = Math.min(50, Math.max(1, Math.floor(Number(request.count) || 16)))
  const offset = Math.max(0, Math.floor(Number(request.offset) || 0))
  const sort = typeof request.sort === 'string' && request.sort in SORT_VALUES ? request.sort : 'general'
  const publishTime = typeof request.publishTime === 'string' && request.publishTime in PUBLISH_TIME_VALUES ? request.publishTime : 'all'
  const filtered = sort !== 'general' || publishTime !== 'all'

  const params = {
    device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
    search_channel: 'aweme_video_web', enable_history: '1', keyword,
    search_source: 'normal_search', query_correct_type: '1',
    is_filter_search: filtered ? '1' : '0', from_group_id: '', disable_rs: '0',
    offset: String(offset), count: String(count), need_filter_settings: '1',
    list_type: 'single', pc_search_top_1_params: '{"enable_ai_search_top_1":1}',
    update_version_code: '170400', pc_client_type: '1', pc_libra_divert: 'Windows',
    support_h265: '1', support_dash: '1', cpu_core_num: '16', version_code: '170400',
    version_name: '17.4.0', cookie_enabled: 'true', screen_width: '1440',
    screen_height: '900', browser_language: 'zh-CN', browser_platform: 'Win32',
    browser_name: 'Chrome', browser_version: '158.0.0.0', browser_online: 'true',
    engine_name: 'Blink', engine_version: '158.0.0.0', os_name: 'Windows',
    os_version: '10', device_memory: '32', platform: 'PC', downlink: '10',
    effective_type: '4g', round_trip_time: '100',
  }
  if (filtered) {
    params.sort_type = SORT_VALUES[sort]
    params.publish_time = PUBLISH_TIME_VALUES[publishTime]
  }
  const url = '/aweme/v1/web/search/item/?' + new URLSearchParams(params).toString()

  const dir = mkdtempSync(join(tmpdir(), 'douyin-ego-search-'))
  const taskFile = join(dir, 'search.mjs')
  const outFile = join(dir, 'out.json')
  const taskScript = `
const fs = await import('node:fs')
const req = ${JSON.stringify({ url, outFile })}
let page
const spaces = await listTaskSpaces()
for (const space of spaces) {
  try {
    const task = space.ownership === 'agent' ? await useTaskSpace(space.name) : await claimTaskSpace(space.name || String(space.id))
    const tabs = await task.tabs()
    const tab = tabs.find(t => /(^|\\/\\/)([^/]*\\.)?douyin\\.com\\//.test(t.url || ''))
    if (tab && tab.label) { page = task.page(tab.label); break }
  } catch (error) { /* skip spaces this script cannot use */ }
}
if (!page) throw new Error('NO_DOUYIN_PAGE: 请先在 ego-browser 中打开并登录 www.douyin.com（任意页面）后重试。')
const text = await page.evaluate(async (u) => {
  const res = await fetch(u, { headers: { accept: 'application/json, text/plain, */*' } })
  return await res.text()
}, req.url)
try { fs.writeFileSync(req.outFile, text, 'utf8') } catch (error) { console.log('${MARKER}' + text) }
console.log('DOUYIN_SEARCH_OK ' + text.length)
`
  writeFileSync(taskFile, taskScript, 'utf8')
  let result
  try {
    const wsl = isWsl()
    let winTask
    if (wsl) {
      const paths = prepareWslPaths(taskFile, outFile)
      winTask = paths.winTask
      // Replace the POSIX temp path inside the task script with the Windows UNC path
      // so the Windows-side ego nodejs process can write the output file.
      writeFileSync(taskFile, taskScript.replace(JSON.stringify(outFile), JSON.stringify(paths.winOut)), 'utf8')
    }
    result = spawnEgoNodejs(taskFile, wsl ? { wsl: true, winTask } : { wsl: false })
    if (result.error) throw result.error
    if (existsSync(outFile) && readFileSync(outFile, 'utf8').trim() !== '') {
      process.stdout.write(readFileSync(outFile, 'utf8'))
      return
    }
    const combined = `${result.stdout || ''}\n${result.stderr || ''}`
    const index = combined.indexOf(MARKER)
    if (index >= 0) {
      const rest = combined.slice(index + MARKER.length)
      process.stdout.write(rest.split('\n')[0] + '\n')
      return
    }
    throw new Error(`ego-search: ego-browser 没有返回搜索结果（退出码 ${String(result.status)}）：${combined.trim().slice(-2500)}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function isMainModule() {
  if (process.argv[1] === undefined) return false
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  })
}
