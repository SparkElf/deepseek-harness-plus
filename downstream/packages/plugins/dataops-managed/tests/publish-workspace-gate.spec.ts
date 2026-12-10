import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { rewriteTarballWorkspace } from '../../../../../scripts/release/plugins/publish-package.mjs'
import {
  assertNoWorkspaceProtocol,
  assertTarballNoWorkspace,
  readTarballManifest,
  resolveWorkspaceManifest,
  resolveWorkspaceSpec,
  workspaceSpecs,
} from '../../../../../scripts/release/plugins/workspace-protocol.mjs'

const scriptsRoot = fileURLToPath(new URL('../../../../../scripts/release/plugins', import.meta.url))
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), 'publish-workspace-gate-'))
  roots.push(root)
  return root
}

/** Write a file, creating its parent directories. */
function put(path: string, contents: string): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, contents)
}

function putJson(path: string, value: unknown): void {
  put(path, JSON.stringify(value, null, 2) + '\n')
}

/**
 * A synthetic monorepo: demo-lib 1.2.3 and demo-peer 2.0.0 are the linked packages,
 * demo-app 0.5.4 depends on them through the workspace protocol. No lifecycle scripts,
 * so `npm pack` here never builds and the tests stay offline.
 */
function monorepo(appDependencies?: Record<string, string>): { root: string; app: string; lib: string } {
  const root = scratch()
  // The monorepo gate scans the nested workspace globs (packages/<group>/<pkg>),
  // so the synthetic repo nests its demo packages one group level deep.
  put(join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*/*'\n")
  const lib = join(root, 'packages', 'demo', 'demo-lib')
  putJson(join(lib, 'package.json'), { name: '@sparkelf/demo-lib', version: '1.2.3', main: './lib/index.js', files: ['lib/index.js'] })
  put(join(lib, 'lib', 'index.js'), 'export {}\n')
  const peer = join(root, 'packages', 'demo', 'demo-peer')
  putJson(join(peer, 'package.json'), { name: '@sparkelf/demo-peer', version: '2.0.0', main: './lib/index.js', files: ['lib/index.js'] })
  put(join(peer, 'lib', 'index.js'), 'export {}\n')
  const app = join(root, 'packages', 'demo', 'demo-app')
  putJson(join(app, 'package.json'), {
    name: '@sparkelf/demo-app',
    version: '0.5.4',
    main: './lib/index.js',
    files: ['lib/index.js'],
    dependencies: appDependencies ?? { '@sparkelf/demo-lib': 'workspace:*' },
    peerDependencies: { '@sparkelf/demo-peer': 'workspace:^' },
  })
  put(join(app, 'lib', 'index.js'), 'export {}\n')
  return { root, app, lib }
}

/** Build a tarball shaped like npm's: entries live under `package/`. */
function tarball(manifest: Record<string, unknown>, files: Record<string, string>): string {
  const root = scratch()
  const packageDirectory = join(root, 'package')
  putJson(join(packageDirectory, 'package.json'), manifest)
  for (const [path, contents] of Object.entries(files)) put(join(packageDirectory, path), contents)
  const output = join(root, 'package.tgz')
  execFileSync('tar', ['-czf', output, '-C', root, 'package'])
  return output
}

/** The packed file entries of a tarball, directories excluded. */
function packedFiles(tarballPath: string): string[] {
  return execFileSync('tar', ['-tzf', tarballPath], { encoding: 'utf8' })
    .split('\n')
    .filter(entry => entry !== '' && !entry.endsWith('/'))
    .sort()
}

interface CliResult { status: number; stdout: string; stderr: string }

/** Run one of the gate scripts to completion and capture its exit status and output. */
function runScript(script: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): CliResult {
  try {
    const stdout = execFileSync('node', [join(scriptsRoot, script), ...args], {
      cwd,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { status: 0, stdout, stderr: '' }
  } catch (error) {
    const failure = error as { status?: number | null; stdout?: string; stderr?: string }
    return { status: failure.status ?? 1, stdout: failure.stdout ?? '', stderr: failure.stderr ?? '' }
  }
}

describe('workspace-protocol resolution', () => {
  it('resolves *, ^, ~ and explicit ranges the way pnpm publish does', () => {
    const manifest = {
      dependencies: { '@sparkelf/demo-lib': 'workspace:*' },
      peerDependencies: { '@sparkelf/demo-lib': 'workspace:^' },
      optionalDependencies: { '@sparkelf/demo-lib': 'workspace:~' },
      devDependencies: { '@sparkelf/demo-lib': 'workspace:^1.0.0' },
    }
    const versions = new Map([['@sparkelf/demo-lib', '1.2.3']])
    const result = resolveWorkspaceManifest(manifest, versions)
    expect(result.manifest.dependencies).toEqual({ '@sparkelf/demo-lib': '1.2.3' })
    expect(result.manifest.peerDependencies).toEqual({ '@sparkelf/demo-lib': '^1.2.3' })
    expect(result.manifest.optionalDependencies).toEqual({ '@sparkelf/demo-lib': '~1.2.3' })
    expect(result.manifest.devDependencies).toEqual({ '@sparkelf/demo-lib': '^1.0.0' })
    expect(result.resolved).toHaveLength(4)
    // The source manifest is never mutated: the working tree keeps its workspace links.
    expect(manifest.dependencies['@sparkelf/demo-lib']).toBe('workspace:*')
  })

  it('refuses a spec that names no package in the monorepo', () => {
    expect(() => resolveWorkspaceManifest({ dependencies: { '@sparkelf/ghost': 'workspace:*' } }, new Map()))
      .toThrow(/matches no package in this monorepo/)
  })

  it('refuses an empty workspace spec', () => {
    expect(() => resolveWorkspaceSpec('workspace:', '1.2.3')).toThrow(/empty workspace: spec/)
  })

  it('finds specs in every dependency field', () => {
    const specs = workspaceSpecs({
      dependencies: { a: 'workspace:*' },
      optionalDependencies: { b: 'workspace:^' },
      peerDependencies: { c: 'workspace:~' },
      devDependencies: { d: 'workspace:1.0.0' },
    })
    expect(specs.map(entry => entry.field)).toEqual(['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies'])
  })

  it('assertNoWorkspaceProtocol names the field, dependency and spec', () => {
    const message = (() => {
      try {
        assertNoWorkspaceProtocol({ dependencies: { '@sparkelf/demo-lib': 'workspace:*' } }, 'artifact.tgz')
        return ''
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    })()
    expect(message).toContain('artifact.tgz')
    expect(message).toContain('dependencies')
    expect(message).toContain('@sparkelf/demo-lib')
    expect(message).toContain('workspace:*')
    expect(() => assertNoWorkspaceProtocol({ dependencies: { '@sparkelf/demo-lib': '1.2.3' } }, 'artifact.tgz')).not.toThrow()
  })
})

describe('tarball rewrite', () => {
  it('rewrites workspace specs inside the tarball and keeps every packed file', () => {
    const { root } = monorepo()
    const original = tarball(
      {
        name: '@sparkelf/demo-app',
        version: '0.5.4',
        main: './lib/index.js',
        dependencies: { '@sparkelf/demo-lib': 'workspace:*' },
        peerDependencies: { '@sparkelf/demo-peer': 'workspace:^' },
      },
      { 'lib/index.js': 'export {}\n', 'README.md': '# demo\n' },
    )
    const result = rewriteTarballWorkspace(original, root)
    try {
      const manifest = readTarballManifest(result.tarball)
      expect((manifest.dependencies as Record<string, string>)['@sparkelf/demo-lib']).toBe('1.2.3')
      expect((manifest.peerDependencies as Record<string, string>)['@sparkelf/demo-peer']).toBe('^2.0.0')
      expect(result.resolved).toEqual([
        { field: 'dependencies', name: '@sparkelf/demo-lib', from: 'workspace:*', to: '1.2.3' },
        { field: 'peerDependencies', name: '@sparkelf/demo-peer', from: 'workspace:^', to: '^2.0.0' },
      ])
      // The repack carries exactly the files the original pack carried.
      expect(packedFiles(result.tarball)).toEqual(packedFiles(original))
      // The input artifact stays untouched for inspection.
      expect((readTarballManifest(original).dependencies as Record<string, string>)['@sparkelf/demo-lib']).toBe('workspace:*')
      expect(() => assertTarballNoWorkspace(result.tarball)).not.toThrow()
    } finally {
      rmSync(result.scratch, { recursive: true, force: true })
    }
  }, 60_000)

  it('refuses a tarball whose root manifest still carries workspace:', () => {
    // The published api-client 0.5.4 shape: the artifact itself declares the protocol.
    const file = tarball(
      { name: '@sparkelf/demo-app', version: '0.5.4', main: './lib/index.js', dependencies: { '@sparkelf/demo-lib': 'workspace:*' } },
      { 'lib/index.js': 'export {}\n' },
    )
    expect(() => assertTarballNoWorkspace(file)).toThrow(/workspace: protocol/)
    expect(() => assertTarballNoWorkspace(file)).toThrow(/package\/package\.json/)
  })

  it('refuses a tarball whose nested manifest carries workspace:', () => {
    const root = scratch()
    const packageDirectory = join(root, 'package')
    putJson(join(packageDirectory, 'package.json'), { name: '@sparkelf/demo-app', version: '0.5.4', main: './lib/index.js' })
    put(join(packageDirectory, 'lib', 'index.js'), 'export {}\n')
    putJson(join(packageDirectory, 'vendor', 'package.json'), { name: 'vendored', version: '1.0.0', dependencies: { x: 'workspace:*' } })
    const file = join(root, 'package.tgz')
    execFileSync('tar', ['-czf', file, '-C', root, 'package'])
    expect(() => assertTarballNoWorkspace(file)).toThrow(/package\/vendor\/package\.json/)
  })
})

describe('publish-package CLI', () => {
  it('resolves workspace dependencies on --dry-run and publishes nothing', () => {
    const { app } = monorepo()
    const result = runScript('publish-package.mjs', ['--dir', app, '--dry-run'], app, process.env)
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('resolved dependencies @sparkelf/demo-lib: workspace:* -> 1.2.3')
    expect(result.stdout).toContain('resolved peerDependencies @sparkelf/demo-peer: workspace:^ -> ^2.0.0')
    expect(result.stdout).toContain('--dry-run, not publishing')
    // A successful run leaves no artifact behind in the package directory.
    expect(readdirSync(app).filter(entry => entry.endsWith('.tgz'))).toEqual([])
  }, 60_000)

  it('refuses to publish a workspace dependency that matches no monorepo package', () => {
    const { app } = monorepo({ '@sparkelf/ghost': 'workspace:*' })
    const result = runScript('publish-package.mjs', ['--dir', app, '--dry-run'], app, process.env)
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('matches no package in this monorepo')
  }, 60_000)
})

describe('prepublish-guard', () => {
  /** The guard reads the marker and the running package manager from the environment. */
  function guardEnv(overrides: Record<string, string>): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env, ...overrides }
    if (!('DSH_PUBLISH_GATE' in overrides)) delete env.DSH_PUBLISH_GATE
    return env
  }

  it('still refuses a publish without the gate marker', () => {
    const { app } = monorepo()
    const result = runScript('prepublish-guard.mjs', [], app, guardEnv({}))
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('publish through')
  })

  it('refuses npm publish with workspace specs even with the gate marker', () => {
    const { app } = monorepo()
    const result = runScript('prepublish-guard.mjs', [], app, guardEnv({
      DSH_PUBLISH_GATE: '1',
      npm_config_user_agent: 'npm/11.19.1 node/v24.22.3 linux x64',
    }))
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('workspace:')
    expect(result.stderr).toContain('ERR_PNPM_WORKSPACE_PKG_NOT_FOUND')
  })

  it('allows the pnpm override, which converts workspace specs itself', () => {
    const { app } = monorepo()
    const result = runScript('prepublish-guard.mjs', [], app, guardEnv({
      DSH_PUBLISH_GATE: '1',
      npm_config_user_agent: 'pnpm/11.7.0 npm/? node/v24.22.3 linux x64',
    }))
    expect(result.status).toBe(0)
  })

  it('allows npm publish with the marker when no workspace spec is declared', () => {
    const { lib } = monorepo()
    const result = runScript('prepublish-guard.mjs', [], lib, guardEnv({
      DSH_PUBLISH_GATE: '1',
      npm_config_user_agent: 'npm/11.19.1 node/v24.22.3 linux x64',
    }))
    expect(result.status).toBe(0)
  })
})
