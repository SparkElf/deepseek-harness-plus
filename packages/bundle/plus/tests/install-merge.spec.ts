import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { profileInstallArgs, profileLockfileMatchesManifest } from '../src/apply.ts'
import { repointCandidatesToPacks } from '../src/profile.ts'
import { readOfficialRoster, writeProfilePnpmfile } from '../src/profile-pnpmfile.ts'
import { createHash } from 'node:crypto'

const nodeRequire = createRequire(import.meta.url)

// The install-merge knives: (b) official packages are source-linked and stripped from the profile
// install graph, (c) a present profile lockfile freezes the install offline through CLI flags.
// Each case owns its temporary directory and removes it afterward (scripts/AGENTS.md execution model).
const fixtures: string[] = []
afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
  vi.restoreAllMocks()
})

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-install-merge-'))
  fixtures.push(root)
  return root
}

describe('(c) profile install mode follows the profile lockfile', () => {
  it('detects a profile lockfile whose importer specifiers disagree with the manifest', () => {
    const profile = fixture()
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'manifest-proof', private: true, version: '0.0.0', dependencies: { '@sparkelf/dsh-wechat': '^0.1.3' },
    }, null, 2) + '\n')
    writeFileSync(join(profile, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      '@sparkelf/dsh-wechat':\n        specifier: 0.1.2\n        version: 0.1.2\n")
    expect(profileLockfileMatchesManifest(profile)).toBe(false)
    writeFileSync(join(profile, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      '@sparkelf/dsh-wechat':\n        specifier: ^0.1.3\n        version: 0.1.3\n")
    expect(profileLockfileMatchesManifest(profile)).toBe(true)
  })

  it('passes frozen and offline on the CLI when a profile lockfile exists', () => {
    const profile = fixture()
    writeFileSync(join(profile, 'pnpm-lock.yaml'), 'lockfileVersion: \'9.0\'\n')
    expect(profileInstallArgs(profile)).toEqual(['install', '--frozen-lockfile', '--offline'])
  })

  it('falls back to a non-frozen online install and warns when no lockfile exists', () => {
    const profile = fixture()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(profileInstallArgs(profile)).toEqual(['install', '--no-frozen-lockfile'])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no pnpm-lock.yaml'))
  })

  it('negative control: a mismatched lockfile under the frozen flags is refused, not silently updated', () => {
    const profile = fixture()
    // The manifest declares a dependency the lockfile does not carry, so a frozen install must
    // refuse with ERR_PNPM_OUTDATED_LOCKFILE rather than re-resolve. This is the assertion that
    // proves the CLI flags actually enforce frozen (pnpm 11 ignores npm_config_* and a CLI
    // --no-frozen-lockfile would override PNPM_CONFIG_FROZEN_LOCKFILE).
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'frozen-proof', private: true, version: '0.0.0', dependencies: { semver: '7.7.3' },
    }, null, 2) + '\n')
    writeFileSync(join(profile, 'pnpm-lock.yaml'), 'lockfileVersion: \'9.0\'\nsettings:\n  autoInstallPeers: true\nimporters:\n  .:\n    dependencies: {}\n')
    const result = spawnSync('pnpm', ['install', '--frozen-lockfile', '--offline'], { cwd: profile, encoding: 'utf8' })
    expect(result.status).not.toBe(0)
    expect(result.stdout + result.stderr).toContain('ERR_PNPM_OUTDATED_LOCKFILE')
  }, 60_000)

  it('frozen install accepts a lockfile whose pnpmfileChecksum matches the written pnpmfile', () => {
    const profile = fixture()
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'frozen-pnpmfile-proof', private: true, version: '0.0.0', dependencies: {},
    }, null, 2) + '\n')
    writeFileSync(join(profile, 'pnpm-workspace.yaml'), 'autoInstallPeers: false\n')
    writeProfilePnpmfile(profile, ['@deepseek-ai/dsh-tools'])
    const checksum = 'sha256-' + createHash('sha256').update(readFileSync(join(profile, '.pnpmfile.cjs'))).digest('base64')
    writeFileSync(join(profile, 'pnpm-lock.yaml'),
      'lockfileVersion: \'9.0\'\nsettings:\n  autoInstallPeers: false\n  excludeLinksFromLockfile: false\npnpmfileChecksum: ' + checksum + '\nimporters:\n  .:\n    dependencies: {}\n')
    const result = spawnSync('pnpm', ['install', '--frozen-lockfile', '--offline'], { cwd: profile, encoding: 'utf8' })
    expect(result.stdout + result.stderr).not.toContain('ERR_PNPM_LOCKFILE_CONFIG_MISMATCH')
    expect(result.status).toBe(0)
  }, 60_000)

  it('negative control: a pnpmfile whose bytes differ from the lockfile checksum is refused', () => {
    const profile = fixture()
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'frozen-pnpmfile-proof', private: true, version: '0.0.0', dependencies: {},
    }, null, 2) + '\n')
    writeFileSync(join(profile, 'pnpm-workspace.yaml'), 'autoInstallPeers: false\n')
    writeProfilePnpmfile(profile, ['@deepseek-ai/dsh-tools'])
    // The recorded checksum describes a different roster — the shape of the shipped-lockfile
    // defect where generation and consumption wrote different pnpmfile bytes.
    const other = fixture()
    writeProfilePnpmfile(other, ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-session'])
    const checksum = 'sha256-' + createHash('sha256').update(readFileSync(join(other, '.pnpmfile.cjs'))).digest('base64')
    writeFileSync(join(profile, 'pnpm-lock.yaml'),
      'lockfileVersion: \'9.0\'\nsettings:\n  autoInstallPeers: false\n  excludeLinksFromLockfile: false\npnpmfileChecksum: ' + checksum + '\nimporters:\n  .:\n    dependencies: {}\n')
    const result = spawnSync('pnpm', ['install', '--frozen-lockfile', '--offline'], { cwd: profile, encoding: 'utf8' })
    expect(result.status).not.toBe(0)
    expect(result.stdout + result.stderr).toContain('ERR_PNPM_LOCKFILE_CONFIG_MISMATCH')
    expect(result.stdout + result.stderr).toContain('pnpmfileChecksum')
  }, 60_000)
})

