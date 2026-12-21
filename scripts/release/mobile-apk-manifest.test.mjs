// mobile-apk-manifest focused test（零依赖，node --test scripts/release/mobile-apk-manifest.test.mjs）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { publishApk } from './mobile-apk-manifest.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'mobile-apk-manifest.mjs')

const fixture = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'apk-manifest-'))
  const apk = path.join(dir, 'app-debug.apk')
  writeFileSync(apk, Buffer.from('signed-apk-bytes'))
  return { dir, apk, out: path.join(dir, 'app') }
}

test('copies the APK, computes size and sha256, and writes latest.json atomically', () => {
  const { dir, apk, out } = fixture()
  try {
    const manifest = publishApk({
      apk,
      out,
      apkName: 'dsh-plus-personal-arm64-0.1.9.apk',
      versionCode: '10',
      versionName: '0.1.9',
      minVersionCode: '9',
      notes: '自动升级',
      publishedAt: '2026-12-21T00:00:00.000Z',
    })
    assert.equal(manifest.versionCode, 10)
    assert.equal(manifest.minVersionCode, 9)
    assert.equal(manifest.apk, 'dsh-plus-personal-arm64-0.1.9.apk')
    assert.equal(manifest.size, Buffer.byteLength('signed-apk-bytes'))
    assert.equal(manifest.sha256, createHash('sha256').update('signed-apk-bytes').digest('hex'))
    assert.equal(manifest.notes, '自动升级')
    assert.deepEqual(JSON.parse(readFileSync(path.join(out, 'latest.json'), 'utf8')), manifest)
    assert.equal(readFileSync(path.join(out, manifest.apk), 'utf8'), 'signed-apk-bytes')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('rejects unsafe names and impossible minVersionCode', () => {
  const { dir, apk, out } = fixture()
  try {
    assert.throws(() => publishApk({ apk, out, apkName: '../escape.apk', versionCode: '10', versionName: '0.1.9' }), /safe \*\.apk/)
    assert.throws(() => publishApk({ apk, out, apkName: 'notes.txt', versionCode: '10', versionName: '0.1.9' }), /safe \*\.apk/)
    assert.throws(() => publishApk({ apk, out, apkName: 'ok.apk', versionCode: '9', versionName: '0.1.9', minVersionCode: '10' }), /minVersionCode/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI prints the manifest and exits 1 on invalid arguments', () => {
  const { dir, apk, out } = fixture()
  try {
    const ok = spawnSync(process.execPath, [script, '--apk', apk, '--out', out, '--apk-name', 'a.apk', '--version-code', '10', '--version-name', '0.1.9'], { encoding: 'utf8' })
    assert.equal(ok.status, 0)
    assert.equal(JSON.parse(ok.stdout).versionCode, 10)
    const bad = spawnSync(process.execPath, [script, '--apk', apk, '--out', out, '--apk-name', '../a.apk', '--version-code', '10', '--version-name', '0.1.9'], { encoding: 'utf8' })
    assert.equal(bad.status, 1)
    assert.match(bad.stderr, /safe \*\.apk/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})