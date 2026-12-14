#!/usr/bin/env node
/**
 * 万相静态资产包独立发布线（release:assets）。
 *
 * 资产包 @sparkelf/dsh-vendor-assets 的发布节奏独立于 Plus 发行（pins 不变不发），不进
 * release-wave 的波成员派生；本入口复用 release-wave 的通用 attempt/syncMirror 助手。
 * 流程：资产线合同门 → npm pack → tarball 内容门（白名单＋解包逐文件 sha 复核＋无 workspace: 协议）
 * → publish → registry readback（versions/dist-tag/下载 tarball 逐字节比对）→ npmmirror sync。
 * 同版本重复发布（EPUBLISHCONFLICT/E409）视为已发布，继续 readback（幂等续跑）。
 *
 * Usage: node scripts/release/publish-assets.mjs [--tag latest] [--dry-run] [--skip-sync] [--registry <url>]
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { attempt, syncMirror } from './release-wave.mjs'
import { assertTarballNoWorkspace } from './plugins/workspace-protocol.mjs'
import { verifyVendorAssetsLine, PACKAGE_NAME } from '../verify-vendor-assets-line.mjs'
import { verifyVendorTree } from '../../assets/vendor-assets/scripts/provision-vendor-assets.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const rootDir = resolve(here, '../..')
const REGISTRY = process.env.DSH_PUBLISH_REGISTRY ?? 'https://registry.npmjs.org'
const PACKAGE_REL = 'assets/vendor-assets'
/** tarball 允许携带的顶层条目（package/ 之下）；payload 包不得夹带脚本或源码。README.i18n.yaml 是 npm 自动附带的 README 族配对记录（cockpit 先例）。 */
const ALLOWED_TOP_LEVEL = new Set(['package.json', 'vendor', 'README.md', 'README.zh.md', 'README.i18n.yaml', 'THIRD_PARTY_NOTICES.md'])
const REQUIRED_FILES = ['package.json', 'README.md', 'README.zh.md', 'THIRD_PARTY_NOTICES.md', 'vendor/manifest.json']

const sha256Hex = (buffer) => createHash('sha256').update(buffer).digest('hex')

/** 读取 npm pack --json 输出尾部的 JSON 块（pack 日志行可能先于 JSON 打印）。 */
function parsePackJson(stdout) {
  const text = String(stdout).trim()
  try {
    return JSON.parse(text)
  } catch {
    // Fall through to the trailing-block scan.
  }
  const lines = text.split('\n')
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim()
    if (!line.startsWith('[') && !line.startsWith('{')) continue
    try {
      return JSON.parse(lines.slice(index).join('\n'))
    } catch {
      // Keep scanning; an earlier bracket may still open the real payload.
    }
  }
  throw new Error('publish-assets: npm pack --json printed no parsable JSON block')
}

/**
 * tarball 内容门：白名单、必需文件、manifest 与提交字节一致、解包树逐文件 sha 复核、无 workspace: 协议。
 * @param {string} tarball - 本地 pack 产物路径。
 * @param {string} packageDir - 包目录（读提交的 package.json 与 vendor/manifest.json 比对）。
 * @returns {{name: string, version: string, files: number, bytes: number}} 复核统计。
 */
