// APK 体积门 focused 测试（零依赖，node --test mobile/android/apk-size-gate.test.mjs）。
// 断言：①提交门值=已批 110MiB 且非法配置拒；②边界行为（恰好 110MiB 过 / +1 byte 拒并带决策依据）；
// ③CLI 行为（稀疏夹具超限 exit 1 / 未超 exit 0 / 省略门值读 gradle.properties）；
// ④构建接线（legacyPackaging 默认压缩、门任务 finalizedBy assemble）与 README 披露。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdtempSync, truncateSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readGateMiB, checkApkSize } from './apk-size-gate.mjs'

const androidDir = path.dirname(fileURLToPath(import.meta.url))
const MIB = 1024 * 1024
const script = path.join(androidDir, 'apk-size-gate.mjs')
const properties = readFileSync(path.join(androidDir, 'gradle.properties'), 'utf8')
const gradleKts = readFileSync(path.join(androidDir, 'app/build.gradle.kts'), 'utf8')
const readme = readFileSync(path.join(androidDir, 'README.md'), 'utf8')

test('committed gate value is the approved 110MiB', () => {
  assert.equal(readGateMiB(properties), 110)
})

test('readGateMiB rejects missing or non-positive gate values', () => {
  assert.throws(() => readGateMiB('org.gradle.jvmargs=-Xmx1800m\n'), /dsh\.apkSizeGateMiB/)
  assert.throws(() => readGateMiB('dsh.apkSizeGateMiB=0\n'), /dsh\.apkSizeGateMiB/)
})

test('size verdict boundary: exactly at gate passes, one byte over fails loud', () => {
  assert.equal(checkApkSize(110 * MIB, 110), null)
  const failure = checkApkSize(110 * MIB + 1, 110)
  assert.match(failure, /APK 体积门超限/)
  assert.match(failure, /门值 110MiB/)
  assert.match(failure, /115343361 bytes/)
  assert.match(failure, /legacyPackaging/)
})

test('CLI: oversized sparse APK exits 1 with the gate message, undersized exits 0', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'apk-size-gate-'))
  try {
    const over = path.join(dir, 'over.apk')
    writeFileSync(over, '')
    truncateSync(over, 111 * MIB)
    const rejected = spawnSync(process.execPath, [script, over, '110'], { encoding: 'utf8' })
    assert.equal(rejected.status, 1)
    assert.match(rejected.stderr, /APK 体积门超限/)
    const under = path.join(dir, 'under.apk')
    writeFileSync(under, '')
    truncateSync(under, 101 * MIB)
    const accepted = spawnSync(process.execPath, [script, under, '110'], { encoding: 'utf8' })
    assert.equal(accepted.status, 0)
    assert.match(accepted.stdout, /PASS/)
    // 省略 gateMiB 时读提交的 gradle.properties（110MiB）。
    const defaulted = spawnSync(process.execPath, [script, over], { encoding: 'utf8' })
    assert.equal(defaulted.status, 1)
    assert.match(defaulted.stderr, /门值 110MiB/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('build wiring: compressed packaging by default and gate finalizedBy assemble', () => {
  assert.match(gradleKts, /val legacyPackaging = \(project\.findProperty\("dsh\.legacyPackaging"\) as String\?\) != "false"/)
  assert.match(gradleKts, /SingleArtifact\.APK/)
  assert.match(gradleKts, /tasks\.register<Exec>\("check\$\{variantName\}ApkSizeGate"\)/)
  assert.match(gradleKts, /apk-size-gate\.mjs/)
  assert.match(gradleKts, /finalizedBy\(gateTask\)/)
})

test('README discloses the gate value, measured size, and install footprint', () => {
  assert.match(readme, /110MiB/)
  assert.match(readme, /101\.4MiB/)
  assert.match(readme, /190MB/)
})
