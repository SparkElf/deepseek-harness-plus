import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { alignReplacedPackageNames, assertProfileBundles, ensureProfile, isWithin, pnpmAvailable, pnpmInstallCommand, pnpmInstallCommands, registryOrder, repointCandidatesToPacks, resolveDistributionDirectory } from '../src/profile.ts'
import { writeProfilePnpmfile } from '../src/profile-pnpmfile.ts'

const roots: string[] = []
const require = createRequire(import.meta.url)

function withEnv(overrides: Record<string, string | undefined>, fn: () => void): void {
  const saved = new Map<string, string | undefined>()
  for (const key of Object.keys(overrides)) {
    saved.set(key, process.env[key])
    const value = overrides[key]
    if (value === undefined) Reflect.deleteProperty(process.env, key)
    else process.env[key] = value
  }
  try {
    fn()
  } finally {
    for (const [key, value] of saved.entries()) {
      if (value === undefined) Reflect.deleteProperty(process.env, key)
      else process.env[key] = value
    }
  }
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/**
 * Lay out an installation the way npm does: the distribution nested under the
 * consumer's own \`node_modules\`.
 * @returns the consumer root, holding a \`package.json\` and the nested distribution.
 */
function installedTree(): string {
  const root = join(tmpdir(), 'dsh-plus-anchor-' + String(Math.random()).slice(2))
  roots.push(root)
  const distribution = join(root, 'node_modules', '@sparkelf', 'dsh-plus')
  mkdirSync(distribution, { recursive: true })
  writeFileSync(join(root, 'package.json'), '{' + JSON.stringify('name') + ':' + JSON.stringify('consumer') + '}')
  writeFileSync(join(distribution, 'package.json'), '{' + JSON.stringify('name') + ':' + JSON.stringify('@sparkelf/dsh-plus') + '}')
  return root
}

describe('resolveDistributionDirectory', () => {
  it('accepts a distribution nested under the anchor', () => {
    // The resolved package sits at \`<root>/node_modules/@sparkelf/dsh-plus\`, not beside
    // the anchor, so containment must look downward as well as sideways.
    const root = installedTree()
    expect(resolveDistributionDirectory(join(root, 'package.json'))).toBe(
      join(root, 'node_modules', '@sparkelf', 'dsh-plus'),
    )
  })
})

describe('path containment', () => {
  it('accepts a nested path on this platform', () => {
    expect(isWithin(join('/a', 'b', 'c'), join('/a', 'b'))).toBe(true)
    expect(isWithin(join('/a', 'b'), join('/a', 'b'))).toBe(true)
  })

  it('rejects a path outside the parent', () => {
    expect(isWithin('/a/c', '/a/b')).toBe(false)
    expect(isWithin('/a', '/a/b')).toBe(false)
    // A sibling whose name merely starts with the parent's is not inside it.
    expect(isWithin('/a/bc', '/a/b')).toBe(false)
  })

  it('accepts a nested Windows path', () => {
    // A global install on Windows separates with a backslash. Reading containment as
    // text against a hardcoded \`/\` reported the distribution as sitting outside its own
    // tree, which is the failure every Windows installation hit.
    const parent = win32.join('D:\\', 'software', 'node_modules', '@sparkelf', 'dsh-plus')
    const nested = win32.join(parent, 'node_modules', '@sparkelf', 'dsh-plus')
    expect(isWithin(nested, parent, 'win32')).toBe(true)
    expect(isWithin(parent, parent, 'win32')).toBe(true)
    // The rejected comparison, kept visible: this is what the check must not do.
    expect(nested.startsWith(parent + '/')).toBe(false)
  })

  it('rejects a Windows path outside the parent', () => {
    const parent = win32.join('D:\\', 'software', 'node_modules', '@sparkelf', 'dsh-plus')
    expect(isWithin(win32.join('D:\\', 'other'), parent, 'win32')).toBe(false)
    // A sibling whose name starts with the parent's is not inside it.
    expect(isWithin(parent + 'x', parent, 'win32')).toBe(false)
  })
})

describe('alignReplacedPackageNames', () => {
  /**
   * Lay out one replaced package the way an override installs it: our build at the
   * official path, still declaring our name.
   * @param profileModules - the profile's `node_modules` directory.
   * @param entry - the official package directory name.
   * @returns the manifest path.
   */
  function replaced(profileModules: string, entry: string): string {
    const directory = join(profileModules, '@deepseek-ai', entry)
    mkdirSync(directory, { recursive: true })
    const manifest = join(directory, 'package.json')
    writeFileSync(manifest, JSON.stringify({ name: '@sparkelf/' + entry, version: '1.2.3' }, null, 2) + '\n')
    return manifest
  }

  it('makes a replaced package declare the location it occupies', () => {
    // The client module system resolves a loader entry declared name and then requires
    // the manifest it finds to declare that same name. An override installs our build at
    // the official path while the manifest keeps naming our scope, so the package owned
    // no browser module and its panels silently never rendered.
    const root = join(tmpdir(), 'dsh-plus-names-' + String(Math.random()).slice(2))
    roots.push(root)
    const modules = join(root, 'node_modules')
    const manifest = replaced(modules, 'dsh-client-ui-settings-models')
    alignReplacedPackageNames(modules)
    const written = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string }
    expect(written.name).toBe('@deepseek-ai/dsh-client-ui-settings-models')
  })

  it('replaces the manifest rather than writing through it', () => {
    // pnpm hard-links a manifest into its content-addressed store. Writing through the
    // link would edit every profile that shares the store entry, so the rewrite must
    // create a new file and move it into place.
    const root = join(tmpdir(), 'dsh-plus-names-' + String(Math.random()).slice(2))
    roots.push(root)
    const modules = join(root, 'node_modules')
    const manifest = replaced(modules, 'dsh-tools')
    const before = statSync(manifest)
    alignReplacedPackageNames(modules)
    const after = statSync(manifest)
    expect(after.ino).not.toBe(before.ino)
    expect(after.nlink).toBe(1)
  })

  it('leaves a package that already declares the right name alone', () => {
    const root = join(tmpdir(), 'dsh-plus-names-' + String(Math.random()).slice(2))
    roots.push(root)
    const modules = join(root, 'node_modules')
    const manifest = replaced(modules, 'dsh-agent-presets')
    writeFileSync(manifest, JSON.stringify({ name: '@deepseek-ai/dsh-agent-presets' }, null, 2) + '\n')
    const before = statSync(manifest)
    alignReplacedPackageNames(modules)
    expect(statSync(manifest).ino).toBe(before.ino)
  })

  it('aligns the typert manifest owner with the renamed package (dual-loader consistency)', () => {
    // typert-loader requires the manifest owner package to equal the exporting package name;
    // the client loader requires the package name to equal its directory. Renaming the package
    // without rewriting the typert owner leaves the two loaders disagreeing, so the rewrite
    // must move both together.
    const root = join(tmpdir(), 'dsh-plus-names-' + String(Math.random()).slice(2))
    roots.push(root)
    const modules = join(root, 'node_modules')
    const manifest = replaced(modules, 'dsh-permission-presets')
    const lib = join(dirname(manifest), 'lib')
    mkdirSync(lib, { recursive: true })
    writeFileSync(join(lib, 'typert.host.js'), "export default { package: '@sparkelf/dsh-permission-presets', types: {} }\n")
    writeFileSync(join(lib, 'typert.remote-client.js'), "export default { package: '@sparkelf/dsh-permission-presets' }\n")
    alignReplacedPackageNames(modules)
    expect((JSON.parse(readFileSync(manifest, 'utf8')) as { name: string }).name).toBe('@deepseek-ai/dsh-permission-presets')
    for (const face of ['typert.host.js', 'typert.remote-client.js']) {
      const text = readFileSync(join(lib, face), 'utf8')
      expect(text).toContain("package: '@deepseek-ai/dsh-permission-presets'")
      expect(text).not.toContain("package: '@sparkelf/dsh-permission-presets'")
    }
  })
})

