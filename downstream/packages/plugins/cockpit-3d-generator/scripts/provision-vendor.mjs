#!/usr/bin/env node
/**
 * Provision the pinned offline vendor bytes the cockpit skill inlines into its
 * single-file examples. Mirrors the workspace image's provision-vendor-assets
 * contract: fetch a pinned npm tarball from the configured registry (npmmirror at
 * build time), extract only the whitelisted distributable, record bytes/sha256 in
 * an immutable manifest, and verify the tree after writing. The bytes are committed
 * beside the skill so the fused examples are reproducible without a network fetch.
 *
 * Usage: node scripts/provision-vendor.mjs [--registry <url>] [--out <dir>]
 * Verify: node scripts/provision-vendor.mjs --verify [--out <dir>]
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url))
const DEFAULT_OUT = join(PACKAGE_ROOT, 'skills/cockpit-3d-generator/vendor')
const DEFAULT_REGISTRY = 'https://registry.npmmirror.com'

/** Pinned libraries the examples reference; only the distributable each needs is kept. */
export const VENDOR_LIBS = {
  three: { version: '0.128.0', files: { 'build/three.min.js': 'three.min.js' } },
  echarts: { version: '5.5.0', files: { 'dist/echarts.min.js': 'echarts.min.js' } },
  'echarts-gl': { version: '2.0.9', files: { 'dist/echarts-gl.min.js': 'echarts-gl.min.js' } },
  'chart.js': { version: '4.4.1', files: { 'dist/chart.umd.js': 'chart.umd.min.js' } },
  'deck.gl': { version: '8.9.36', files: { 'dist.min.js': 'deck.gl.min.js' } },
  lucide: { version: '0.460.0', files: { 'dist/umd/lucide.min.js': 'lucide.min.js' } },
}

const sha256Hex = (buffer) => createHash('sha256').update(buffer).digest('hex')

function fetchPackage(libName, version, registry, workDir) {
  const packDir = mkdtempSync(join(workDir, 'pack-'))
  const packed = spawnSync('npm', [
    'pack', `${libName}@${version}`, '--pack-destination', packDir, '--registry', registry,
    '--fetch-retries=5', '--fetch-retry-maxtimeout=30000', '--fetch-timeout=120000',
  ], { encoding: 'utf8' })
  if (packed.status !== 0) throw new Error(`vendor: npm pack ${libName}@${version} failed: ${packed.stderr || packed.stdout}`)
  const tarball = readdirSync(packDir).find((name) => name.endsWith('.tgz'))
  if (!tarball) throw new Error(`vendor: npm pack produced no tarball for ${libName}@${version}`)
  const extractDir = mkdtempSync(join(workDir, 'extract-'))
  const extracted = spawnSync('tar', ['-xzf', join(packDir, tarball), '-C', extractDir], { encoding: 'utf8' })
  if (extracted.status !== 0) throw new Error(`vendor: extract failed: ${extracted.stderr}`)
  return join(extractDir, 'package')
}

function installLib(outDir, libName, lib, packageDir) {
  const finalDir = join(outDir, `${libName}@${lib.version}`)
  const stagingDir = join(outDir, `${libName}@${lib.version}.staging-${process.pid}`)
  rmSync(stagingDir, { recursive: true, force: true })
  mkdirSync(stagingDir, { recursive: true })
  chmodSync(stagingDir, 0o755)
  const files = {}
  for (const [source, target] of Object.entries(lib.files)) {
    const from = join(packageDir, source)
    if (!existsSync(from)) throw new Error(`vendor: ${libName}@${lib.version} missing whitelisted file ${source}`)
    const to = join(stagingDir, target)
    copyFileSync(from, to)
    chmodSync(to, 0o644)
    const buffer = readFileSync(to)
    if (buffer.length === 0) throw new Error(`vendor: empty file ${libName}/${target}`)
    files[target] = { bytes: buffer.length, sha256: sha256Hex(buffer) }
  }
  mkdirSync(outDir, { recursive: true })
  rmSync(finalDir, { recursive: true, force: true })
  renameSync(stagingDir, finalDir)
  return { version: lib.version, dir: `${libName}@${lib.version}`, files }
}

function verifyTree(outDir, manifest) {
  let count = 0
  let totalBytes = 0
  for (const [libName, lib] of Object.entries(manifest.libs)) {
    if (lib.dir !== `${libName}@${lib.version}`) throw new Error(`vendor: dir/version mismatch ${libName}`)
    for (const [target, entry] of Object.entries(lib.files)) {
      const file = join(outDir, lib.dir, target)
      if (!existsSync(file)) throw new Error(`vendor: missing ${lib.dir}/${target}`)
      const buffer = readFileSync(file)
      if (buffer.length !== entry.bytes) throw new Error(`vendor: size mismatch ${lib.dir}/${target}`)
      if (sha256Hex(buffer) !== entry.sha256) throw new Error(`vendor: sha256 mismatch ${lib.dir}/${target}`)
      count += 1
      totalBytes += buffer.length
    }
  }
  return { count, totalBytes }
}

function main(argv) {
  let out = DEFAULT_OUT
  let registry = DEFAULT_REGISTRY
  let verify = false
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') out = argv[++i]
    else if (argv[i] === '--registry') registry = argv[++i]
    else if (argv[i] === '--verify') verify = true
    else throw new Error(`vendor: unknown arg ${argv[i]}`)
  }
  if (verify) {
    const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'))
    const { count, totalBytes } = verifyTree(out, manifest)
    console.log(`vendor-ok ${count} files, ${totalBytes} bytes (${Object.keys(manifest.libs).join(', ')})`)
    return
  }
  const workDir = mkdtempSync(join(tmpdir(), 'cockpit-vendor-'))
  try {
    const libs = {}
    for (const [libName, lib] of Object.entries(VENDOR_LIBS)) {
      const packageDir = fetchPackage(libName, lib.version, registry, workDir)
      libs[libName] = installLib(out, libName, lib, packageDir)
      console.log(`  vendor: ${libName}@${lib.version} (${Object.keys(libs[libName].files).length} files)`)
    }
    const manifest = { schemaVersion: 1, generatedAt: new Date().toISOString(), registry, libs }
    const tmp = join(out, `manifest.json.tmp-${process.pid}`)
    writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`)
    chmodSync(tmp, 0o644)
    renameSync(tmp, join(out, 'manifest.json'))
    const { count, totalBytes } = verifyTree(out, manifest)
    console.log(`vendor-ok ${count} files, ${totalBytes} bytes -> ${out}`)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

main(process.argv.slice(2))