#!/usr/bin/env node
/**
 * Provision the optional hosted @arcgis/core engine for the cockpit map
 * components. @arcgis/core (ArcGIS Maps SDK for JavaScript) is proprietary Esri
 * material: it is never vendored into this repository and never ships in the
 * npm package. This build-time/hosting helper downloads the pinned tarball,
 * verifies its sha256, unpacks the complete package, and fills its node_modules
 * dependency closure with `npm install --omit=dev --ignore-scripts`, so the
 * scoped import map that components/map-arcgis.js injects at create() time
 * resolves every bare specifier. The tarball's package/ prefix is stripped, so
 * --out is the package root (e.g. <host>/vendor/@arcgis/core@5.2.13/).
 *
 * Run this once on a networked machine, then copy the whole directory (package
 * + node_modules) to the intranet static host. The hosted directory must be
 * served over http(s); file:// double-click cannot load the ESM engine. A full
 * install is sufficient (it is a superset of the import-map closure); pruning
 * node_modules down to the packages the import map references is an optional
 * size optimization.
 *
 * Besides the npm closure, the script writes one authored file the upstream
 * packages do not ship: node_modules/@esri/calcite-components/dist/cdn/
 * main.css.mjs, the ESM shim map-arcgis.js remaps calcite's side-effect CSS
 * import to (browsers cannot load a bare .css import as a module).
 *
 * Usage: node scripts/provision-arcgis.mjs --out <hosted-dir> [--url <tarball-url>] [--sha256 <hex>] [--registry <url>]
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync,
  readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const VERSION = '5.2.13'
const DEFAULT_URL = `https://registry.npmmirror.com/@arcgis/core/-/core-${VERSION}.tgz`
const DEFAULT_SHA256 = '1d16bdccdce38d36f1e1ac248d6d4eae802d0812d9b484246f2d7d30f940e218'
const DEFAULT_REGISTRY = 'https://registry.npmmirror.com'
const FETCH_ATTEMPTS = 3
const MAP_ADAPTER = join(PACKAGE_ROOT, 'skills/cockpit-3d-generator/components/map-arcgis.js')
const CALCITE_CDN = 'node_modules/@esri/calcite-components/dist/cdn'

/** Authored ESM shim for calcite's side-effect CSS import (not shipped upstream). */
const CALCITE_CSS_SHIM = `// ESM shim for calcite's side-effect CSS import.
// dist/chunks/runtime.js does \`import "../cdn/main.css"\` without import attributes,
// which browsers cannot load as a module script. The adapter's import map remaps the
// resolved main.css URL to this shim; it fetches the real stylesheet and injects it.
const css = await fetch(new URL('./main.css', import.meta.url)).then(r => {
  if (!r.ok) throw new Error('calcite main.css HTTP ' + r.status);
  return r.text();
});
const style = document.createElement('style');
style.setAttribute('data-calcite-main', '');
style.textContent = css;
document.head.appendChild(style);
export default {};
`

/** Read the runtime import map the hosted closure must satisfy. */
function readImportMap() {
  const source = readFileSync(MAP_ADAPTER, 'utf8')
  const match = source.match(/const IMPORT_MAP = (\{[^\n]*\});/)
  if (!match) throw new Error(`map-arcgis.js: IMPORT_MAP constant not found in ${MAP_ADAPTER}`)
  return JSON.parse(match[1])
}

