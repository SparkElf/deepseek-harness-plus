import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// @ts-expect-error The publisher is runtime JavaScript without declaration artifacts.
import { orchestrateAssets, inspectAssetsTarball } from './publish-assets.mjs'

/** The live repository root: fixtures copy the real package, context copy, and lock row. */
const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))

/** Publisher outcome, mirrored from the publisher's untyped JavaScript. */
interface AssetsResult { status: string; member?: { name: string; version: string }; detail?: string }
/** Captured registry call. */
type Call = string[]
/** Injected attempt outcome. */
interface AttemptResult { status: number; stdout: string; stderr: string }

const roots: string[] = []
const keptScratches: string[] = []
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
  for (const dir of keptScratches.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Copy the real assets package, the workspace context copy, and inputs.lock.json into a scratch root. */
function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'publish-assets-spec-'))
  roots.push(root)
  cpSync(join(repoRoot, 'assets/vendor-assets'), join(root, 'assets/vendor-assets'), { recursive: true })
  mkdirSync(join(root, 'images/workspace/context'), { recursive: true })
  copyFileSync(
    join(repoRoot, 'images/workspace/context/provision-vendor-assets.mjs'),
    join(root, 'images/workspace/context/provision-vendor-assets.mjs'),
  )
  copyFileSync(join(repoRoot, 'images/workspace/inputs.lock.json'), join(root, 'images/workspace/inputs.lock.json'))
  return root
}

/** The fixture package version, read from its manifest. */
function fixtureVersion(root: string): string {
  return JSON.parse(readFileSync(join(root, 'assets/vendor-assets/package.json'), 'utf8')).version as string
}

/**
 * A registry mock: records every call, answers view/publish/pack from canned state.
 * The readback pack copies the tarball named by the publish call (optionally corrupted).
 */
function mockRegistry(opts: { conflict?: boolean; failPublish?: boolean; versions?: string[]; tagValue?: string; corruptServe?: boolean } = {}) {
  const calls: Call[] = []
  let publishedTarball: string | undefined
  const attempt = (command: string, args: string[]): AttemptResult => {
    calls.push([command, ...args])
    if (args[0] === 'publish') {
      publishedTarball = args[1]
      if (opts.conflict) return { status: 1, stdout: '', stderr: 'npm error code EPUBLISHCONFLICT\nnpm error Cannot publish over previously published version' }
      if (opts.failPublish) return { status: 1, stdout: '', stderr: 'npm error 403 Forbidden' }
      return { status: 0, stdout: '+ @sparkelf/dsh-vendor-assets', stderr: '' }
    }
    if (args[0] === 'view' && args[2] === 'versions') {
      return { status: 0, stdout: JSON.stringify(opts.versions ?? []), stderr: '' }
    }
    if (args[0] === 'view' && typeof args[2] === 'string' && args[2].startsWith('dist-tags.')) {
      return { status: 0, stdout: (opts.tagValue ?? '') + '\n', stderr: '' }
    }
    if (args[0] === 'pack') {
      const dest = args[args.indexOf('--pack-destination') + 1]
      if (dest && publishedTarball && existsSync(publishedTarball)) {
        const target = join(dest, basename(publishedTarball))
        copyFileSync(publishedTarball, target)
        if (opts.corruptServe) appendFileSync(target, '\n')
      }
      return { status: 0, stdout: '', stderr: '' }
    }
    return { status: 0, stdout: '', stderr: '' }
  }
  return { attempt, calls }
}

/** A log sink that also records kept scratch directories for cleanup. */
function logSink() {
  const lines: string[] = []
  const log = (message: string): void => {
    lines.push(String(message))
    const kept = /scratch kept for inspection: (.+)$/.exec(String(message))
    const keptPath = kept?.[1]
    if (keptPath) keptScratches.push(keptPath)
  }
  return { lines, log }
}

/** Fast readback knobs so a pending readback does not wait the production timeout. */
const fastReadback = { readbackTimeout: 100, readbackPoll: 10, sleep: async () => {} }

/** Run the publisher against a fixture with mocked registry operations. */
function run(root: string, overrides: Record<string, unknown> = {}): Promise<AssetsResult> {
  const version = fixtureVersion(root)
  const mock = mockRegistry({ versions: [version], tagValue: version, ...(overrides.mockOpts as object ?? {}) })
  const sink = logSink()
  const promise = orchestrateAssets({
    root,
    attempt: mock.attempt,
    log: sink.log,
    syncOpts: { fetch: async () => ({ ok: true, status: 200 }) },
    ...fastReadback,
    ...overrides,
  }) as Promise<AssetsResult>
  return promise.then((result) => {
    ;(result as AssetsResult & { calls?: Call[] }).calls = mock.calls
    return result
  })
}

