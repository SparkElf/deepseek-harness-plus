import { afterEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// @ts-expect-error The provision core is runtime JavaScript without declaration artifacts.
import { VENDOR_LIBS, VENDOR_SCHEMA_VERSION, VENDOR_BASE_URL, sha256Hex, integrityOf, collectLibFiles, installLib, buildManifest, writeManifestAtomic, verifyVendorTree } from '../assets/vendor-assets/scripts/provision-vendor-assets.mjs'

/**
 * Provision-core behavior contracts: whitelist selection, version-directory layout,
 * permissions, atomic manifest write and tree self-verification. The core is the single
 * source of the @sparkelf/dsh-vendor-assets payload; the host sync contract (nginx and
 * sync_vendor_assets) lives in the dataops repository's vendor-assets.test.mjs.
 */

const roots: string[] = []
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'provision-vendor-assets-spec-'))
  roots.push(dir)
  return dir
}

/** Synthesize a marked package (whitelist: root marked.min.js). */
function fakeMarkedPackage(dir: string, body = '/* marked */\n'): string {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'marked.min.js'), body)
  return dir
}

/** Synthesize a katex package: js/css plus mixed woff2/woff fonts; only the woff2 subset is selected. */
function fakeKatexPackage(dir: string): string {
  mkdirSync(join(dir, 'dist', 'fonts'), { recursive: true })
  writeFileSync(join(dir, 'dist', 'katex.min.js'), '/* katex js */')
  writeFileSync(join(dir, 'dist', 'katex.min.css'), '/* katex css */')
  writeFileSync(join(dir, 'dist', 'fonts', 'KaTeX_Main-Regular.woff2'), 'woff2-bytes')
  writeFileSync(join(dir, 'dist', 'fonts', 'KaTeX_Main-Regular.woff'), 'woff-bytes')
  writeFileSync(join(dir, 'dist', 'fonts', 'KaTeX_Main-Regular.ttf'), 'ttf-bytes')
  return dir
}