describe('writeProfilePnpmfile source-linked official stripping', () => {
  it('strips source-linked @deepseek-ai/* edges from dependencies while keeping peers intact', () => {
    const root = join(tmpdir(), 'dsh-plus-pnpmfile-official-' + String(Math.random()).slice(2))
    roots.push(root)
    mkdirSync(root, { recursive: true })
    const written = writeProfilePnpmfile(root, ['@deepseek-ai/dsh-home-paths', '@deepseek-ai/schemastery'])
    expect(written).toBe(true)
    const loaded = require(join(root, '.pnpmfile.cjs')) as {
      hooks: {
        readPackage: (pkg: {
          dependencies?: Record<string, string>
          peerDependencies?: Record<string, string>
        }) => {
          dependencies?: Record<string, string>
          peerDependencies?: Record<string, string>
        }
      }
    }
    const rewritten = loaded.hooks.readPackage({
      dependencies: { '@deepseek-ai/dsh-home-paths': '0.3.0-alpha.1', '@deepseek-ai/schemastery': '^3.18.2', yaml: '^2.9.0' },
      peerDependencies: { '@deepseek-ai/dsh-home-paths': '0.3.0-alpha.1' },
    })
    expect(rewritten.dependencies).toEqual({ yaml: '^2.9.0' })
    expect(rewritten.peerDependencies).toEqual({ '@deepseek-ai/dsh-home-paths': '0.3.0-alpha.1' })
  })
})

