#!/usr/bin/env node
/**
 * 部署 pin 守卫：重启 / relink / switch 前校验三方一致。
 *
 *   已装 lib 版本满足 profile package.json 的 pin（精确版本或 semver 范围），
 *   且 profile pin 与 base bundle（@sparkelf/dsh-plus 的
 *   dshPlus.profile.dependencies 或 dependencies）声明的 pin 等价。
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
import { fileURLToPath } from 'node:url'

/**
 * 解析依赖 specifier：普通版本/范围或 npm:@scope/name@version 别名。
 * @param {string} key - profile dependencies 的键（安装目录名）。
 * @param {unknown} specifier - 声明的依赖 specifier。
 * @returns {{ name: string, version: string, dir: string } | null} 解析结果；不参与校验时为 null。
 */
export function parseSpecifier(key, specifier) {
  if (typeof specifier !== 'string') return null
  if (specifier.startsWith('npm:')) {
    const body = specifier.slice(4)
    const at = body.lastIndexOf('@')
    if (at <= 0) return null
    return { name: body.slice(0, at), version: body.slice(at + 1), dir: key }
  }
  if (!key.startsWith('@sparkelf/')) return null
  return { name: key, version: specifier, dir: key }
}

/** 取直接 specifier 或 npm: 别名包装内的版本/范围部分。 */
function pinVersionOf(raw) {
  if (typeof raw !== 'string') return undefined
  if (!raw.startsWith('npm:')) return raw
  const body = raw.slice(4)
  const at = body.lastIndexOf('@')
  return at > 0 ? body.slice(at + 1) : undefined
}

/**
 * 从已安装 base bundle 清单取 pin：兼容旧的 dshPlus.profile.dependencies 精确表与
 * 原生对齐后的 dependencies 范围表，先按真实包名、再按别名键或别名目标查找。
 * @param {Record<string, any> | null} bundleManifest - 已安装 @sparkelf/dsh-plus 的 package.json。
 * @param {string} name - 真实包名。
 * @param {string} dir - profile 依赖键（安装目录名）。
 * @returns {string | undefined} 去 npm: 包装后的精确版本或范围。
 */
export function bundlePinFor(bundleManifest, name, dir) {
  const tables = [
    bundleManifest?.dshPlus?.profile?.dependencies,
    bundleManifest?.dependencies,
  ].filter(table => table !== null && typeof table === 'object' && !Array.isArray(table))
  for (const table of tables) {
    const raw = table[name] ?? table[dir]
    if (typeof raw === 'string') return pinVersionOf(raw)
  }
  for (const table of tables) {
    for (const raw of Object.values(table)) {
      if (typeof raw !== 'string' || !raw.startsWith('npm:')) continue
      const body = raw.slice(4)
      const at = body.lastIndexOf('@')
      if (at > 0 && body.slice(0, at) === name) return body.slice(at + 1)
    }
  }
  return undefined
}

function pinSatisfies(semver, installed, spec) {
  if (installed === null || installed === undefined) return false
  if (semver === null) return installed === spec
  if (semver.valid(spec) !== null) return installed === spec
  if (semver.validRange(spec) === null) return false
  return semver.satisfies(installed, spec)
}

function pinsEquivalent(semver, left, right) {
  if (left === right) return true
  if (semver === null) return false
  if (semver.valid(left) !== null || semver.valid(right) !== null) return false
  const leftRange = semver.validRange(left)
  return leftRange !== null && leftRange === semver.validRange(right)
}

function isVersionSpecifier(semver, spec) {
  if (semver === null) return false
  return semver.valid(spec) !== null || semver.validRange(spec) !== null
}

/**
 * 校验 profile 清单里的 @sparkelf 包与 npm 别名依赖。
 * @param {object} options - 校验输入。
 * @param {object} options.manifest - profile package.json。
 * @param {object | null} options.bundleManifest - 已安装 @sparkelf/dsh-plus 的 package.json。
 * @param {function(string): string | null} options.installedVersion - 按安装目录取已装版本。
 * @param {any} options.semver - semver 库。
 * @returns {Array<object>} 每个包的校验结果。
 */
