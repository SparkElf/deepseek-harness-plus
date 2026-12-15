/** Plus distribution publish wrapper: peer-range expansion and the packed-tarball workspace gate. */

// @ts-expect-error The publisher is runtime JavaScript without declaration artifacts.
import { rewrite, verifyPackedTarball } from './publish-plus.mjs'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, onTestFinished } from 'vitest'

const root = fileURLToPath(new URL('../..', import.meta.url))

function scratch(): string {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-publish-plus-spec-'))
  onTestFinished(() => { rmSync(directory, { recursive: true, force: true }) })
  return directory
}

/** The payload files the packed-tarball gate requires, with parseable lib stubs. */
const PAYLOAD_FILES = [
  'cordis.patch.yml',
  'README.md',
  'README.zh.md',
  'README.i18n.yaml',
  'lib/bin.js',
  'lib/index.js',
  'lib/apply.js',
  'lib/types/index.d.ts',
  'lib/types/apply.d.ts',
]

function packedFixture(peerRange: string): { tarball: string; staging: string } {
  const staging = scratch()
  const packageDir = join(staging, 'fixture', 'package')
  mkdirSync(packageDir, { recursive: true })
  const manifest = {
    name: '@sparkelf/dsh-plus-fixture',
    version: '0.0.0',
    peerDependencies: { '@deepseek-ai/cordis': peerRange },
  }
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  for (const rel of PAYLOAD_FILES) {
    const path = join(packageDir, rel)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, rel.endsWith('.js') ? 'void 0\n' : '# fixture\n')
  }
  const tarball = join(staging, 'fixture.tgz')
  execFileSync('tar', ['-czf', tarball, '-C', join(staging, 'fixture'), 'package'])
  return { tarball, staging }
}

describe('publish-plus workspace expansion', () => {
  it('expands a peerDependencies workspace:~ range to the vendored cordis version', () => {
    const vendored = JSON.parse(readFileSync(join(root, 'vendor/cordis/package.json'), 'utf8')) as { version: string }
    const map: Record<string, string> = { '@deepseek-ai/cordis': 'workspace:~' }
    rewrite(map)
    expect(map['@deepseek-ai/cordis']).toBe(`~${vendored.version}`)
  })

  it('expands a dependencies workspace:* range to the linked member version', () => {
    const linked = JSON.parse(
      readFileSync(join(root, 'node_modules/@deepseek-ai/dsh-computer-use/package.json'), 'utf8'),
    ) as { version: string }
    const map: Record<string, string> = { '@deepseek-ai/dsh-computer-use': 'workspace:*' }
    rewrite(map)
    expect(map['@deepseek-ai/dsh-computer-use']).toBe(linked.version)
  })

  it('leaves concrete ranges untouched', () => {
    const map: Record<string, string> = { semver: '>=7.7.3', yaml: '>=2.9.0' }
    rewrite(map)
    expect(map).toEqual({ semver: '>=7.7.3', yaml: '>=2.9.0' })
  })
})

describe('publish-plus packed tarball gate', () => {
  it('rejects a packed peerDependencies range still on the workspace protocol', () => {
    const { tarball, staging } = packedFixture('workspace:~')
    expect(() => { verifyPackedTarball(tarball, staging) }).toThrow(/unexpanded workspace range in packed peerDependencies/u)
  })

  it('accepts the same payload once the peer range is expanded', () => {
    const { tarball, staging } = packedFixture('>=4.0.1')
    expect(() => { verifyPackedTarball(tarball, staging) }).not.toThrow()
  })

  it('rejects a packed tarball carrying the retired official-closure generated module (#931 tombstone)', () => {
    const { tarball, staging } = packedFixture('>=4.0.1')
    const packageDir = join(staging, 'fixture', 'package')
    for (const rel of ['lib/types/official-closure.generated.d.ts', 'lib/types/official-closure.generated.js']) {
      writeFileSync(join(packageDir, rel), 'void 0\n')
    }
    execFileSync('tar', ['-czf', tarball, '-C', join(staging, 'fixture'), 'package'])
    expect(() => { verifyPackedTarball(tarball, staging) }).toThrow(/retired republish-layer output/u)
  })
})

/** A distribution tarball that declares editions, with or without the per-edition profile lockfile. */
function editionFixture(withLockfile: boolean): { tarball: string; staging: string } {
  const staging = scratch()
  const packageDir = join(staging, 'fixture', 'package')
  mkdirSync(packageDir, { recursive: true })
  const manifest = {
    name: '@sparkelf/dsh-plus-fixture', version: '0.0.0',
    dshPlus: { editions: { personal: {}, 'intranet-team': {} } },
  }
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  for (const rel of PAYLOAD_FILES) {
    const path = join(packageDir, rel)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, rel.endsWith('.js') ? 'void 0\n' : '# fixture\n')
  }
  if (withLockfile) {
    for (const edition of ['personal', 'intranet-team']) {
      const dir = join(packageDir, 'profile-lockfile', edition)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n")
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'dsh-profile-' + edition, private: true }))
    }
  }
  const tarball = join(staging, 'fixture.tgz')
  execFileSync('tar', ['-czf', tarball, '-C', join(staging, 'fixture'), 'package'])
  return { tarball, staging }
}

