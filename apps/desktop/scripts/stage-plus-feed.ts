/** Stage one packaged Plus release into a static-hosting feed directory with verified checksums. */

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { dump, load } from 'js-yaml'
import {
  desktopBuildRecordFilename,
  desktopUpdateMetadataFilename,
  resolveDesktopAutoUpdateConfig,
} from '@deepseek-ai/dsh-desktop-publisher/desktop-auto-update-environment.mjs'
import { resolveDesktopBrand } from './desktop-brand.mjs'
import { desktopTargetBuildPaths } from './desktop-build-paths.mjs'
import { validateDesktopBuildVersion } from './desktop-build-version.mjs'
import type { DesktopPackageTargetName } from './package-target.ts'

const APP_ROOT = resolve(import.meta.dirname, '..')
const REPOSITORY_ROOT = resolve(APP_ROOT, '..', '..')

const TARGETS = {
  'mac-arm64': { platform: 'darwin', arch: 'arm64', os: 'mac' },
  'mac-x64': { platform: 'darwin', arch: 'x64', os: 'mac' },
  'win-x64': { platform: 'win32', arch: 'x64', os: 'win' },
  'win-arm64': { platform: 'win32', arch: 'arm64', os: 'win' },
  'linux-x64': { platform: 'linux', arch: 'x64', os: 'linux' },
} as const satisfies Record<DesktopPackageTargetName, {
  readonly platform: NodeJS.Platform
  readonly arch: string
  readonly os: string
}>

/** One staged file with its verified digest. */
interface StagedFile {
  readonly path: string
  readonly size: number
  readonly sha512: string
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`plus feed: ${label} must be an object`)
  }
  return value as Record<string, unknown>
}

function stringField(value: unknown, label: string): string {
  if (typeof value !== 'string' || value === '') throw new Error(`plus feed: ${label} must be a non-empty string`)
  return value
}

function numberField(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`plus feed: ${label} must be a positive integer`)
  }
  return value
}

async function sha512(path: string): Promise<string> {
  const hash = createHash('sha512')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('base64')
}

async function verifiedArtifact(artifactsRoot: string, filename: string, expected?: { size: number, sha512: string }): Promise<StagedFile> {
  const path = join(artifactsRoot, filename)
  const details = await stat(path).catch(() => undefined)
  if (details === undefined || !details.isFile() || details.size === 0) {
    throw new Error(`plus feed: missing or empty artifact ${path}`)
  }
  const digest = await sha512(path)
  if (expected !== undefined && (details.size !== expected.size || digest !== expected.sha512)) {
    throw new Error(`plus feed: ${filename} does not match the update metadata size or SHA-512`)
  }
  return { path, size: details.size, sha512: digest }
}

/** Copy one artifact into the feed, refusing to replace different bytes at an existing path. */
async function stageFile(file: StagedFile, destination: string): Promise<void> {
  await mkdir(join(destination, '..'), { recursive: true })
  const existing = await stat(destination).catch(() => undefined)
  if (existing !== undefined) {
    if (existing.size !== file.size || await sha512(destination) !== file.sha512) {
      throw new Error(`plus feed: ${destination} already holds different bytes; a published release is immutable`)
    }
    return
  }
  await copyFile(file.path, destination)
}

/**
 * Validate one completed Plus package and stage its binaries, blockmaps, and channel metadata
 * for static hosting under the configured self-hosted origin.
 * @param targetName - Packaged platform and architecture.
 * @param options - Output directory, artifact directory, and environment overrides for tests.
 * @returns The staged feed manifest written beside the feed tree.
 */