describe('assertProfileBundles', () => {
  function profileWith(bundles: string[], installed: string[]): string {
    const root = join(tmpdir(), 'dsh-plus-assert-bundles-' + String(Math.random()).slice(2))
    roots.push(root)
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ dsh: { profile: { bundles } } }) + '\n')
    for (const name of installed) {
      const dir = join(root, 'node_modules', name)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0' }) + '\n')
    }
    return root
  }
  it('refuses a mounted bundle the profile did not install', () => {
    const root = profileWith(['@deepseek-ai/dsh-web-app'], [])
    expect(() => assertProfileBundles(root)).toThrow(/mounts bundles it did not install: @deepseek-ai\/dsh-web-app/u)
  })
  it('passes when every mounted bundle is installed', () => {
    const root = profileWith(['@deepseek-ai/dsh-web-app'], ['@deepseek-ai/dsh-web-app'])
    expect(() => assertProfileBundles(root)).not.toThrow()
  })
})

describe('Windows pnpm invocation', () => {
  it('runs pnpm through the shell on Windows', () => {
    // \`spawnSync\` on a \`.cmd\` shim fails with EINVAL: Windows resolves a command name
    // through its shell. The profile install passed 'pnpm.cmd' as the executable and
    // stopped every Windows installation at 'spawnSync pnpm.cmd EINVAL'. The source is
    // read rather than executed because the failure needs Windows to reproduce.
    const source = readFileSync(new URL('../src/profile.ts', import.meta.url), 'utf8')
    const runner = source.slice(source.indexOf('function installWithRegistryFallback'))
    expect(runner.slice(0, runner.indexOf('\n}'))).toContain('shell: process.platform === \'win32\'')
  })
})

describe('pnpm prerequisite', () => {
  it('offers an install command a consumer already has', () => {
    // pnpm is a prerequisite the distribution cannot carry: the profile installs its own
    // tree so its overrides apply, and only pnpm reads overrides from a workspace. A
    // missing pnpm stopped every first Windows start with a raw shell error naming no
    // remedy, so the commands are checked rather than left to the shell.
    const commands = pnpmInstallCommands()
    expect(commands.length).toBeGreaterThan(0)
    expect(commands[0]).toBe(pnpmInstallCommand())
    for (const command of commands) {
      expect(command).toContain('pnpm')
    }
  })

  it('downloads pnpm from the preferred registry', () => {
    // pnpm is not on the npmjs origin only: an installer that reaches the origin while
    // the profile install reaches the mirror makes the first of the two the slow one.
    withEnv(
      {
        DSH_PLUS_INSTALL_REGISTRY: undefined,
        npm_config_registry: undefined,
        NPM_CONFIG_REGISTRY: undefined,
        LC_ALL: undefined,
        LANG: 'zh_CN.UTF-8',
        TZ: 'UTC',
      },
      () => {
        const npm = pnpmInstallCommands().find(command => command.startsWith('npm '))
        expect(npm).toContain('--registry https://registry.npmmirror.com')
      },
    )
  })

  it('prefers corepack, which ships with Node', () => {
    // Corepack needs no download and no elevation, so a first start should ask for it
    // before reaching for npm.
    expect(pnpmInstallCommand()).toBe('corepack enable pnpm')
  })

  it('reports pnpm as unavailable when the command cannot run', () => {
    // The probe is what decides whether to prompt. An empty PATH cannot resolve pnpm, so
    // this exercises the branch the prompt depends on without needing it absent globally.
    const savedPath = process.env.PATH
    process.env.PATH = ''
    try {
      expect(pnpmAvailable()).toBe(false)
    } finally {
      process.env.PATH = savedPath
    }
  })
})