describe('publish-plus profile lockfile gate', () => {
  it('rejects a distribution tarball missing an edition lockfile', () => {
    const { tarball, staging } = editionFixture(false)
    expect(() => { verifyPackedTarball(tarball, staging) }).toThrow(/missing profile lockfile profile-lockfile\/personal\/pnpm-lock.yaml/u)
  })
  it('accepts a distribution tarball carrying every edition lockfile', () => {
    const { tarball, staging } = editionFixture(true)
    expect(() => { verifyPackedTarball(tarball, staging) }).not.toThrow()
  })
})

// The --pack-out option (parseArgs `packOut`) is the retain destination. The npm pack --json
// output must not shadow it: a local `const packOut = execFileSync('npm', ['pack' ...])` made the
// retain block mkdir(dirname(<JSON string>)) and fail ENAMETOOLONG on every publish.
describe('publish-plus --pack-out retain destination', () => {
  const source = readFileSync(fileURLToPath(new URL('./publish-plus.mjs', import.meta.url)), 'utf8')
  it('names the npm pack JSON output distinctly from the --pack-out option', () => {
    expect(source).toContain("const packJson = execFileSync('npm', ['pack', '--json'")
    expect(source).not.toContain("const packOut = execFileSync('npm', ['pack'")
  })
  it('retains the verified tarball at the --pack-out option path', () => {
    expect(source).toContain('copyFileSync(tarballPath, packOut)')
  })
})

// tsc keeps a retired source's emit forever; the #931 official-closure residue shipped in the
// published tarball because nothing removed lib/types before the rebuild. The clean must run
// before tsc, or the same stale output is repacked.
describe('publish-plus clean-before-pack', () => {
  const source = readFileSync(fileURLToPath(new URL('./publish-plus.mjs', import.meta.url)), 'utf8')
  it('removes the stale declaration tree before the tsc rebuild', () => {
    const clean = source.indexOf("rmSync(join(plusDir, 'lib', 'types')")
    const tsc = source.indexOf("'tsc-compat', '-b', 'packages/bundle/plus'")
    expect(clean).toBeGreaterThan(-1)
    expect(tsc).toBeGreaterThan(clean)
  })
  it('invalidates the incremental state beside outDir before the tsc rebuild', () => {
    // tsrs stores lib/tsconfig.tsbuildinfo outside lib/types; a clean that misses it lets the
    // rebuild skip emit, and tsdown then refuses every lib/types entry (UNRESOLVED_ENTRY).
    const clean = source.indexOf("rmSync(join(plusDir, 'lib', 'tsconfig.tsbuildinfo')")
    const tsc = source.indexOf("'tsc-compat', '-b', 'packages/bundle/plus'")
    expect(clean).toBeGreaterThan(-1)
    expect(tsc).toBeGreaterThan(clean)
  })
})

// The frozen-apply gate consumes the shipped lockfile through the full apply chain and boots the
// carrier, runs a turn, and checks session recovery. A real publish waits on that one evidence run
// bound to the tarball digest. The verifier's negative controls live in
// registry-frozen-apply.spec.mjs; these pin the publish wiring.
describe('publish-plus frozen-apply evidence gate', () => {
  const source = readFileSync(fileURLToPath(new URL('./publish-plus.mjs', import.meta.url)), 'utf8')
  it('requires the frozen-apply evidence for a real publish', () => {
    expect(source).toContain('a real publish requires --frozen-apply-evidence')
    expect(source).toContain('verifyFrozenApplyEvidence(frozenApplyEvidence, tarballPath)')
  })
  it('parses --frozen-apply-evidence with a non-empty path guard', () => {
    expect(source).toContain("'--frozen-apply-evidence'")
    expect(source).toContain('publish-plus: --frozen-apply-evidence requires a non-empty path')
  })
  it('keeps the evidence requirement inside the non-dry-run block and drops the retired boot-smoke flag', () => {
    const blockStart = source.indexOf('// Pre-publish gate')
    const blockEnd = source.indexOf('const publishArgs')
    expect(blockStart).toBeGreaterThan(-1)
    expect(blockEnd).toBeGreaterThan(blockStart)
    const block = source.slice(blockStart, blockEnd)
    expect(block).toContain('if (!dryRun) {')
    expect(block).toContain('a real publish requires --frozen-apply-evidence')
    expect(source).not.toContain('--boot-smoke-evidence')
    expect(source).not.toContain('verifyBootSmokeEvidence')
  })
})