/** Download the tarball to a local file, retrying transient network failures. */
async function downloadTarball(url, tarballPath) {
  let lastError
  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url)
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} for ${url}`)
      await pipeline(Readable.fromWeb(response.body), createWriteStream(tarballPath))
      return
    } catch (error) {
      lastError = error
      if (attempt < FETCH_ATTEMPTS) await new Promise((r) => setTimeout(r, 2000 * attempt))
    }
  }
  throw new Error(`download failed after ${FETCH_ATTEMPTS} attempts: ${lastError.message}`)
}

/** Streamed sha256 of a local file. */
async function sha256File(filePath) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(filePath), hash)
  return hash.digest('hex')
}

/** Fill the dependency closure and verify every import-map target exists. */
function installClosure(stagingDir, registry, importMap) {
  const installed = spawnSync('npm', [
    'install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund',
    '--registry', registry,
    '--fetch-retries=5', '--fetch-retry-maxtimeout=30000', '--fetch-timeout=120000',
  ], { cwd: stagingDir, encoding: 'utf8' })
  if (installed.status !== 0) throw new Error(`npm install failed: ${installed.stderr || installed.stdout}`)
  const cdnDir = join(stagingDir, CALCITE_CDN)
  if (!existsSync(join(cdnDir, 'main.css'))) throw new Error(`calcite main.css missing after install: ${cdnDir}`)
  writeFileSync(join(cdnDir, 'main.css.mjs'), CALCITE_CSS_SHIM)
  const missing = []
  for (const [specifier, relPath] of Object.entries(importMap)) {
    if (!existsSync(join(stagingDir, relPath))) missing.push(`${specifier} -> ${relPath}`)
  }
  if (missing.length > 0) {
    throw new Error(`closure incomplete: ${missing.length} import-map targets missing, e.g. ${missing.slice(0, 5).join('; ')}`)
  }
}

/** Parse args, fetch + verify the pinned tarball, install the closure at --out. */
async function main(argv) {
  let out = ''
  let url = DEFAULT_URL
  let sha256 = DEFAULT_SHA256
  let registry = DEFAULT_REGISTRY
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') out = argv[++i]
    else if (argv[i] === '--url') url = argv[++i]
    else if (argv[i] === '--sha256') sha256 = argv[++i]
    else if (argv[i] === '--registry') registry = argv[++i]
    else throw new Error(`unknown arg ${argv[i]}`)
  }
  if (!out) throw new Error('usage: node scripts/provision-arcgis.mjs --out <hosted-dir> [--url <tarball-url>] [--sha256 <hex>] [--registry <url>]')
  if (!/^[0-9a-f]{64}$/i.test(sha256)) throw new Error(`--sha256 must be 64 hex chars, got ${sha256}`)
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error(`--url must be http(s), got ${url}`)
  out = resolve(out)
  const rel = relative(PACKAGE_ROOT, out)
  if (!rel.startsWith('..') && !isAbsolute(rel)) {
    throw new Error(`--out must be outside the plugin package (@arcgis/core is never vendored into the repo): ${out}`)
  }
  const importMap = readImportMap()
  const workDir = mkdtempSync(join(tmpdir(), 'cockpit-arcgis-'))
  const stagingDir = `${out}.staging-${process.pid}`
  try {
    const tarballPath = join(workDir, `core-${VERSION}.tgz`)
    await downloadTarball(url, tarballPath)
    const actual = await sha256File(tarballPath)
    if (actual.toLowerCase() !== sha256.toLowerCase()) {
      throw new Error(`sha256 mismatch: expected ${sha256}, got ${actual}`)
    }
    mkdirSync(dirname(out), { recursive: true })
    rmSync(stagingDir, { recursive: true, force: true })
    mkdirSync(stagingDir, { recursive: true })
    const extracted = spawnSync('tar', ['-xzf', tarballPath, '-C', stagingDir, '--strip-components=1'], { encoding: 'utf8' })
    if (extracted.status !== 0) throw new Error(`extract failed: ${extracted.stderr}`)
    const pkg = JSON.parse(readFileSync(join(stagingDir, 'package.json'), 'utf8'))
    if (pkg.name !== '@arcgis/core' || pkg.version !== VERSION) {
      throw new Error(`tarball is ${pkg.name}@${pkg.version}, expected @arcgis/core@${VERSION}`)
    }
    if (!existsSync(join(stagingDir, 'assets'))) throw new Error('tarball missing assets/ (map-arcgis.js loads themes from assets/esri/)')
    installClosure(stagingDir, registry, importMap)
    rmSync(out, { recursive: true, force: true })
    renameSync(stagingDir, out)
    console.log(`arcgis-provision-ok @arcgis/core@${VERSION} -> ${out} (sha256 verified, ${Object.keys(importMap).length} import-map targets present)`)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
    rmSync(stagingDir, { recursive: true, force: true })
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`arcgis-provision: ${error.message}`)
  process.exitCode = 1
})