describe('registry order', () => {
  it('prefers the mainland mirror for a mainland locale', () => {
    // A mainland consumer reaches the mirror far faster than the origin, and the profile
    // install fetches a full dependency closure, so the choice is the first thing a
    // slow start shows. The Desktop installer already prefers it there.
    withEnv(
      {
        DSH_PLUS_INSTALL_REGISTRY: undefined,
        npm_config_registry: undefined,
        NPM_CONFIG_REGISTRY: undefined,
        LC_ALL: undefined,
        LANG: 'zh_CN.UTF-8',
        TZ: 'UTC',
      },
      () => {
        expect(registryOrder()[0]).toBe('https://registry.npmmirror.com')
      },
    )
  })

  it('prefers the mainland mirror for a mainland timezone when locale is neutral', () => {
    withEnv(
      {
        DSH_PLUS_INSTALL_REGISTRY: undefined,
        npm_config_registry: undefined,
        NPM_CONFIG_REGISTRY: undefined,
        LC_ALL: undefined,
        LANG: 'C.UTF-8',
        TZ: 'Asia/Shanghai',
      },
      () => {
        expect(registryOrder()[0]).toBe('https://registry.npmmirror.com')
      },
    )
  })

  it('prefers the origin for a non-mainland locale and timezone', () => {
    withEnv(
      {
        DSH_PLUS_INSTALL_REGISTRY: undefined,
        npm_config_registry: undefined,
        NPM_CONFIG_REGISTRY: undefined,
        LC_ALL: undefined,
        LANG: 'en_US.UTF-8',
        TZ: 'UTC',
      },
      () => {
        expect(registryOrder()[0]).toBe('https://registry.npmjs.org')
      },
    )
  })

  it('reads the locale from Intl when the POSIX variables are absent', () => {
    // A Windows console sets neither LANG nor LC_ALL, so a check that read only those
    // classified every Windows installation as non-mainland and reached the origin
    // first — a consumer's log showed npmjs failing before the mirror answered.
    const source = readFileSync(new URL('../src/profile.ts', import.meta.url), 'utf8')
    const order = source.slice(source.indexOf('export function registryOrder'))
    expect(order.slice(0, order.indexOf('\n}'))).toContain('Intl.DateTimeFormat')
  })

  it('respects npm_config_registry when DSH_PLUS_INSTALL_REGISTRY is unset', () => {
    withEnv(
      {
        DSH_PLUS_INSTALL_REGISTRY: undefined,
        npm_config_registry: 'https://registry.npmmirror.com/',
        NPM_CONFIG_REGISTRY: undefined,
        LC_ALL: undefined,
        LANG: 'en_US.UTF-8',
        TZ: 'UTC',
      },
      () => {
        expect(registryOrder()).toEqual([
          'https://registry.npmmirror.com/',
          'https://registry.npmjs.org',
        ])
      },
    )
  })

  it('lets an explicit registry override the locale', () => {
    withEnv({ DSH_PLUS_INSTALL_REGISTRY: 'https://example.invalid' }, () => {
      expect(registryOrder()[0]).toBe('https://example.invalid')
    })
  })

  it('always keeps a second registry to fall back to', () => {
    // A single unreachable registry would make a first start fail where retrying the
    // other would have succeeded.
    expect(registryOrder().length).toBeGreaterThanOrEqual(2)
  })
})