describe('provision-vendor-assets core', () => {
  it('sha256/integrity match known bytes (SRI = sha256-base64)', () => {
    const buf = Buffer.from('hello vendor')
    const digest = createHash('sha256').update(buf).digest()
    expect(sha256Hex(buf)).toBe(digest.toString('hex'))
    expect(integrityOf(buf)).toBe(`sha256-${digest.toString('base64')}`)
    expect(integrityOf(buf).startsWith('sha256-')).toBe(true)
  })

  it('collectLibFiles: the marked whitelist selects the root file', () => {
    const dir = tmp()
    const pkg = fakeMarkedPackage(join(dir, 'package'))
    const selected = collectLibFiles(pkg, VENDOR_LIBS.marked) as Array<{ target: string }>
    expect(selected.map((s) => s.target)).toEqual(['marked.min.js'])
  })

  it('collectLibFiles: katex fonts keep only the woff2 subset (woff/ttf stay out)', () => {
    const dir = tmp()
    const pkg = fakeKatexPackage(join(dir, 'package'))
    const selected = collectLibFiles(pkg, VENDOR_LIBS.katex) as Array<{ target: string }>
    expect(selected.map((s) => s.target).sort()).toEqual(['fonts/KaTeX_Main-Regular.woff2', 'katex.min.css', 'katex.min.js'])
  })

  it('collectLibFiles: a missing whitelist file throws (package layout drift is not silent)', () => {
    const dir = tmp()
    const pkg = join(dir, 'package')
    mkdirSync(pkg, { recursive: true }) // no marked.min.js
    expect(() => collectLibFiles(pkg, VENDOR_LIBS.marked)).toThrow(/缺少白名单文件/)
  })

  it('installLib: version directory, 0644 files / 0755 directories, files entries carry bytes/sha256/integrity', () => {
    const dir = tmp()
    const out = join(dir, 'vendor')
    const pkg = fakeMarkedPackage(join(dir, 'package'), '/* marked body */\n')
    const entry = installLib(out, 'marked', '12.0.2', pkg) as { version: string; dir: string; files: Record<string, { bytes: number; sha256: string; integrity: string }> }
    expect(entry.version).toBe('12.0.2')
    expect(entry.dir).toBe('marked@12.0.2')
    const file = join(out, 'marked@12.0.2', 'marked.min.js')
    expect(existsSync(file)).toBe(true)
    const body = readFileSync(file)
    expect(entry.files['marked.min.js']!.bytes).toBe(body.length)
    expect(entry.files['marked.min.js']!.sha256).toBe(sha256Hex(body))
    expect(entry.files['marked.min.js']!.integrity).toBe(integrityOf(body))
    // Permissions: the nginx worker must traverse and read without relying on the build umask.
    expect(statSync(file).mode & 0o777).toBe(0o644)
    expect(statSync(join(out, 'marked@12.0.2')).mode & 0o777).toBe(0o755)
    expect(statSync(out).mode & 0o777).toBe(0o755)
    // No staging directory remains.
    expect(existsSync(join(out, `marked@12.0.2.staging-${process.pid}`))).toBe(false)
  })

  it('buildManifest + writeManifestAtomic: schema fields, atomic write, manifest 0644, no tmp residue', () => {
    const dir = tmp()
    const out = join(dir, 'vendor')
    const pkg = fakeMarkedPackage(join(dir, 'package'))
    const libs = { marked: installLib(out, 'marked', '12.0.2', pkg) }
    const manifest = buildManifest(libs) as { schemaVersion: number; baseUrl: string; generatedAt: string; libs: Record<string, unknown> }
    expect(manifest.schemaVersion).toBe(VENDOR_SCHEMA_VERSION)
    expect(manifest.baseUrl).toBe(VENDOR_BASE_URL)
    expect(manifest.generatedAt).toBeTruthy()
    expect(Object.keys(manifest.libs)).toEqual(['marked'])
    writeManifestAtomic(out, manifest)
    const file = join(out, 'manifest.json')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(manifest)
    expect(statSync(file).mode & 0o777).toBe(0o644)
    expect(existsSync(join(out, `manifest.json.tmp-${process.pid}`))).toBe(false)
  })

  it('verifyVendorTree: a consistent tree passes; size/sha256/missing/traversal/version drift all throw', () => {
    const dir = tmp()
    const out = join(dir, 'vendor')
    const pkg = fakeMarkedPackage(join(dir, 'package'), 'consistent-body')
    const libs = { marked: installLib(out, 'marked', '12.0.2', pkg) }
    const manifest = buildManifest(libs) as { libs: Record<string, { version: string; dir: string; files: Record<string, { bytes: number; sha256: string; integrity: string }> }> }
    writeManifestAtomic(out, manifest)
    const ok = verifyVendorTree(out, manifest) as { count: number }
    expect(ok.count).toBe(1)

    // Size mismatch.
    const badSize = JSON.parse(JSON.stringify(manifest)) as typeof manifest
    badSize.libs.marked!.files['marked.min.js']!.bytes += 1
    expect(() => verifyVendorTree(out, badSize)).toThrow(/size 不一致/)

    // sha256 mismatch.
    const badSha = JSON.parse(JSON.stringify(manifest)) as typeof manifest
    badSha.libs.marked!.files['marked.min.js']!.sha256 = 'f'.repeat(64)
    expect(() => verifyVendorTree(out, badSha)).toThrow(/sha256 不一致/)

    // Missing file.
    rmSync(join(out, 'marked@12.0.2', 'marked.min.js'))
    expect(() => verifyVendorTree(out, manifest)).toThrow(/缺少文件/)

    // Traversal path.
    const traversal = buildManifest({ marked: { version: '12.0.2', dir: 'marked@12.0.2', files: { '../escape.js': { bytes: 1, sha256: 'x'.repeat(64), integrity: 'sha256-x' } } } })
    expect(() => verifyVendorTree(out, traversal)).toThrow(/非法相对路径/)

    // Directory name disagrees with the version.
    const wrongDir = buildManifest({ marked: { version: '12.0.2', dir: 'marked@9.9.9', files: {} } })
    expect(() => verifyVendorTree(out, wrongDir)).toThrow(/目录名与版本不一致/)
  })
})