export function evaluatePins({ manifest, bundleManifest, installedVersion, semver }) {
  const results = []
  for (const [key, specifier] of Object.entries(manifest.dependencies ?? {})) {
    const parsed = parseSpecifier(key, specifier)
    if (!parsed) continue
    if (semver !== null && !isVersionSpecifier(semver, parsed.version)) continue
    const installed = installedVersion(parsed.dir)
    const bundlePin = parsed.name === '@sparkelf/dsh-plus' ? undefined : bundlePinFor(bundleManifest, parsed.name, parsed.dir)
    const problems = []
    if (installed === null || installed === undefined) {
      problems.push('lib 缺失')
    } else if (!pinSatisfies(semver, installed, parsed.version)) {
      const profileExact = semver !== null && semver.valid(parsed.version) !== null
      problems.push(profileExact
        ? `lib ${installed} != profile pin ${parsed.version}`
        : `lib ${installed} 不满足 profile pin ${parsed.version}`)
    }
    if (bundlePin !== undefined && !pinsEquivalent(semver, parsed.version, bundlePin)) {
      problems.push(`profile pin ${parsed.version} != bundle pin ${bundlePin}`)
    }
    if (bundlePin !== undefined && installed !== null && installed !== undefined && !pinSatisfies(semver, installed, bundlePin)) {
      const bundleExact = semver !== null && semver.valid(bundlePin) !== null
      problems.push(bundleExact
        ? `lib ${installed} != bundle pin ${bundlePin}`
        : `lib ${installed} 不满足 bundle pin ${bundlePin}`)
    }
    results.push({
      package: parsed.name,
      dir: parsed.dir,
      profilePin: parsed.version,
      installed: installed ?? null,
      bundlePin: bundlePin ?? null,
      ok: problems.length === 0,
      problems,
    })
  }
  return results
}

function main() {
  const dshHome = process.env.DSH_HOME || '/root/.dsh'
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

  let semverLib = null
  try { semverLib = createRequire(path.join(profileDir, 'package.json'))('semver') } catch { /* 下方按缺失告警 */ }
  if (semverLib === null) {
    try { semverLib = createRequire(import.meta.url)('semver') } catch { /* 下方按缺失告警 */ }
  }

  function installedVersion(dir) {
    try {
      return JSON.parse(fs.readFileSync(path.join(profileDir, 'node_modules', dir, 'package.json'), 'utf8')).version
    } catch {
      return null
    }
  }

  const bundleManifestPath = path.join(profileDir, 'node_modules', '@sparkelf', 'dsh-plus', 'package.json')
  let bundleManifest = null
  let bundleVersion = null
  try {
    bundleManifest = JSON.parse(fs.readFileSync(bundleManifestPath, 'utf8'))
    bundleVersion = bundleManifest.version
  } catch {
    console.error('[pin-guard] 告警：profile 内 @sparkelf/dsh-plus 不可读，无法核对 base bundle pin')
  }

  const results = evaluatePins({ manifest, bundleManifest, installedVersion, semver: semverLib })

  const bad = results.filter((r) => !r.ok)
  const extra = []
  if (semverLib === null) extra.push('profile 内 semver 库不可读，无法校验版本范围 pin')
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
  // 部署 pin 权威是 mirror 内已安装的 @sparkelf/dsh-plus（上方 bundlePatch 已校验
  // 其关键 insert 行）。切换时不读取开发主仓 working tree：主仓可能落后于已发布的
  // 发行版，据其判定「发布源漂移」会在 mirror 本身正确时误拒切换。发布源对齐由
  // 发布时的 verify-plus-governance 把关，不属于本部署守卫。
  if (json) {
    console.log(JSON.stringify({ profileDir, bundleVersion, checked: results.length, mismatches: bad.length, extra, results }, null, 2))
  } else {
    console.log(`[pin-guard] profile=${profileDir} bundle=@sparkelf/dsh-plus@${bundleVersion ?? '缺失'} 校验 ${results.length} 个 @sparkelf 包`)
    for (const r of bad) console.error(`[pin-guard] 告警 不一致: ${r.package} —— ${r.problems.join('；')}`)
    for (const e of extra) console.error(`[pin-guard] 告警 构建/挂载: ${e}`)
    const refused = bad.length + extra.length
    console.log(refused === 0 ? '[pin-guard] PASS：lib 满足 profile pin 与 base bundle pin；构建 env/brand/patch 关键行 OK' : `[pin-guard] REFUSED：${refused} 项不一致，禁止重启/relink；按「发包→更新 pin→按 pin 落 libs」或 rebuild-client.mjs 修复`)
  }
  process.exit(bad.length + extra.length === 0 ? 0 : 1)
}

const invokedPath = process.argv[1] === undefined
  ? null
  : (() => {
      try { return fs.realpathSync(process.argv[1]) } catch { return path.resolve(process.argv[1]) }
    })()
let modulePath = fileURLToPath(import.meta.url)
try { modulePath = fs.realpathSync(modulePath) } catch { /* keep the URL path */ }
if (invokedPath === modulePath) main()
