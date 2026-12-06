#!/usr/bin/env node
/**
 * 部署 pin 守卫：重启 / relink / switch 前校验三方一致。
 *
 *   已装 lib 版本 == profile package.json pin == base bundle（@sparkelf/dsh-plus
 *   的 dshPlus.profile.dependencies）pin
 *
 * 背景（2026-12-05 事故）：release plus-128 的 node_modules 曾回退到旧 pin
 * （bot-agent alpha.135 / knowledge-base 0.6.32），3080 侧边栏 icon 随之回退。
 * 根因是「手补 libs 不改 pin」：pin 是部署权威，relink / 重启 accept 会按 pin
 * 恢复 libs，任何绕过 pin 的手补都会被冲掉。本守卫把三方一致变成前置闸门：
 * 不一致即拒绝继续并告警，修复必须走「发包 → 更新 pin → 按 pin 落 libs」。
 *
 * 用法：
 *   node /root/.dsh/check-deploy-pins.mjs [--profile <path>] [--json]
 *   --profile  默认 $DSH_HOME/profiles/plus（符号链接自动解析）
 *   --json     机器可读输出
 * 退出码：0 一致；1 存在不一致；2 profile 不可读。
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const dshHome = process.env.DSH_HOME || '/root/.dsh'
const repoRoot = process.env.DSH_PLUS_REPO || '/root/projects/deepseek-harness-plus'
const argv = process.argv.slice(2)
const json = argv.includes('--json')
const profileArgIndex = argv.indexOf('--profile')
const profileLink = profileArgIndex !== -1 ? argv[profileArgIndex + 1] : path.join(dshHome, 'profiles', 'plus')

function fail(message) {
  console.error(`[pin-guard] ${message}`)
  process.exit(2)
}

let profileDir
try {
  profileDir = fs.realpathSync(profileLink)
} catch {
  fail(`profile 路径不可解析: ${profileLink}`)
}
const manifestPath = path.join(profileDir, 'package.json')
let manifest
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
} catch (error) {
  fail(`profile package.json 不可读: ${manifestPath} (${error.message})`)
}

/** 解析依赖 specifier：普通精确版本或 npm:@scope/name@version 别名。 */
function parseSpecifier(key, specifier) {
  if (typeof specifier !== 'string') return null
  if (specifier.startsWith('npm:')) {
    const body = specifier.slice(4)
    const at = body.lastIndexOf('@')
    if (at <= 0) return null
    return { name: body.slice(0, at), version: body.slice(at + 1), dir: key }
  }
  if (!key.startsWith('@sparkelf/')) return null
  if (!/^\d/.test(specifier)) return null
  return { name: key, version: specifier, dir: key }
}

function installedVersion(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(profileDir, 'node_modules', dir, 'package.json'), 'utf8')).version
  } catch {
    return null
  }
}

const bundleManifestPath = path.join(profileDir, 'node_modules', '@sparkelf', 'dsh-plus', 'package.json')
let bundlePins = {}
let bundleVersion = null
try {
  const bundleManifest = JSON.parse(fs.readFileSync(bundleManifestPath, 'utf8'))
  bundleVersion = bundleManifest.version
  bundlePins = bundleManifest.dshPlus?.profile?.dependencies ?? {}
} catch {
  console.error('[pin-guard] 告警：profile 内 @sparkelf/dsh-plus 不可读，无法核对 base bundle pin')
}

/** 从 bundle 清单取 pin：先按真实包名，再按别名 key；值可能是 npm: 别名。 */
function bundlePinFor(name, dir) {
  const raw = bundlePins[name] ?? bundlePins[dir]
  if (typeof raw !== 'string') return undefined
  if (raw.startsWith('npm:')) {
    const at = raw.lastIndexOf('@')
    return at > 0 ? raw.slice(at + 1) : undefined
  }
  return raw
}