export async function stagePlusFeed(
  targetName: DesktopPackageTargetName,
  options: { output: string, artifactsRoot?: string, environment?: NodeJS.ProcessEnv },
): Promise<{ origin: string, target: DesktopPackageTargetName, version: string, feedUrl: string, files: StagedFile[] }> {
  const target = TARGETS[targetName]
  if (target === undefined) throw new Error(`plus feed: unsupported target ${String(targetName)}`)
  const environment = options.environment ?? process.env
  const update = resolveDesktopAutoUpdateConfig(environment, target.platform, target.arch)
  if (update.environment !== 'plus') {
    throw new Error('plus feed: DSH_DESKTOP_AUTO_UPDATE_ENV must select the plus deployment')
  }
  const artifactsRoot = options.artifactsRoot ?? desktopTargetBuildPaths(targetName).artifacts
  const productVersion = stringField(JSON.parse(await readFile(join(REPOSITORY_ROOT, 'package.json'), 'utf8')).version, 'dsh package.version')
  const record = object(JSON.parse(await readFile(join(artifactsRoot, desktopBuildRecordFilename(targetName)), 'utf8')), 'package completion record')
  const version = stringField(record.version, 'package completion record.version')
  validateDesktopBuildVersion(version, productVersion)
  if (record.schemaVersion !== 1 || record.target !== targetName || record.channel !== 'stable'
    || record.environment !== 'plus' || record.publicUrl !== update.publicUrl) {
    throw new Error(`plus feed: ${targetName} package completion record does not match the plus stable update destination`)
  }

  const prefix = resolveDesktopBrand(environment)?.artifactPrefix ?? 'deepseek-harness'
  const base = `${prefix}-${version}-${target.os}-${target.arch}`
  const metadataFilename = desktopUpdateMetadataFilename(version, target.platform, 'stable')
  const metadata = object(load(await readFile(join(artifactsRoot, metadataFilename), 'utf8')), metadataFilename)
  if (metadata.version !== version) throw new Error(`plus feed: ${metadataFilename} version does not match the packaged version`)
  if (!Array.isArray(metadata.files) || metadata.files.length !== 1) {
    throw new Error(`plus feed: ${metadataFilename}.files must contain exactly one update file`)
  }
  const info = object(metadata.files[0], `${metadataFilename}.files[0]`)
  const updaterExtension = target.platform === 'darwin' ? 'zip' : 'exe'
  const updaterFilename = `${base}.${updaterExtension}`
  const url = stringField(info.url ?? info.path, `${metadataFilename}.files[0].url`)
  if (basename(url) !== updaterFilename) {
    throw new Error(`plus feed: ${metadataFilename} must reference ${updaterFilename}, received ${url}`)
  }
  const expected = {
    size: numberField(info.size, `${metadataFilename}.files[0].size`),
    sha512: stringField(info.sha512, `${metadataFilename}.files[0].sha512`),
  }
  const updater = await verifiedArtifact(artifactsRoot, updaterFilename, expected)
  const blockmap = await verifiedArtifact(artifactsRoot, `${base}.${updaterExtension}.blockmap`)
  const binaries: StagedFile[] = [updater, blockmap]
  let installer: StagedFile
  if (target.platform === 'darwin') {
    installer = await verifiedArtifact(artifactsRoot, `${base}.dmg`)
    binaries.push(installer)
  }
  else {
    installer = updater
  }

  const output = resolve(options.output)
  const binaryPrefix = update.binaryKeyPrefix
  const staged: StagedFile[] = []
  for (const file of binaries) {
    const destination = join(output, binaryPrefix, basename(file.path))
    await stageFile(file, destination)
    staged.push({ path: destination, size: file.size, sha512: file.sha512 })
  }
  const payloadUrl = `${update.origin}/${binaryPrefix}/${updaterFilename}`
  const published = {
    ...metadata,
    files: [{ ...info, url: payloadUrl }],
    ...(metadata.path === undefined ? {} : { path: payloadUrl }),
  }
  const feedPath = join(output, update.keyPrefix, metadataFilename)
  await mkdir(join(feedPath, '..'), { recursive: true })
  await writeFile(feedPath, dump(published), 'utf8')
  const latestFilename = `${prefix}-latest-${target.platform === 'win32' ? 'windows' : 'macos'}-${target.arch}.${target.platform === 'darwin' ? 'dmg' : 'exe'}`
  const latestPath = join(output, 'desktop', latestFilename)
  await stageFile(installer, latestPath)
  staged.push({ path: latestPath, size: installer.size, sha512: installer.sha512 })

  const manifest = {
    schemaVersion: 1,
    origin: update.origin,
    target: targetName,
    version,
    channel: 'stable',
    feedUrl: `${update.publicUrl}${metadataFilename}`,
    latestInstaller: latestPath,
    files: staged.map(file => ({ path: file.path, size: file.size, sha512: file.sha512 })),
  }
  await writeFile(join(output, 'plus-feed-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  return { origin: update.origin, target: targetName, version, feedUrl: manifest.feedUrl, files: staged }
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    options: {
      output: { type: 'string' },
      artifacts: { type: 'string' },
    },
    allowPositionals: true,
  })
  const target = positionals[0]
  if (target === undefined || !(target in TARGETS)) {
    throw new Error('usage: tsx scripts/stage-plus-feed.ts <win-x64|mac-arm64|mac-x64> --output <feed-directory> [--artifacts <directory>]')
  }
  if (values.output === undefined || values.output === '') throw new Error('plus feed: --output must name the feed directory')
  const staged = await stagePlusFeed(target as DesktopPackageTargetName, {
    output: values.output,
    ...values.artifacts === undefined ? {} : { artifactsRoot: values.artifacts },
  })
  console.info(`plus feed: staged ${staged.target} ${staged.version} for ${staged.origin}`)
  console.info(`plus feed: publish the output directory at the origin root; the updater reads ${staged.feedUrl}`)
}

if (import.meta.main) await main()