describe('ensureProfile', () => {
  function distributionFixture(): { root: string; distributionDirectory: string; profileDirectory: string; vendoredXlsx: string } {
    const root = mkdtempSync(join(tmpdir(), 'dsh-plus-profile-'))
    roots.push(root)
    const distributionDirectory = join(root, 'distribution')
    const profileDirectory = join(root, 'home', 'profiles', 'plus')
    const vendoredXlsx = join(root, 'xlsx-0.20.3.tgz')
    mkdirSync(distributionDirectory, { recursive: true })
    writeFileSync(join(distributionDirectory, 'package.json'), JSON.stringify({
      name: '@sparkelf/dsh-plus',
      version: '0.2.9-alpha.174',
      dshPlus: {
        compatibility: { dsh: '>=0.2.3-alpha.4' },
        runtime: { version: '0.2.3-alpha.4' },
        omission: { package: '@sparkelf/dsh-omitted', version: '0.2.1-alpha.51' },
        profile: {
          bundles: ['@deepseek-ai/dsh-base'],
          dependencies: {},
          allowBuilds: { koffi: true },
        },
        patchSet: {
          formatVersion: 1,
          entries: [{
            id: 'demo',
            file: './patches/demo.patch',
            target: { kind: 'dsh-source', packages: ['@deepseek-ai/dsh-web-frontend'] },
          }],
        },
      },
    }))
    return { root, distributionDirectory, profileDirectory, vendoredXlsx }
  }

  it('writes .pnpmfile.cjs to redirect CDN xlsx when vendored tarball exists', () => {
    const { root, distributionDirectory, profileDirectory, vendoredXlsx } = distributionFixture()
    writeFileSync(vendoredXlsx, 'vendored')
    withEnv({ DSH_PLUS_VENDORED_XLSX: vendoredXlsx }, () => {
      const created = ensureProfile(
        {
          home: join(root, 'home'),
          profileName: 'plus',
          omittedPackages: {},
          profileDirectory,
          distributionDirectory,
        },
        undefined,
        [],
        true,
      )
      expect(created).toBe(true)
      const pnpmfilePath = join(profileDirectory, '.pnpmfile.cjs')
      expect(existsSync(pnpmfilePath)).toBe(true)
      const loaded = require(pnpmfilePath) as {
        hooks: { readPackage: (pkg: { dependencies?: Record<string, string> }) => { dependencies?: Record<string, string> } }
      }
      const rewritten = loaded.hooks.readPackage({
        dependencies: { xlsx: 'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz' },
      })
      expect(rewritten.dependencies?.xlsx).toBe('file:' + vendoredXlsx)
    })
  })

  it('writes the pnpmfile even when the vendored xlsx tarball does not exist; the hook leaves CDN xlsx untouched', () => {
    const { root, distributionDirectory, profileDirectory, vendoredXlsx } = distributionFixture()
    withEnv({ DSH_PLUS_VENDORED_XLSX: vendoredXlsx }, () => {
      ensureProfile(
        {
          home: join(root, 'home'),
          profileName: 'plus',
          omittedPackages: {},
          profileDirectory,
          distributionDirectory,
        },
        undefined,
        [],
        true,
      )
      // The written bytes are roster-deterministic: the tarball's presence is evaluated by the
      // hook at pnpm runtime, so an absent tarball changes the hook's effect, not the file.
      const pnpmfilePath = join(profileDirectory, '.pnpmfile.cjs')
      expect(existsSync(pnpmfilePath)).toBe(true)
      const loaded = require(pnpmfilePath) as {
        hooks: { readPackage: (pkg: { dependencies?: Record<string, string> }) => { dependencies?: Record<string, string> } }
      }
      const rewritten = loaded.hooks.readPackage({
        dependencies: { xlsx: 'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz' },
      })
      expect(rewritten.dependencies?.xlsx).toBe('https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz')
    })
  })

  it('aligns the distribution-owned pins on both the fresh and upgrade paths', () => {
    const { root, distributionDirectory, profileDirectory } = distributionFixture()
    const paths = {
      home: join(root, 'home'),
      profileName: 'plus',
      omittedPackages: {},
      profileDirectory,
      distributionDirectory,
    }
    // The fresh path writes only the Plus distribution pin (official packages come from source apply).
    expect(ensureProfile(paths, undefined, [], true)).toBe(true)
    const fresh = JSON.parse(readFileSync(join(profileDirectory, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }
    expect(fresh.dependencies['@sparkelf/dsh-plus']).toBe('0.2.9-alpha.174')
    expect(fresh.dependencies['@deepseek-ai/dsh']).toBeUndefined()
    // An older profile carries a stale launcher pin, an official republish pin, and a workspace extra.
    writeFileSync(join(profileDirectory, 'package.json'), JSON.stringify({
      ...fresh,
      dependencies: { '@sparkelf/dsh-plus': '0.2.9-alpha.100', '@deepseek-ai/dsh': '0.2.3-alpha.4', 'user-extra': '1.0.0' },
    }, null, 2) + '\n')
    expect(ensureProfile(paths, undefined, [], true)).toBe(false)
    const upgraded = JSON.parse(readFileSync(join(profileDirectory, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }
    expect(upgraded.dependencies).toEqual({ ...fresh.dependencies, 'user-extra': '1.0.0' })
  })
})

describe('repointCandidatesToPacks (pre-publish rehearsal)', () => {
  const roots: string[] = []
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  function scratch(): string {
    const root = mkdtempSync(join(tmpdir(), 'dsh-plus-repoint-'))
    roots.push(root)
    return root
  }

  /** Pack one candidate tarball carrying package/package.json with the given name and version. */
  function candidateTarball(packsDir: string, name: string, version: string): string {
    const staging = scratch()
    const packageDir = join(staging, 'package')
    mkdirSync(packageDir, { recursive: true })
    writeFileSync(join(packageDir, 'package.json'), JSON.stringify({ name, version }, null, 2) + '\n')
    const filename = `${name.replace('@', '').replace('/', '-')}-${version}.tgz`
    execFileSync('tar', ['-czf', join(packsDir, filename), '-C', staging, 'package'])
    return join(packsDir, filename)
  }

  it('repoints a plain version-matched dependency and an npm:alias override, leaving others untouched', () => {
    const profile = scratch()
    const packs = scratch()
    const matched = candidateTarball(packs, '@sparkelf/dsh-proactive-toggle', '0.2.9-alpha.280')
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'profile', private: true, version: '0.0.0',
      dependencies: {
        '@sparkelf/dsh-proactive-toggle': '0.2.9-alpha.280', // matches the pack → repointed
        '@sparkelf/dsh-bot-agent': '0.2.9-alpha.279', // published version, no pack → untouched
        yaml: '2.9.0', // third party → untouched
      },
    }, null, 2) + '\n')
    writeFileSync(join(profile, 'pnpm-workspace.yaml'),
      "overrides:\n  '@deepseek-ai/dsh-tools': npm:@sparkelf/dsh-proactive-toggle@0.2.9-alpha.280\n")

    repointCandidatesToPacks(profile, packs)

    const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }
    expect(manifest.dependencies['@sparkelf/dsh-proactive-toggle']).toBe(`file:${matched}`)
    expect(manifest.dependencies['@sparkelf/dsh-bot-agent']).toBe('0.2.9-alpha.279')
    expect(manifest.dependencies.yaml).toBe('2.9.0')
    const workspace = readFileSync(join(profile, 'pnpm-workspace.yaml'), 'utf8')
    expect(workspace).toContain(`file:${matched}`)
    expect(workspace).not.toContain('npm:@sparkelf/dsh-proactive-toggle@0.2.9-alpha.280')
  })

  it('leaves a published candidate untouched when no pack matches its version', () => {
    const profile = scratch()
    const packs = scratch()
    candidateTarball(packs, '@sparkelf/dsh-bot-agent', '0.2.9-alpha.280')
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'profile', private: true, version: '0.0.0',
      dependencies: { '@sparkelf/dsh-bot-agent': '0.2.9-alpha.279' },
    }, null, 2) + '\n')
    repointCandidatesToPacks(profile, packs)
    const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }
    expect(manifest.dependencies['@sparkelf/dsh-bot-agent']).toBe('0.2.9-alpha.279')
  })

  it('timing: installProfilePackages repoints before the profile install resolves dependencies', () => {
    // The repoint must land before installWithRegistryFallback (the pnpm resolution), never after:
    // a post-install repoint cannot rescue an install that already failed NO_MATCHING_VERSION.
    const source = readFileSync(fileURLToPath(new URL('../src/profile.ts', import.meta.url)), 'utf8')
    const installBody = source.slice(source.indexOf('export function installProfilePackages'))
    const repointAt = installBody.indexOf('repointCandidatesToPacks(paths.profileDirectory, packsDir)')
    const installAt = installBody.indexOf('installWithRegistryFallback(paths.profileDirectory)')
    expect(repointAt).toBeGreaterThan(-1)
    expect(installAt).toBeGreaterThan(-1)
    expect(repointAt).toBeLessThan(installAt)
  })
})
