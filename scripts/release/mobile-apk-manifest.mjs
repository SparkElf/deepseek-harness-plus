#!/usr/bin/env node
/**
 * Publish one built Android APK into a relay update-feed directory and write its
 * latest.json manifest (schema consumed by the Android UpdateChecker).
 *
 * Usage:
 *   node scripts/release/mobile-apk-manifest.mjs --apk <apk> --out <relay-app-dir> \
 *     --apk-name <file.apk> --version-code <n> --version-name <x.y.z> \
 *     [--min-version-code <n>] [--notes <text>] [--published-at <iso>]
 *
 * The relay only serves static files from its app directory; this script copies
 * the APK, computes its byte size and SHA-256, and writes latest.json atomically.
 * Deploy the directory to the relay host (e.g. /opt/dsh-mobile-bridge/app/).
 */
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Safe APK file names accepted by the relay's /bridge/app/ route. */
export const APK_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*\.apk$/u

const USAGE = 'Usage: node scripts/release/mobile-apk-manifest.mjs --apk <apk> --out <relay-app-dir> --apk-name <file.apk> --version-code <n> --version-name <x.y.z> [--min-version-code <n>] [--notes <text>] [--published-at <iso>]'

/**
 * Parse the CLI arguments into a field map.
 * @param argv - Arguments after the script name.
 * @returns Parsed options.
 */
export function parseArgs(argv) {
  const options = {}
  const valueFlags = new Map([
    ['--apk', 'apk'],
    ['--out', 'out'],
    ['--apk-name', 'apkName'],
    ['--version-code', 'versionCode'],
    ['--version-name', 'versionName'],
    ['--min-version-code', 'minVersionCode'],
    ['--notes', 'notes'],
    ['--published-at', 'publishedAt'],
  ])
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--help' || flag === '-h') {
      options.help = true
      continue
    }
    const field = valueFlags.get(flag)
    if (field === undefined) throw new Error('unknown argument: ' + flag)
    const value = argv[index + 1]
    if (value === undefined) throw new Error('missing value for ' + flag)
    options[field] = value
    index += 1
  }
  return options
}

/**
 * Compute the lowercase SHA-256 hex digest of a file.
 * @param path - File to hash.
 * @returns Lowercase 64-character hex digest.
 */
export function sha256File(path) {
  const hash = createHash('sha256')
  const data = readFileSync(path)
  hash.update(data)
  return hash.digest('hex')
}

function positiveInteger(value, field) {
  if (!Number.isInteger(value) || value < 1) throw new Error(field + ' must be a positive integer')
  return value
}

/**
 * Write the manifest object for one APK already present in the out directory.
 * @param fields - Manifest fields plus the output directory.
 * @returns The manifest written to latest.json.
 */
export function buildManifest(fields) {
  const versionCode = positiveInteger(fields.versionCode, 'versionCode')
  const versionName = String(fields.versionName ?? '').trim()
  if (versionName === '') throw new Error('versionName is required')
  const apkName = String(fields.apkName ?? '')
  if (!APK_NAME_PATTERN.test(apkName)) throw new Error('apkName must be a safe *.apk file name without path separators')
  const minVersionCode = fields.minVersionCode === undefined || fields.minVersionCode === null
    ? undefined
    : positiveInteger(fields.minVersionCode, 'minVersionCode')
  if (minVersionCode !== undefined && minVersionCode > versionCode) {
    throw new Error('minVersionCode must not exceed versionCode')
  }
  const publishedAt = fields.publishedAt === undefined ? new Date().toISOString() : String(fields.publishedAt)
  if (Number.isNaN(Date.parse(publishedAt))) throw new Error('publishedAt must be an ISO date')
  const manifest = {
    versionCode,
    versionName,
    apk: apkName,
    size: fields.size,
    sha256: fields.sha256,
    ...minVersionCode === undefined ? {} : { minVersionCode },
    ...fields.notes === undefined || fields.notes === null || String(fields.notes).trim() === '' ? {} : { notes: String(fields.notes).trim() },
    publishedAt,
  }
  const manifestPath = join(resolve(fields.out), 'latest.json')
  const temporaryPath = manifestPath + '.tmp'
  writeFileSync(temporaryPath, JSON.stringify(manifest, null, 2) + '\n')
  renameSync(temporaryPath, manifestPath)
  return manifest
}

/**
 * Copy the APK into the relay app directory, compute size/sha256, and write latest.json.
 * @param options - CLI options.
 * @returns The written manifest.
 */
export function publishApk(options) {
  if (options.apk === undefined) throw new Error('--apk is required')
  if (options.out === undefined) throw new Error('--out is required')
  const source = resolve(options.apk)
  const outDir = resolve(options.out)
  const sourceInfo = statSync(source)
  if (!sourceInfo.isFile()) throw new Error('--apk must be a regular file')
  const apkName = options.apkName ?? basename(source)
  if (!APK_NAME_PATTERN.test(apkName)) throw new Error('apkName must be a safe *.apk file name without path separators')
  const versionCode = positiveInteger(Number(options.versionCode), 'versionCode')
  const minVersionCode = options.minVersionCode === undefined
    ? undefined
    : positiveInteger(Number(options.minVersionCode), 'minVersionCode')
  mkdirSync(outDir, { recursive: true })
  const target = join(outDir, apkName)
  if (resolve(target) !== source) {
    const temporaryTarget = target + '.tmp'
    copyFileSync(source, temporaryTarget)
    renameSync(temporaryTarget, target)
  }
  const info = statSync(target)
  return buildManifest({
    out: outDir,
    apkName,
    versionCode,
    versionName: options.versionName,
    minVersionCode,
    notes: options.notes,
    publishedAt: options.publishedAt,
    size: info.size,
    sha256: sha256File(target),
  })
}

function main() {
  try {
    const options = parseArgs(process.argv.slice(2))
    if (options.help) {
      console.log(USAGE)
      return
    }
    console.log(JSON.stringify(publishApk(options), null, 2))
  } catch (error) {
    console.error('mobile-apk-manifest: ' + (error instanceof Error ? error.message : String(error)))
    process.exitCode = 1
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main()