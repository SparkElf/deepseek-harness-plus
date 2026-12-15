#!/usr/bin/env node
/**
 * mirror 底座指纹：官方 tagCommit＋dsh-source 补丁集＋dsh-plus-build 签名＋Node ABI 的 sha256。
 * dsh-plus-mirror 的 --reuse-from 校验与「base 不变强制复用」守卫共用本单一权威；spec 直接 import
 * computeBaseFingerprint 构造匹配/不匹配夹具，不再复制算法。
 *
 * 用法：node mirror-base-fingerprint.mjs <plusRepo> <tag> <tagCommit> <buildScript>
 * 输出：指纹 JSON（version/tag/tagCommit/nodeAbi/buildScriptSha256/patchSetSha256/baseSignature）。
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 计算底座指纹。补丁集只收 dsh-source 类（npm 第三方补丁不进底座指纹），按相对路径排序后
 * 逐文件 sha256，保证与补丁目录枚举顺序无关。
 * @param {{plusRepo: string, tag: string, tagCommit: string, buildScript: string}} input
 * @returns {{version: number, tag: string, tagCommit: string, nodeAbi: string, buildScriptSha256: string, patchSetSha256: string, baseSignature: string}}
 */
export function computeBaseFingerprint({ plusRepo, tag, tagCommit, buildScript }) {
  const npmPatchDir = join(plusRepo, 'patches', 'npm')
  const patchFiles = []
  if (existsSync(npmPatchDir)) {
    for (const entry of readdirSync(npmPatchDir).sort()) {
      const manifestPath = join(npmPatchDir, entry, 'package.json')
      if (!existsSync(manifestPath)) continue
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      if (manifest?.dshPatch?.variants?.[0]?.target?.kind !== 'dsh-source') continue
      patchFiles.push(`patches/npm/${entry}/package.json`)
      const patchesDir = join(npmPatchDir, entry, 'patches')
      if (existsSync(patchesDir)) {
        for (const patch of readdirSync(patchesDir).filter(file => file.endsWith('.patch')).sort()) {
          patchFiles.push(`patches/npm/${entry}/patches/${patch}`)
        }
      }
    }
  }
  const patchHash = createHash('sha256')
  for (const rel of patchFiles.sort()) {
    patchHash.update(rel).update('\0').update(readFileSync(join(plusRepo, rel)))
  }
  const patchSetSha256 = patchHash.digest('hex')
  const buildScriptSha256 = createHash('sha256').update(readFileSync(buildScript)).digest('hex')
  const payload = {
    version: 1,
    tag,
    tagCommit,
    nodeAbi: process.versions.modules,
    buildScriptSha256,
    patchSetSha256,
  }
  const baseSignature = createHash('sha256').update(JSON.stringify(payload)).digest('hex')
  return { ...payload, baseSignature }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [plusRepo, tag, tagCommit, buildScript] = process.argv.slice(2)
  if (!plusRepo || !tag || !tagCommit || !buildScript) {
    console.error('usage: mirror-base-fingerprint.mjs <plusRepo> <tag> <tagCommit> <buildScript>')
    process.exit(2)
  }
  process.stdout.write(`${JSON.stringify(computeBaseFingerprint({ plusRepo, tag, tagCommit, buildScript }), null, 2)}\n`)
}
