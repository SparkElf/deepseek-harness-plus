import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { dump, load } from 'js-yaml'
import { stagePlusFeed } from '../scripts/stage-plus-feed.ts'
import { desktopBuildVersionPrefix } from '../scripts/desktop-build-version.mjs'

const PLUS_ORIGIN = 'https://desktop-updates.sparkelf.example.com'
const productVersion = (JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as { version: string }).version
const version = `${desktopBuildVersionPrefix(productVersion)}20261210.1`
const roots: string[] = []

function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-feed-'))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function sha512(bytes: Buffer): string {
  return createHash('sha512').update(bytes).digest('base64')
}

interface FixtureOptions {
  target?: 'win-x64' | 'mac-arm64'
  prefix?: string
  corruptChecksum?: boolean
  omitBlockmap?: boolean
  recordOverrides?: Record<string, unknown>
}

function writeFixture(options: FixtureOptions = {}): { artifacts: string, output: string, environment: NodeJS.ProcessEnv } {
  const target = options.target ?? 'win-x64'
  const prefix = options.prefix ?? 'dsh-plus'
  const os = target === 'win-x64' ? 'win' : 'mac'
  const arch = target === 'mac-arm64' ? 'arm64' : 'x64'
  const platform = target === 'win-x64' ? 'win32' : 'darwin'
  const base = `${prefix}-${version}-${os}-${arch}`
  const artifacts = fixtureRoot()
  const output = join(fixtureRoot(), 'feed')
  const updaterExtension = platform === 'darwin' ? 'zip' : 'exe'
  const updater = Buffer.from(`installer bytes for ${base}`)
  writeFileSync(join(artifacts, `${base}.${updaterExtension}`), updater)
  if (!options.omitBlockmap) writeFileSync(join(artifacts, `${base}.${updaterExtension}.blockmap`), Buffer.from('blockmap'))
  if (platform === 'darwin') writeFileSync(join(artifacts, `${base}.dmg`), Buffer.from('dmg bytes'))
  const metadata = {
    version,
    files: [{
      url: `${base}.${updaterExtension}`,
      sha512: options.corruptChecksum ? sha512(Buffer.from('other bytes')) : sha512(updater),
      size: updater.length,
    }],
    path: `${base}.${updaterExtension}`,
    releaseDate: '2026-12-10T00:00:00.000Z',
  }
  writeFileSync(join(artifacts, platform === 'darwin' ? 'stable-mac.yml' : 'stable.yml'), dump(metadata))
  writeFileSync(join(artifacts, `${target}-release.json`), JSON.stringify({
    schemaVersion: 1,
    target,
    version,
    environment: 'plus',
    channel: 'stable',
    publicUrl: `${PLUS_ORIGIN}/dsh-desk/feeds/${target}/`,
    ...options.recordOverrides,
  }))
  return {
    artifacts,
    output,
    environment: {
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'plus',
      DOWNLOAD_PLUS_ORIGIN: PLUS_ORIGIN,
      ...(prefix === 'dsh-plus' ? { DSH_DESKTOP_BRAND: 'plus' } : {}),
    },
  }
}