describe('publish-assets', () => {
  it('dry-run packs and verifies the tarball without publishing', async () => {
    const root = fixtureRoot()
    const result = await run(root, { dryRun: true })
    expect(result.status).toBe('dry-run')
    const calls = (result as AssetsResult & { calls: Call[] }).calls
    expect(calls.some((call) => call[1] === 'publish')).toBe(false)
  })

  it('publishes, reads back the served tarball byte-identical, and syncs the mirror', async () => {
    const root = fixtureRoot()
    const version = fixtureVersion(root)
    const syncUrls: string[] = []
    const result = await run(root, {
      syncOpts: { fetch: async (url: string) => { syncUrls.push(url); return { ok: true, status: 200 } } },
    })
    expect(result.status).toBe('complete')
    expect(result.member).toEqual({ name: '@sparkelf/dsh-vendor-assets', version })
    const calls = (result as AssetsResult & { calls: Call[] }).calls
    const publish = calls.find((call) => call[1] === 'publish')
    expect(publish).toBeDefined()
    expect(publish).toContain('--access')
    expect(publish).toContain('public')
    expect(publish).toContain('--tag')
    expect(publish).toContain('latest')
    expect(calls.some((call) => call[1] === 'view' && call[3] === 'versions')).toBe(true)
    expect(syncUrls.some((url) => url.includes('dsh-vendor-assets') && url.endsWith('/syncs'))).toBe(true)
  })

  it('refuses to pack when the assets-line gate fails (tampered byte)', async () => {
    const root = fixtureRoot()
    appendFileSync(join(root, 'assets/vendor-assets/vendor/echarts@5.5.0/echarts.min.js'), '\n')
    const result = await run(root)
    expect(result.status).toBe('failed')
    expect(result.detail).toContain('合同门未过')
    expect((result as AssetsResult & { calls: Call[] }).calls).toEqual([])
  })

  it('refuses a tarball carrying entries beyond the payload whitelist', async () => {
    const root = fixtureRoot()
    // npm pack auto-includes LICENSE regardless of the files whitelist: the tarball gate,
    // not the manifest gate, is the layer that must refuse the smuggled entry.
    writeFileSync(join(root, 'assets/vendor-assets/LICENSE'), 'MIT License\n')
    const result = await run(root)
    expect(result.status).toBe('failed')
    expect(result.detail).toContain('夹带白名单外条目')
  })

  it('tolerates an already-published version and continues to readback', async () => {
    const root = fixtureRoot()
    const result = await run(root, { mockOpts: { conflict: true } })
    expect(result.status).toBe('complete')
  })

  it('fails loud on a rejected publish', async () => {
    const root = fixtureRoot()
    const result = await run(root, { mockOpts: { failPublish: true } })
    expect(result.status).toBe('failed')
    expect(result.detail).toContain('npm publish 失败')
  })

  it('reports readback-failed when the registry never serves the version', async () => {
    const root = fixtureRoot()
    const result = await run(root, { mockOpts: { versions: [] } })
    expect(result.status).toBe('readback-failed')
    expect(result.detail).toContain('未在时限内服务')
  })

  it('reports readback-failed when the dist-tag points elsewhere', async () => {
    const root = fixtureRoot()
    const result = await run(root, { mockOpts: { tagValue: '0.0.9' } })
    expect(result.status).toBe('readback-failed')
    expect(result.detail).toContain('dist-tags.latest')
  })

  it('reports readback-failed when the served tarball differs byte-wise', async () => {
    const root = fixtureRoot()
    const result = await run(root, { mockOpts: { corruptServe: true } })
    expect(result.status).toBe('readback-failed')
    expect(result.detail).toContain('sha256 不一致')
  })

  it('inspectAssetsTarball passes a faithful pack and rejects a drifted committed manifest', () => {
    const root = fixtureRoot()
    const packageDir = join(root, 'assets/vendor-assets')
    const scratch = mkdtempSync(join(tmpdir(), 'publish-assets-inspect-spec-'))
    roots.push(scratch)
    const printed = execFileSync('npm', ['pack', '--json', '--pack-destination', scratch], { cwd: packageDir, encoding: 'utf8' })
    const text = printed.trim()
    const starts = [text.indexOf('['), text.indexOf('{')].filter((index) => index >= 0)
    const parsed = JSON.parse(text.slice(Math.min(...starts)))
    const entries = Array.isArray(parsed) ? parsed : Object.values(parsed)
    const tarball = join(scratch, basename(entries[0].filename))
    const inspected = inspectAssetsTarball(tarball, packageDir) as { name: string; version: string; files: number }
    expect(inspected.name).toBe('@sparkelf/dsh-vendor-assets')
    const committed = JSON.parse(readFileSync(join(packageDir, 'vendor/manifest.json'), 'utf8')) as { libs: Record<string, { files: Record<string, unknown> }> }
    const expectedFiles = Object.values(committed.libs).reduce((sum, lib) => sum + Object.keys(lib.files).length, 0)
    expect(inspected.files).toBe(expectedFiles)
    // The committed manifest drifts after packing: the tarball gate must refuse the mismatch.
    const manifestPath = join(packageDir, 'vendor/manifest.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    manifest.generatedAt = '2099-01-01T00:00:00.000Z'
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
    expect(() => inspectAssetsTarball(tarball, packageDir)).toThrow(/与提交字节不一致/)
  })
})