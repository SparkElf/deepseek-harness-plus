import { afterEach, describe, expect, it } from 'vitest'
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// @ts-expect-error The gate is runtime JavaScript without declaration artifacts.
import { verifyVendorAssetsLine, EXPECTED_FILES, PACKAGE_NAME } from './verify-vendor-assets-line.mjs'

/** The live repository root: the fixture copies the real assets package. */
const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

/** Gate outcome, mirrored from the gate's untyped JavaScript. */
interface GateResult { problems: string[]; stats: { files: number; bytes: number; libs: string[] } }
/** The vendor manifest fields this spec edits. */
interface VendorManifest { libs: Record<string, { version: string; dir: string }>; provenance?: unknown }
/** The package manifest fields this spec edits. */
interface PackageManifest { name: string; version: string; files: string[]; private?: boolean; dependencies?: Record<string, string> }

const roots: string[] = []
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Copy the real assets package into a scratch root. */
function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'vendor-assets-line-spec-'))
  roots.push(root)
  cpSync(join(repoRoot, 'assets/vendor-assets'), join(root, 'assets/vendor-assets'), { recursive: true })
  return root
}

/** Read a JSON file from a fixture root. */
function readJson<T>(root: string, rel: string): T {
  return JSON.parse(readFileSync(join(root, rel), 'utf8')) as T
}

/** Write a JSON file into a fixture root. */
function writeJson(root: string, rel: string, value: unknown): void {
  writeFileSync(join(root, rel), JSON.stringify(value, null, 2) + '\n')
}

/** Run the gate against a root with a typed outcome. */
function gate(root: string): GateResult {
  return verifyVendorAssetsLine(root) as GateResult
}

describe('verify-vendor-assets-line', () => {
  it('passes on the live repository with the committed bytes', () => {
    const { problems, stats } = gate(repoRoot)
    expect(problems).toEqual([])
    expect(stats.files).toBeGreaterThan(0)
    expect(stats.libs).toEqual(['echarts', 'marked', 'katex', 'gsap', 'three'])
  })

  it('passes on an unmodified fixture', () => {
    expect(gate(fixtureRoot()).problems).toEqual([])
  })

  it('rejects a tampered vendor byte (manifest sha256 mismatch)', () => {
    const root = fixtureRoot()
    // Same-length byte flip: the size check passes and the sha256 check is the one that fires.
    const file = join(root, 'assets/vendor-assets/vendor/echarts@5.5.0/echarts.min.js')
    const buffer = readFileSync(file)
    const first = buffer[0]
    if (first === undefined) throw new Error('fixture vendor file is empty')
    buffer[0] = first ^ 0xff
    writeFileSync(file, buffer)
    const { problems } = gate(root)
    expect(problems.some((p) => p.includes('sha256 不一致'))).toBe(true)
  })

  it('rejects a manifest version drifting from the core pins', () => {
    const root = fixtureRoot()
    // Rename the directory with the version so the tree check passes and the pins check fires.
    const vendor = join(root, 'assets/vendor-assets/vendor')
    renameSync(join(vendor, 'marked@12.0.2'), join(vendor, 'marked@9.9.9'))
    const manifest = readJson<VendorManifest>(root, 'assets/vendor-assets/vendor/manifest.json')
    const marked = manifest.libs.marked
    if (!marked) throw new Error('fixture manifest lacks the marked lib')
    marked.version = '9.9.9'
    marked.dir = 'marked@9.9.9'
    writeJson(root, 'assets/vendor-assets/vendor/manifest.json', manifest)
    const { problems } = gate(root)
    expect(problems.some((p) => p.includes('版本与 pins 不一致'))).toBe(true)
  })

  it('rejects a missing provenance section', () => {
    const root = fixtureRoot()
    const manifest = readJson<VendorManifest>(root, 'assets/vendor-assets/vendor/manifest.json')
    delete manifest.provenance
    writeJson(root, 'assets/vendor-assets/vendor/manifest.json', manifest)
    const { problems } = gate(root)
    expect(problems.some((p) => p.includes('provenance 缺'))).toBe(true)
  })

  it('rejects a files whitelist beyond the payload set', () => {
    const root = fixtureRoot()
    const manifest = readJson<PackageManifest>(root, 'assets/vendor-assets/package.json')
    manifest.files = [...(EXPECTED_FILES as string[]), 'scripts/']
    writeJson(root, 'assets/vendor-assets/package.json', manifest)
    const { problems } = gate(root)
    expect(problems.some((p) => p.includes('files 白名单应精确为'))).toBe(true)
  })

  it('rejects any dependency surface on the payload package', () => {
    const root = fixtureRoot()
    const manifest = readJson<PackageManifest>(root, 'assets/vendor-assets/package.json')
    manifest.dependencies = { marked: '12.0.2' }
    writeJson(root, 'assets/vendor-assets/package.json', manifest)
    const { problems } = gate(root)
    expect(problems.some((p) => p.includes('零依赖合同'))).toBe(true)
  })

  it('rejects a private package and a wrong name', () => {
    const root = fixtureRoot()
    const manifest = readJson<PackageManifest>(root, 'assets/vendor-assets/package.json')
    manifest.private = true
    manifest.name = '@sparkelf/dsh-other'
    writeJson(root, 'assets/vendor-assets/package.json', manifest)
    const { problems } = gate(root)
    expect(problems.some((p) => p.includes('不得 private'))).toBe(true)
    expect(problems.some((p) => p.includes(`包名应为 ${PACKAGE_NAME}`))).toBe(true)
  })

  it('rejects missing third-party notices', () => {
    const root = fixtureRoot()
    rmSync(join(root, 'assets/vendor-assets/THIRD_PARTY_NOTICES.md'))
    const { problems } = gate(root)
    expect(problems.some((p) => p.includes('缺第三方许可声明'))).toBe(true)
  })
})