describe('plus feed staging', () => {
  it('stages the Windows stable feed with verified checksums and a rewritten payload URL', async () => {
    const { artifacts, output, environment } = writeFixture()
    const staged = await stagePlusFeed('win-x64', { output, artifactsRoot: artifacts, environment })
    expect(staged.feedUrl).toBe(`${PLUS_ORIGIN}/dsh-desk/feeds/win-x64/stable.yml`)
    const exe = join(output, 'dsh-desk', 'bin', 'win-x64', 'stable', `dsh-plus-${version}-win-x64.exe`)
    const blockmap = `${exe}.blockmap`
    expect(readFileSync(exe, 'utf8')).toContain('installer bytes')
    expect(readFileSync(blockmap, 'utf8')).toBe('blockmap')
    const feed = load(readFileSync(join(output, 'dsh-desk', 'feeds', 'win-x64', 'stable.yml'), 'utf8')) as { files: { url: string }[] }
    expect(feed.files[0]?.url).toBe(`${PLUS_ORIGIN}/dsh-desk/bin/win-x64/stable/dsh-plus-${version}-win-x64.exe`)
    const latest = join(output, 'desktop', 'dsh-plus-latest-windows-x64.exe')
    expect(readFileSync(latest, 'utf8')).toContain('installer bytes')
    const manifest = JSON.parse(readFileSync(join(output, 'plus-feed-manifest.json'), 'utf8')) as { version: string, files: unknown[] }
    expect(manifest.version).toBe(version)
    expect(manifest.files).toHaveLength(3)
  })

  it('stages the macOS stable feed with DMG, ZIP, and blockmap', async () => {
    const { artifacts, output, environment } = writeFixture({ target: 'mac-arm64' })
    await stagePlusFeed('mac-arm64', { output, artifactsRoot: artifacts, environment })
    const binary = join(output, 'dsh-desk', 'bin', 'mac-arm64', 'stable')
    expect(readFileSync(join(binary, `dsh-plus-${version}-mac-arm64.zip`), 'utf8')).toContain('installer bytes')
    expect(readFileSync(join(binary, `dsh-plus-${version}-mac-arm64.dmg`), 'utf8')).toBe('dmg bytes')
    expect(readFileSync(join(binary, `dsh-plus-${version}-mac-arm64.zip.blockmap`), 'utf8')).toBe('blockmap')
    const feed = load(readFileSync(join(output, 'dsh-desk', 'feeds', 'mac-arm64', 'stable-mac.yml'), 'utf8')) as { files: { url: string }[] }
    expect(feed.files[0]?.url).toBe(`${PLUS_ORIGIN}/dsh-desk/bin/mac-arm64/stable/dsh-plus-${version}-mac-arm64.zip`)
    expect(readFileSync(join(output, 'desktop', 'dsh-plus-latest-macos-arm64.dmg'), 'utf8')).toBe('dmg bytes')
  })

  it('is idempotent for identical bytes and refuses to replace a published release', async () => {
    const { artifacts, output, environment } = writeFixture()
    await stagePlusFeed('win-x64', { output, artifactsRoot: artifacts, environment })
    await expect(stagePlusFeed('win-x64', { output, artifactsRoot: artifacts, environment })).resolves.toBeDefined()
    const exe = join(output, 'dsh-desk', 'bin', 'win-x64', 'stable', `dsh-plus-${version}-win-x64.exe`)
    writeFileSync(exe, 'tampered published bytes')
    await expect(stagePlusFeed('win-x64', { output, artifactsRoot: artifacts, environment })).rejects.toThrow(/immutable/u)
  })

  it.each([
    ['checksum', { corruptChecksum: true }, /SHA-512/u],
    ['blockmap', { omitBlockmap: true }, /missing or empty artifact/u],
    ['record', { recordOverrides: { environment: 'test' } }, /does not match/u],
  ] as const)('rejects a mismatched %s before staging', async (_label, options, message) => {
    const { artifacts, output, environment } = writeFixture(options)
    await expect(stagePlusFeed('win-x64', { output, artifactsRoot: artifacts, environment })).rejects.toThrow(message)
  })

  it('rejects the official test deployment and an official origin', async () => {
    const { artifacts, output, environment } = writeFixture()
    await expect(stagePlusFeed('win-x64', {
      output, artifactsRoot: artifacts,
      environment: {
        ...environment,
        DSH_DESKTOP_AUTO_UPDATE_ENV: 'test',
        DOWNLOAD_TEST_ORIGIN: 'https://updates.example.com',
        DOWNLOAD_TEST_RELEASE_ID: '0123456789abcdef0123456789abcdef',
      },
    })).rejects.toThrow(/plus deployment/u)
    await expect(stagePlusFeed('win-x64', { output, artifactsRoot: artifacts, environment: { ...environment, DOWNLOAD_PLUS_ORIGIN: 'https://download.deepseek.com' } }))
      .rejects.toThrow(/official DeepSeek download host/u)
  })

  it('stages an unbranded plus build with the official artifact prefix', async () => {
    const { artifacts, output, environment } = writeFixture({ prefix: 'deepseek-harness' })
    await stagePlusFeed('win-x64', { output, artifactsRoot: artifacts, environment })
    expect(readFileSync(join(output, 'desktop', 'deepseek-harness-latest-windows-x64.exe'), 'utf8')).toContain('installer bytes')
  })
})