describe('(b) the profile pnpmfile strips source-linked official packages', () => {
  it('writes an OMITTED_OFFICIAL hook that removes official edges from third-party manifests', () => {
    const profile = fixture()
    const officials = ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-session']
    expect(writeProfilePnpmfile(profile, officials)).toBe(true)
    const pnpmfile = join(profile, '.pnpmfile.cjs')
    expect(existsSync(pnpmfile)).toBe(true)
    const content = readFileSync(pnpmfile, 'utf8')
    expect(content).toContain('OMITTED_OFFICIAL')
    for (const name of officials) expect(content).toContain(name)

    // Load the generated hook and prove readPackage deletes the official dependency edges while
    // leaving third-party dependencies intact, so pnpm never fetches a duplicate registry copy.
    const module = { exports: {} as { hooks: { readPackage: (pkg: Record<string, unknown>) => Record<string, unknown> } } }
    const loader = new Function('module', 'exports', 'require', content)
    loader(module, module.exports, nodeRequire)
    const pkg = {
      name: '@sparkelf/dsh-example',
      dependencies: { '@deepseek-ai/dsh-tools': '0.3.0-rc.1', yaml: '2.9.0' },
      optionalDependencies: { '@deepseek-ai/dsh-session': '0.3.0-rc.1' },
      peerDependencies: { '@deepseek-ai/dsh-tools': '0.3.0-rc.1' },
    }
    const read = module.exports.hooks.readPackage(pkg)
    expect(read.dependencies).toEqual({ yaml: '2.9.0' })
    expect(read.optionalDependencies).toEqual({})
    // peerDependencies are not stripped: the source-linked official package still satisfies them.
    expect(read.peerDependencies).toEqual({ '@deepseek-ai/dsh-tools': '0.3.0-rc.1' })
  })

  it('writes deterministic bytes for an empty roster and reports no change on a second write', () => {
    const profile = fixture()
    expect(writeProfilePnpmfile(profile, [])).toBe(true)
    expect(writeProfilePnpmfile(profile, [])).toBe(false)
    const content = readFileSync(join(profile, '.pnpmfile.cjs'), 'utf8')
    expect(content).toContain('new Set([])')
    // The vendored-xlsx path resolves inside the hook at pnpm runtime, so neither the environment
    // override nor the tarball's presence on this host may change the written bytes.
    const other = fixture()
    vi.stubEnv('DSH_PLUS_VENDORED_XLSX', join(profile, 'custom-xlsx.tgz'))
    try {
      expect(writeProfilePnpmfile(other, [])).toBe(true)
    } finally {
      vi.unstubAllEnvs()
    }
    expect(readFileSync(join(other, '.pnpmfile.cjs'), 'utf8')).toBe(content)
  })

  it('canonicalizes the roster: deduplicated and sorted regardless of input order', () => {
    const a = fixture()
    const b = fixture()
    writeProfilePnpmfile(a, ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-session', '@deepseek-ai/dsh-tools'])
    writeProfilePnpmfile(b, ['@deepseek-ai/dsh-session', '@deepseek-ai/dsh-tools'])
    expect(readFileSync(join(a, '.pnpmfile.cjs'), 'utf8')).toBe(readFileSync(join(b, '.pnpmfile.cjs'), 'utf8'))
  })

  it('readOfficialRoster enumerates the @deepseek-ai/* workspaces of a bare checkout', () => {
    const root = fixture()
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'official-fixture', private: true }) + '\n')
    writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*/*\n')
    for (const [dir, name] of [['packages/core/tools', '@deepseek-ai/dsh-tools'], ['packages/core/session', '@deepseek-ai/dsh-session'], ['packages/bundle/plus', '@sparkelf/dsh-plus']] as const) {
      mkdirSync(join(root, dir), { recursive: true })
      writeFileSync(join(root, dir, 'package.json'), JSON.stringify({ name, version: '0.3.0-rc.1' }) + '\n')
    }
    expect(readOfficialRoster(root)).toEqual(['@deepseek-ai/dsh-session', '@deepseek-ai/dsh-tools'])
  }, 60_000)
})

// (a) Install-count reduction guards. The measured host flow (plus-201 build log) runs three
// installs — pre-install, profile install, source install — plus a post-apply reuse that skips the
// duplicate dsh-plus-build install/build; the image runs three (source-deps, apply source, apply
// profile). These pins keep the three conditional guards that produced the reduction from ~4-5
// host installs. The remaining step to two (move composition before the pre-install and pre-resolve
// range dependencies so the pre-install is skipped) is tracked in the Agent Note and lands with the
// install-merge rebase; this spec does not claim two.
describe('(a) install-count reduction guards', () => {
  const applySource = readFileSync(fileURLToPath(new URL('../src/apply.ts', import.meta.url)), 'utf8')

  it('runs the source install only when node_modules is absent or a source patch touches manifests', () => {
    expect(applySource).toContain("if (!existsSync(resolve(dshRoot, 'node_modules')) || manifestTouched)")
  })

  it('skips the pre-install when every dependency and npm patch target resolves without it', () => {
    expect(applySource).toContain('if (!canResolveWithoutPreinstall)')
    expect(applySource).toContain('needsProfileInstall: !ranPreinstall && (requirementsChanged || missingInstalled || compositionChanged || lockfileStale)')
  })

  it('runs the profile install only when composition or patch configuration changed', () => {
    expect(applySource).toContain('if (profileChanged || workspace.changed)')
  })
})

// The apply path installs the profile in applySelectedPatches (and the prepareSelection pre-install),
// not through installProfilePackages. Both must repoint unpublished candidates at local packs before
// pnpm resolves them, sharing repointCandidatesToPacks with the registry install path; otherwise the
// carrier launcher pin ensureProfile adds resolves from the registry and fails NO_MATCHING_VERSION.
describe('apply-path packs repoint before profile install', () => {
  const applySource = readFileSync(fileURLToPath(new URL('../src/apply.ts', import.meta.url)), 'utf8')

  it('repoints packs before both apply-path profile installs', () => {
    const applyBlock = applySource.slice(applySource.indexOf('function applySelectedPatches'))
    const repointAt = applyBlock.indexOf('repointProfilePacks(profileDirectory)')
    const installAt = applyBlock.indexOf("runPnpm(profileDirectory, installArgs, 'pnpm install in Plus profile')")
    expect(repointAt).toBeGreaterThan(-1)
    expect(repointAt).toBeLessThan(installAt)
    const preinstallBlock = applySource.slice(applySource.indexOf('let ranPreinstall = false'))
    expect(preinstallBlock.indexOf('repointProfilePacks(profileDirectory)')).toBeGreaterThan(-1)
  })

  it('repoints the carrier launcher pin at a version-matched pack and leaves a published pin untouched', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-apply-repoint-'))
    try {
      const profile = join(root, 'profile')
      const packs = join(root, 'packs')
      const staging = join(root, 'staging', 'package')
      mkdirSync(profile, { recursive: true })
      mkdirSync(packs, { recursive: true })
      mkdirSync(staging, { recursive: true })
      writeFileSync(join(staging, 'package.json'), JSON.stringify({ name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.280' }, null, 2) + '\n')
      spawnSync('tar', ['-czf', join(packs, 'sparkelf-dsh-plus-0.2.9-alpha.280.tgz'), '-C', join(root, 'staging'), 'package'])
      writeFileSync(join(profile, 'package.json'), JSON.stringify({
        name: 'profile', private: true, version: '0.0.0',
        dependencies: { '@sparkelf/dsh-plus': '0.2.9-alpha.280', '@sparkelf/dsh-bot-agent': '0.2.9-alpha.279' },
      }, null, 2) + '\n')
      repointCandidatesToPacks(profile, packs)
      const deps = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')).dependencies
      expect(deps['@sparkelf/dsh-plus']).toBe(`file:${join(packs, 'sparkelf-dsh-plus-0.2.9-alpha.280.tgz')}`)
      expect(deps['@sparkelf/dsh-bot-agent']).toBe('0.2.9-alpha.279')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('(d) frozen install fetch runs after npm-patch materialization', () => {
  const applySource = readFileSync(fileURLToPath(new URL('../src/apply.ts', import.meta.url)), 'utf8')

  it('apply fetches the store after materializing patches and before the frozen install', () => {
    const applyBlock = applySource.slice(applySource.indexOf('function applySelectedPatches'))
    const materialize = applyBlock.indexOf('const materialized = materializePatchFiles(profileDirectory, patches)')
    const fetch = applyBlock.indexOf("runPnpm(profileDirectory, ['fetch', '--config.node-linker=isolated', '--config.minimumReleaseAge=0'], 'pnpm fetch Plus profile store')")
    const install = applyBlock.indexOf("runPnpm(profileDirectory, installArgs, 'pnpm install in Plus profile')")
    expect(materialize).toBeGreaterThan(-1)
    expect(fetch).toBeGreaterThan(materialize)
    expect(install).toBeGreaterThan(fetch)
    // The fetch must use the isolated linker: a hoisted fetch applies patches while laying out
    // node_modules and chdirs into a package directory that does not exist yet (ENOENT exit 254).
    expect(fetch).toBeGreaterThan(-1)
    expect(applySource).toContain("'fetch', '--config.node-linker=isolated'")
  })

  it('negative control: pnpm fetch refuses a lockfile whose patchedDependencies payload is absent', () => {
    const profile = fixture()
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'fetch-proof', private: true, version: '0.0.0', dependencies: { '@anysearch/anysearch-dsh': '0.1.8' },
    }, null, 2) + '\n')
    // The skeleton workspace declares no patchedDependencies while the shipped lockfile does:
    // the fetch cannot resolve the patch payload path and refuses, exactly as the host build did.
    writeFileSync(join(profile, 'pnpm-workspace.yaml'), "autoInstallPeers: false\n")
    writeFileSync(join(profile, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\nsettings:\n  autoInstallPeers: false\n  excludeLinksFromLockfile: false\npatchedDependencies:\n  '@anysearch/anysearch-dsh@0.1.8': 0000000000000000000000000000000000000000000000000000000000000000\nimporters:\n  .:\n    dependencies:\n      '@anysearch/anysearch-dsh':\n        specifier: 0.1.8\n        version: 0.1.8\n")
    // The patch payload is deliberately not materialized: a fetch before apply materializes it
    // must refuse, which is why the fetch belongs inside apply after materializePatchFiles.
    const result = spawnSync('pnpm', ['fetch', '--config.minimumReleaseAge=0'], { cwd: profile, encoding: 'utf8' })
    expect(result.status).not.toBe(0)
    // With the payload absent pnpm refuses on the patch configuration (the exact code depends on
    // lockfile completeness: PATCH_FILE_PATH_MISSING for a full lockfile, UNUSED_PATCH for a bare one).
    expect(result.stdout + result.stderr).toMatch(/ERR_PNPM_(PATCH_FILE_PATH_MISSING|UNUSED_PATCH)/u)
  }, 60_000)
})