const results = []
for (const [key, specifier] of Object.entries(manifest.dependencies ?? {})) {
  const parsed = parseSpecifier(key, specifier)
  if (!parsed) continue
  const installed = installedVersion(parsed.dir)
  const bundlePin = parsed.name === '@sparkelf/dsh-plus' ? undefined : bundlePinFor(parsed.name, parsed.dir)
  const problems = []
  if (installed === null) problems.push('lib 缺失')
  else if (installed !== parsed.version) problems.push(`lib ${installed} != profile pin ${parsed.version}`)
  if (bundlePin !== undefined && parsed.version !== bundlePin) problems.push(`profile pin ${parsed.version} != bundle pin ${bundlePin}`)
  if (bundlePin !== undefined && installed !== null && installed !== bundlePin) problems.push(`lib ${installed} != bundle pin ${bundlePin}`)
  results.push({ package: parsed.name, dir: parsed.dir, profilePin: parsed.version, installed, bundlePin: bundlePin ?? null, ok: problems.length === 0, problems })
}

const bad = results.filter((r) => !r.ok)
const extra = []
const readText = (p) => { try { return fs.readFileSync(p, 'utf8') } catch { return null } }
for (const pkg of ['dsh-client-ui-brand-official', 'dsh-client-ui-layout', 'dsh-client-ui-sidebar']) {
  const lib = readText(path.join(profileDir, 'node_modules', '@deepseek-ai', pkg, 'lib', 'client.js'))
  if (lib === null) { extra.push(`${pkg}: lib 缺失`); continue }
  if (/process\.env\.DSH_CLIENT_BUILD_PROFILE/.test(lib)) {
    extra.push(`${pkg}: client lib 未 bake 官方构建 env（裸 tsdown 重建）；用 base scripts/rebuild-client.mjs 重建`)
  }
}
const profPkg = JSON.parse(readText(path.join(profileDir, 'package.json')) ?? '{}')
const bundles = profPkg?.dsh?.profile?.bundles ?? []
if (!bundles.includes('@deepseek-ai/dsh-client-ui-brand-official') && !bundles.includes('@deepseek-ai/dsh-web-app')) {
  extra.push('profile bundles 缺 brand occupant（ui-brand-official 或 web-app）')
}
const CRITICAL_INSERTS = ['web-runtime-compat', 'plus-session-query-tool', 'plus-skill-center', 'plus-bot-agent', 'plus-backup', 'web-search-mixed']
const CRITICAL_IDS = ['session-query-sqlite', ...CRITICAL_INSERTS, 'time-context', 'schedule', 'ui-schedule']
const jsTag = { tag: 'tag:yaml.org,2002:js', resolve: (value) => String(value) }
let yamlLib = null
try { yamlLib = createRequire(path.join(profileDir, 'package.json'))('yaml') } catch (_error) { /* 下方按缺失告警 */ }
function parsePatch(file) {
  const text = readText(file)
  if (text === null || yamlLib === null) return null
  try {
    const doc = yamlLib.parse(text, { customTags: [jsTag] })
    return Array.isArray(doc) ? doc : null
  } catch { return null }
}
const bundlePatchPath = path.join(profileDir, 'node_modules', '@sparkelf', 'dsh-plus', 'cordis.patch.yml')
const bundlePatch = parsePatch(bundlePatchPath)
if (yamlLib === null) extra.push('profile 内 yaml 库不可读，无法结构化校验 bundle patch 关键行')
if (bundlePatch === null) {
  extra.push(`dsh-plus bundle patch 不可解析或缺失: ${bundlePatchPath}`)
} else {
  const inserted = new Set(bundlePatch.filter(e => e && Array.isArray(e.insert)).flatMap(e => e.insert.map(i => i && i.id)))
  for (const id of CRITICAL_INSERTS) if (!inserted.has(id)) extra.push(`dsh-plus bundle patch 缺 insert 关键行 ${id}`)
  const BRAND = '@deepseek-ai/dsh-client-ui-brand-official'
  const insertNames = (patch) => (patch ?? []).filter(e => e && Array.isArray(e.insert)).flatMap(e => e.insert.map(i => i && i.name))
  const webAppPatch = parsePatch(path.join(profileDir, 'node_modules', '@deepseek-ai', 'dsh-web-app', 'cordis.patch.yml'))
  const profilePatchEarly = parsePatch(path.join(profileDir, 'cordis.patch.yml'))
  const brandMounts = [...insertNames(bundlePatch), ...insertNames(webAppPatch), ...insertNames(profilePatchEarly)].filter(n => n === BRAND).length
  if (brandMounts !== 1) extra.push(`brand occupant 挂载 ${brandMounts} 次（须唯一，web-app bundle 拥有）`)
  const byId = new Map(bundlePatch.filter(e => e && e.id).map(e => [e.id, e]))
  for (const id of ['time-context', 'schedule', 'ui-schedule']) {
    if (byId.get(id)?.disabled !== false) extra.push(`dsh-plus bundle patch 未启用 ${id}（disabled 须为 false）`)
  }
  const toolRow = byId.get('plus-session-query-tool')
  if (!(toolRow && typeof toolRow.config?.searchTimeoutMs === 'number' && toolRow.config.searchTimeoutMs > 0)) {
    extra.push('dsh-plus bundle patch 缺 plus-session-query-tool 的 searchTimeoutMs 配置')
  }
  const profilePatch = parsePatch(path.join(profileDir, 'cordis.patch.yml')) ?? []
  const homePatch = parsePatch(path.join(dshHome, 'cordis.patch.yml')) ?? []
  let sqConfig = byId.get('session-query-sqlite')?.config
  for (const layer of [profilePatch, homePatch]) {
    const row = layer.find(e => e && e.id === 'session-query-sqlite')
    if (row?.config !== undefined) sqConfig = row.config
    for (const e of layer) {
      if (e && e.id && CRITICAL_IDS.includes(e.id) && e.disabled === true) extra.push(`后续层关闭了关键行 ${e.id}`)
    }
  }
  if (!(sqConfig && typeof sqConfig.path === 'string' && sqConfig.path.includes('storages/session-query.sqlite'))) {
    extra.push('session-query-sqlite 有效配置缺持久 path（storages/session-query.sqlite）')
  }
  if (!(sqConfig && ['first-search', 'startup'].includes(sqConfig.openAt))) {
    extra.push('session-query-sqlite 有效配置 openAt 须为 first-search/startup（never 会禁用搜索）')
  }
}
const masterPatch = parsePatch(path.join(repoRoot, 'packages', 'bundle', 'plus', 'cordis.patch.yml'))
if (masterPatch !== null) {
  const masterInserted = new Set(masterPatch.filter(e => e && Array.isArray(e.insert)).flatMap(e => e.insert.map(i => i && i.id)))
  for (const id of CRITICAL_INSERTS) if (!masterInserted.has(id)) extra.push(`dev master bundle patch 缺 insert 关键行 ${id}（发布源漂移）`)
} else if (readText(path.join(repoRoot, 'packages', 'bundle', 'plus', 'cordis.patch.yml')) !== null) {
  extra.push('dev master bundle patch 不可解析（发布源结构损坏，禁止据此发布 dsh-plus）')
}
if (json) {
  console.log(JSON.stringify({ profileDir, bundleVersion, checked: results.length, mismatches: bad.length, extra, results }, null, 2))
} else {
  console.log(`[pin-guard] profile=${profileDir} bundle=@sparkelf/dsh-plus@${bundleVersion ?? '缺失'} 校验 ${results.length} 个 @sparkelf 包`)
  for (const r of bad) console.error(`[pin-guard] 告警 不一致: ${r.package} —— ${r.problems.join('；')}`)
  for (const e of extra) console.error(`[pin-guard] 告警 构建/挂载: ${e}`)
  const refused = bad.length + extra.length
  console.log(refused === 0 ? '[pin-guard] PASS：lib == profile pin == base bundle pin；构建 env/brand/patch 关键行 OK' : `[pin-guard] REFUSED：${refused} 项不一致，禁止重启/relink；按「发包→更新 pin→按 pin 落 libs」或 rebuild-client.mjs 修复`)
}
process.exit(bad.length + extra.length === 0 ? 0 : 1)