export function inspectAssetsTarball(tarball, packageDir) {
  const scratch = mkdtempSync(join(tmpdir(), 'publish-assets-inspect-'))
  try {
    execFileSync('tar', ['-xzf', tarball, '-C', scratch])
    const entries = execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' }).split('\n').filter((entry) => entry !== '')
    const carried = entries.filter((entry) => entry.startsWith('package/')).map((entry) => entry.slice('package/'.length))
    for (const entry of carried) {
      const top = entry.split('/')[0]
      if (!ALLOWED_TOP_LEVEL.has(top)) {
        throw new Error(`publish-assets: tarball 夹带白名单外条目 ${entry}（允许：${[...ALLOWED_TOP_LEVEL].join(', ')}）`)
      }
    }
    for (const required of REQUIRED_FILES) {
      if (!carried.includes(required)) throw new Error(`publish-assets: tarball 缺必需文件 ${required}`)
    }
    const packedManifest = JSON.parse(readFileSync(join(scratch, 'package/package.json'), 'utf8'))
    const sourceManifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))
    if (packedManifest.name !== sourceManifest.name || packedManifest.version !== sourceManifest.version) {
      throw new Error(`publish-assets: tarball 内 name/version 与包目录不一致：${packedManifest.name}@${packedManifest.version}`)
    }
    const packedVendorManifest = JSON.parse(readFileSync(join(scratch, 'package/vendor/manifest.json'), 'utf8'))
    const committedVendorManifest = JSON.parse(readFileSync(join(packageDir, 'vendor/manifest.json'), 'utf8'))
    if (JSON.stringify(packedVendorManifest) !== JSON.stringify(committedVendorManifest)) {
      throw new Error('publish-assets: tarball 内 vendor/manifest.json 与提交字节不一致')
    }
    const { count, totalBytes } = verifyVendorTree(join(scratch, 'package/vendor'), packedVendorManifest)
    assertTarballNoWorkspace(tarball)
    return { name: packedManifest.name, version: packedManifest.version, files: count, bytes: totalBytes }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/**
 * registry readback：versions 含目标版本、dist-tag 指向它、下载 tarball 与本地逐字节一致且树复核通过。
 * @param {{name: string, version: string}} member - 发布成员。
 * @param {string} tag - dist-tag。
 * @param {string} localTarball - 本地 pack 产物（比对基准）。
 * @param {object} opts - packageDir/registry/attempt/timeout/poll/sleep 注入。
 * @returns {Promise<{ok: boolean, detail?: string}>} readback 结果。
 */
