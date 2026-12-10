// APK 体积门（决策 B，用户 2026-12-10 批准）：单 ABI 压缩打包产物 ≤110MiB。
// 门值单一来源 = gradle.properties dsh.apkSizeGateMiB；Gradle check<Variant>ApkSizeGate 任务在
// assemble 完成后调用本脚本，超限 exit 1 并打印实测/门值/决策依据（fail loud）。
// 零依赖。用法：node apk-size-gate.mjs <apk> [gateMiB]；省略 gateMiB 时读同目录 gradle.properties。
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const MIB = 1024 * 1024

/**
 * 从 gradle.properties 文本解析门值（MiB）。
 * @param {string} propertiesText gradle.properties 全文。
 * @returns {number} 正整数门值。
 * @throws 缺失或非正整数时抛错（配置错误 fail loud，不静默放行）。
 */
export function readGateMiB(propertiesText) {
  const match = /^dsh\.apkSizeGateMiB=(\d+)$/m.exec(propertiesText)
  const value = match ? Number(match[1]) : 0
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error('apk-size-gate: gradle.properties dsh.apkSizeGateMiB 必须是正整数（MiB）')
  }
  return value
}

/**
 * 体积判定：≤ 门值通过。
 * @param {number} bytes APK 字节数。
 * @param {number} gateMiB 门值（MiB）。
 * @returns {string|null} 通过返回 null；否则返回含实测/门值/决策依据的错误消息。
 */
export function checkApkSize(bytes, gateMiB) {
  if (bytes <= gateMiB * MIB) return null
  return `APK 体积门超限：实测 ${(bytes / MIB).toFixed(1)}MiB（${bytes} bytes）> 门值 ${gateMiB}MiB。` +
    '决策依据（2026-12-10 批准）：GeckoView libxul 压缩内 ~71MB + omni.ja 主导，arm64 压缩打包实测 101.4MiB。' +
    '超限先查是否传了 -Pdsh.legacyPackaging=false 或引入第二 ABI；抬门值须用户批准并走 PR 改 gradle.properties。'
}

/** CLI：断言一个 APK 产物 ≤ 门值，超限 exit 1。 */
function main() {
  const [apkPath, gateArg] = process.argv.slice(2)
  if (!apkPath) {
    console.error('usage: node apk-size-gate.mjs <apk> [gateMiB]')
    process.exit(2)
  }
  const gateMiB = gateArg !== undefined
    ? Number(gateArg)
    : readGateMiB(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'gradle.properties'), 'utf8'))
  if (!Number.isSafeInteger(gateMiB) || gateMiB <= 0) {
    console.error('apk-size-gate: gateMiB 必须是正整数（MiB）')
    process.exit(2)
  }
  if (!existsSync(apkPath)) {
    console.error(`apk-size-gate: APK 不存在：${apkPath}`)
    process.exit(1)
  }
  const bytes = statSync(apkPath).size
  const failure = checkApkSize(bytes, gateMiB)
  if (failure) {
    console.error(failure)
    process.exit(1)
  }
  console.log(`apk-size-gate: ${apkPath} ${(bytes / MIB).toFixed(1)}MiB ≤ ${gateMiB}MiB PASS`)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