export async function readbackAssets(member, tag, localTarball, opts = {}) {
  const { packageDir, registry = REGISTRY, attempt: tryAttempt = attempt, timeout = 15 * 60_000, poll = 15_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = opts
  const deadline = Date.now() + timeout
  let served = false
  for (;;) {
    const result = tryAttempt('npm', ['view', member.name, 'versions', '--json', '--registry', registry])
    if (result.status === 0) {
      try {
        const parsed = JSON.parse(result.stdout)
        const versions = Array.isArray(parsed) ? parsed.map(String) : typeof parsed === 'string' ? [parsed] : []
        served = versions.includes(member.version)
      } catch { served = false }
    }
    if (served || Date.now() >= deadline) break
    await sleep(poll)
  }
  if (!served) return { ok: false, detail: `registry 未在时限内服务 ${member.name}@${member.version}` }
  const tagResult = tryAttempt('npm', ['view', member.name, `dist-tags.${tag}`, '--registry', registry])
  if (tagResult.status !== 0 || tagResult.stdout.trim() !== member.version) {
    return { ok: false, detail: `dist-tags.${tag}=${tagResult.stdout.trim()} != ${member.version}` }
  }
  const scratch = mkdtempSync(join(tmpdir(), 'publish-assets-readback-'))
  try {
    const fetched = tryAttempt('npm', ['pack', `${member.name}@${member.version}`, '--pack-destination', scratch, '--registry', registry])
    if (fetched.status !== 0) return { ok: false, detail: `registry tarball 拉取失败：${fetched.stderr || fetched.stdout}` }
    const tarball = readdirSync(scratch).find((name) => name.endsWith('.tgz'))
    if (!tarball) return { ok: false, detail: 'registry tarball 拉取未产出 .tgz' }
    const downloaded = join(scratch, tarball)
    if (sha256Hex(readFileSync(downloaded)) !== sha256Hex(readFileSync(localTarball))) {
      return { ok: false, detail: 'registry 服务的 tarball 与本地 pack 产物 sha256 不一致' }
    }
    const inspected = inspectAssetsTarball(downloaded, packageDir)
    return { ok: true, detail: `${inspected.files} files, ${inspected.bytes} bytes served identical` }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/**
 * 编排资产包发布；registry 操作经注入 attempt（spec 不真发布）。
 * @param {object} opts - root/tag/dryRun/skipSync/registry/attempt/syncOpts/log/readback 参数。
 * @returns {Promise<{status: string, member?: object, detail?: string}>} 发布结果。
 */
export async function orchestrateAssets(opts = {}) {
  const {
    root = rootDir, tag = 'latest', dryRun = false, skipSync = false, registry = REGISTRY,
    attempt: tryAttempt = attempt, syncOpts = {}, log = console.log,
    readbackTimeout, readbackPoll, sleep,
  } = opts
  const packageDir = resolve(root, PACKAGE_REL)
  const { problems } = verifyVendorAssetsLine(root)
  if (problems.length > 0) {
    return { status: 'failed', detail: `资产线合同门未过：${problems.join('; ')}` }
  }
  const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))
  if (manifest.name !== PACKAGE_NAME) return { status: 'failed', detail: `包名应为 ${PACKAGE_NAME}` }
  const member = { name: manifest.name, version: manifest.version }

  const scratch = mkdtempSync(join(tmpdir(), 'publish-assets-'))
  let tarball
  let succeeded = false
  try {
    const packOutput = execFileSync('npm', ['pack', '--json', '--pack-destination', scratch], { cwd: packageDir, encoding: 'utf8' })
    const packed = parsePackJson(packOutput)
    const entries = Array.isArray(packed) ? packed : Object.values(packed)
    const filename = entries[0]?.filename
    if (typeof filename !== 'string') throw new Error('publish-assets: npm pack printed no filename')
    tarball = join(scratch, basename(filename))
    const inspected = inspectAssetsTarball(tarball, packageDir)
    log(`publish-assets: verified ${inspected.name}@${inspected.version} (${inspected.files} files, ${inspected.bytes} bytes) -> ${basename(tarball)}`)
    if (dryRun) {
      log('publish-assets: --dry-run, not publishing')
      succeeded = true
      return { status: 'dry-run', member }
    }
    const published = tryAttempt('npm', ['publish', tarball, '--access', 'public', '--tag', tag, '--registry', registry])
    if (published.status !== 0) {
      const text = `${published.stderr}\n${published.stdout}`
      if (/EPUBLISHCONFLICT|E409|cannot publish over/i.test(text)) {
        log(`publish-assets: ${member.name}@${member.version} already published; continuing to readback`)
      } else {
        throw new Error(`npm publish 失败 exit ${published.status}: ${text.trim()}`)
      }
    } else {
      log(`publish-assets: published ${member.name}@${member.version}`)
    }
    const readback = await readbackAssets(member, tag, tarball, { packageDir, registry, attempt: tryAttempt, timeout: readbackTimeout, poll: readbackPoll, sleep })
    if (!readback.ok) {
      return { status: 'readback-failed', member, detail: readback.detail }
    }
    log(`publish-assets: readback ok (${readback.detail})`)
    if (!skipSync) {
      const sync = await syncMirror([member.name], syncOpts)
      for (const row of sync) log(`publish-assets: npmmirror sync ${row.name} ${row.ok ? 'ok' : `FAILED (${row.error ?? row.status})`}`)
    }
    succeeded = true
    return { status: 'complete', member }
  } catch (error) {
    return { status: 'failed', detail: String(error?.message ?? error) }
  } finally {
    // 失败保留产物供定位；成功清理 scratch（tarball 在其内）。
    if (succeeded || tarball === undefined) rmSync(scratch, { recursive: true, force: true })
    else log(`publish-assets: scratch kept for inspection: ${scratch}`)
  }
}

function parseArgs(argv) {
  const opts = {}
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--tag') { opts.tag = argv[++index]; index += 1; continue }
    if (arg === '--registry') { opts.registry = argv[++index]; index += 1; continue }
    if (arg === '--dry-run') { opts.dryRun = true; continue }
    if (arg === '--skip-sync') { opts.skipSync = true; continue }
    throw new Error('publish-assets: unknown option ' + arg)
  }
  return opts
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  orchestrateAssets(parseArgs(process.argv.slice(2))).then((result) => {
    if (result.status !== 'complete' && result.status !== 'dry-run') {
      console.error(`publish-assets: ${result.status}: ${result.detail ?? ''}`)
      process.exit(1)
    }
  }).catch((error) => {
    console.error('publish-assets: ' + String(error?.message ?? error))
    process.exit(1)
  })
}