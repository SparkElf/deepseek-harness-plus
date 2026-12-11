import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, it, onTestFinished } from 'vitest'
import { pnpmInvocation } from './pnpm-invocation.ts'
import { removeFixtureSafely } from './test-fixture-cleanup.ts'
import {
  COMPILER_SELECTOR,
  DEFAULT_COMPILER,
  IMPLEMENTATIONS,
  compilerDisplayCommand,
  compilerGateTier,
  compilerInvocation,
  compilerManifest,
  describeCompiler,
  describeCompilerSelection,
  implementationArgs,
  isCompiler,
  resolveCommandCompiler,
  resolveCompiler,
  resolveCompilerSelection,
} from './typescript-compiler.ts'
import type { TypeScriptCompiler } from './typescript-compiler.ts'

const root = resolve(import.meta.dirname, '..')
const entry = resolve(root, 'scripts/typescript-compiler.ts')
const managedGate = resolve(root, 'scripts/deploy/serial-heavy.sh')
const compilers: readonly TypeScriptCompiler[] = ['typescript6', 'typescript7', 'tsrs']

/** Directory and manifest of the package that provides the `tsc-compat` command. */
const commandPackage = resolve(root, 'scripts/tsc-compat')
const commandManifest = JSON.parse(readFileSync(join(commandPackage, 'package.json'), 'utf8')) as { name: string; bin: Record<string, string> }
/** The file that the shim of the command runs with Node. */
const launcher = resolve(commandPackage, commandManifest.bin['tsc-compat'] ?? '')

/** A one-file project whose source carries `source`. */
function project(source = 'export const value: number = 42\n'): string {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-typescript-compiler-'))
  onTestFinished(() => { removeFixtureSafely(directory) })
  mkdirSync(join(directory, 'src'))
  writeFileSync(join(directory, 'package.json'), JSON.stringify({ type: 'module' }))
  writeFileSync(join(directory, 'src/index.ts'), source)
  writeFileSync(join(directory, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { target: 'ES2024', module: 'NodeNext', strict: true, composite: true, rootDir: 'src', outDir: 'lib', types: [] },
    include: ['src'],
  }))
  return directory
}

/**
 * Environment for a child that starts its compiler directly, whatever the host gate state: no `CI`,
 * compiler name, heap cap, or gate marker is inherited, and the resource gate is disabled.
 */
function environment(overrides: Record<string, string>): NodeJS.ProcessEnv {
  const inherited = { ...process.env }
  for (const name of ['CI', COMPILER_SELECTOR, 'NODE_OPTIONS', 'DSH_SERIAL_HEAVY', 'DSH_SERIAL_HEAVY_ACTIVE_TIER', 'DSH_SERIAL_HEAVY_DEPTH']) {
    Reflect.deleteProperty(inherited, name)
  }
  return { ...inherited, DSH_DISABLE_RESOURCE_GATE: '1', ...overrides }
}

/** Run the launcher of `tsc-compat` with Node, as the shim of the command does. */
function runCommand(compilerArguments: readonly string[], overrides: Record<string, string> = {}, nodeArguments: readonly string[] = []) {
  return spawnSync(process.execPath, [...nodeArguments, launcher, ...compilerArguments], { cwd: root, encoding: 'utf8', env: environment(overrides) })
}

/** Run `tsc-compat` by name through pnpm in a repository directory, as a terminal there does. */
function runCommandByName(directory: string, compilerArguments: readonly string[], overrides: Record<string, string> = {}) {
  const pnpm = pnpmInvocation(['exec', 'tsc-compat', ...compilerArguments])
  return spawnSync(pnpm.command, pnpm.args, { cwd: resolve(root, directory), encoding: 'utf8', env: environment(overrides) })
}

/**
 * Run a command line in a repository directory through the shell that pnpm runs package scripts with: `cmd.exe`
 * and the `.cmd` shim of the command on Windows.
 */
function runScriptLine(directory: string, line: string, overrides: Record<string, string> = {}) {
  // `-c` selects the shell mode of `pnpm exec` and is accepted only before `exec`.
  const pnpm = pnpmInvocation(['-c', 'exec', line])
  return spawnSync(pnpm.command, pnpm.args, { cwd: resolve(root, directory), encoding: 'utf8', env: environment(overrides) })
}

describe('implementation table', () => {
  it('names three implementations', () => {
    expect(Object.keys(IMPLEMENTATIONS)).toEqual(compilers)
  })

  it('gives polling watch options to TypeScript 6 only: the native compilers have none', () => {
    expect(compilers.map(compiler => IMPLEMENTATIONS[compiler].pollingWatchArguments)).toEqual([
      ['--watchFile', 'fixedPollingInterval', '--watchDirectory', 'fixedPollingInterval'],
      [],
      [],
    ])
  })

  it('cross-checks every implementation with the official compiler of the other TypeScript major', () => {
    expect(compilers.map(compiler => [compiler, IMPLEMENTATIONS[compiler].crossCheck])).toEqual([
      ['typescript6', 'typescript7'],
      ['typescript7', 'typescript6'],
      ['tsrs', 'typescript6'],
    ])
    const major = (compiler: TypeScriptCompiler): string | undefined => compilerManifest(compiler).version.split('.')[0]
    for (const compiler of compilers) {
      const crossCheck: TypeScriptCompiler = IMPLEMENTATIONS[compiler].crossCheck
      expect(major(crossCheck)).not.toBe(major(compiler))
      // Microsoft publishes both TypeScript packages under this manifest name; tsrs is a third-party port.
      expect(compilerManifest(crossCheck).name).toBe('typescript')
    }
  })

  it('recognizes implementation names only', () => {
    expect(compilers.every(isCompiler)).toBe(true)
    expect(['typescript', 'tsc', 'TSRS', '', 'constructor', 'toString'].filter(isCompiler)).toEqual([])
  })
})

describe('compiler resolution', () => {
  it('locks every machine to tsrs, whatever the environment names', () => {
    expect(DEFAULT_COMPILER).toBe('tsrs')
    const environments: NodeJS.ProcessEnv[] = [
      {},
      { CI: 'true' },
      { CI: 'false' },
      { [COMPILER_SELECTOR]: '' },
      { [COMPILER_SELECTOR]: 'typescript6' },
      { [COMPILER_SELECTOR]: 'typescript7' },
      { [COMPILER_SELECTOR]: 'tsrs' },
      { [COMPILER_SELECTOR]: 'ts6' },
      { DSH_EXPERIMENTAL_TYPESCRIPT_COMPILER: '1' },
      { DSH_EXPERIMENTAL_TYPESCRIPT_COMPILER: '1', CI: 'true' },
      { DSH_EXPERIMENTAL_TYPESCRIPT_COMPILER: 'true' },
      { DSH_EXPERIMENTAL_TYPESCRIPT_COMPILER: '1', [COMPILER_SELECTOR]: 'typescript6' },
      { DSH_BUILD_CLIENT_PROFILE: 'official', GOGC: '50', NODE_ENV: 'production' },
    ]
    for (const env of environments) {
      expect(resolveCompilerSelection(env)).toEqual({ compiler: 'tsrs', source: 'locked' })
      expect(resolveCompiler(env)).toBe('tsrs')
    }
  })

  it('names the locked compiler in the environment of the command that resolves it', () => {
    const env: NodeJS.ProcessEnv = { CI: 'true', [COMPILER_SELECTOR]: 'typescript6' }
    expect(resolveCommandCompiler(env)).toBe('tsrs')
    expect(env).toEqual({ CI: 'true', [COMPILER_SELECTOR]: 'tsrs' })
    const empty: NodeJS.ProcessEnv = {}
    expect(resolveCommandCompiler(empty)).toBe('tsrs')
    expect(empty).toEqual({ [COMPILER_SELECTOR]: 'tsrs' })
  })
})

describe('compiler launch', () => {
  it.each(compilers)('starts %s by name with the Node options of its table row', (compiler) => {
    const implementation = IMPLEMENTATIONS[compiler]
    const args = implementationArgs(compiler, ['--version'], {})
    expect(args.slice(0, -2)).toEqual(implementation.nodeArguments)
    expect(args.at(-2)).toMatch(new RegExp(`[\\\\/]bin[\\\\/]${implementation.bin}$`))
    const version = spawnSync(process.execPath, args, { encoding: 'utf8', env: environment({}) })
    expect(version.status, version.stderr).toBe(0)
    expect(version.stdout).toContain(compilerManifest(compiler).version)
  })

  it.each(compilers)('passes compiler arguments to %s unchanged, keeping project paths relative', (compiler) => {
    expect(implementationArgs(compiler, ['-b', 'packages/util/brand', '--noCheck'], {}).slice(-3)).toEqual(['-b', 'packages/util/brand', '--noCheck'])
  })

  it('lets an explicit NODE_OPTIONS heap cap replace the heap option of the table row', () => {
    const capped = { NODE_OPTIONS: '--max-old-space-size=1536' }
    expect(implementationArgs('typescript6', ['-b'], {}).slice(0, -2)).toEqual(['--max-old-space-size=8192'])
    expect(implementationArgs('typescript6', ['-b'], capped).slice(0, -2)).toEqual([])
    expect(implementationArgs('typescript6', ['-b'], { NODE_OPTIONS: '--max-old-space-size 2048 --experimental-vm-modules' }).slice(0, -2)).toEqual([])
    expect(implementationArgs('typescript6', ['-b'], { NODE_OPTIONS: '--experimental-vm-modules' }).slice(0, -2)).toEqual(['--max-old-space-size=8192'])
    expect(implementationArgs('tsrs', ['-b'], capped).slice(0, -2)).toEqual([])
  })

  it('installs TypeScript 6 and two implementations of one TypeScript 7 release', () => {
    expect(compilerManifest('typescript6').version).toMatch(/^6\./)
    expect(compilerManifest('typescript7')).toMatchObject({ name: 'typescript', bin: { tsc: './bin/tsc' } })
    expect(compilerManifest('tsrs').tsrs?.typescriptVersion).toBe(compilerManifest('typescript7').version)
  })

  it('the command starts the locked compiler on any machine, whatever the environment names', () => {
    for (const machine of [{}, { CI: 'true' }]) {
      for (const named of [{}, { [COMPILER_SELECTOR]: 'typescript6' }, { [COMPILER_SELECTOR]: 'ts6' }, { DSH_EXPERIMENTAL_TYPESCRIPT_COMPILER: '1' }]) {
        const result = runCommand(['--version'], { ...machine, ...named })
        expect(result.status, result.stderr).toBe(0)
        expect(result.stdout).toContain(compilerManifest('tsrs').version)
      }
    }
  })

  it.each(compilers)('reports diagnostics and a failing exit code from %s started by name', (compiler) => {
    const directory = project('export const value: number = "invalid"\n')
    const args = implementationArgs(compiler, ['-p', directory, '--pretty', 'false'], {})
    const result = spawnSync(process.execPath, args, { encoding: 'utf8', env: environment({}) })
    expect(result.status).not.toBe(0)
    expect(result.stdout).toContain('src/index.ts(1,14): error TS2322')
  })

  it('runs the compiler as a child and forwards its exit code where Node cannot replace its process', () => {
    // Node on Windows has no execve; the override takes the command down the same branch.
    const windows = ['--import', 'data:text/javascript,Object.defineProperty(process,"platform",{value:"win32"})']
    const passed = runCommand(['--version'], {}, windows)
    expect(passed.status, passed.stderr).toBe(0)
    expect(passed.stdout).toContain(compilerManifest('tsrs').version)
    const failed = runCommand(['-p', project('export const value: number = "invalid"\n'), '--pretty', 'false'], {}, windows)
    expect(failed.status).toBeGreaterThan(0)
    expect(failed.stdout).toContain('src/index.ts(1,14): error TS2322')
  })

  it.runIf(process.platform === 'linux')('gives the watch compiler process the Node options of its table row', async () => {
    const child = spawn(process.execPath, [launcher, '-b', project(), '--watch'], { env: environment({}), stdio: 'ignore' })
    onTestFinished(() => { child.kill('SIGKILL') })
    const compilerLauncher = implementationArgs('tsrs', [], {}).at(-1) ?? ''
    const commandLine = (): string[] => readFileSync(`/proc/${String(child.pid)}/cmdline`, 'utf8').split('\0')
    // The command replaces its own process, so the same process id then runs the compiler. The command line
    // reads as empty while the kernel replaces the program, so wait for the compiler and not for the command to go.
    for (let attempt = 0; attempt < 400 && !commandLine().includes(compilerLauncher); attempt++) await sleep(25)
    expect(commandLine().slice(1, 2)).toEqual([compilerLauncher])
  }, 30_000)
})

describe('resource gate placement', () => {
  it('tiers compiler arguments by project scope', () => {
    expect(compilerGateTier(['-b', 'packages/util/brand'], root)).toBe('light')
    expect(compilerGateTier(['-b', '--noCheck', 'packages/util/brand'], root)).toBe('light')
    expect(compilerGateTier(['-p', 'packages/util/brand/tsconfig.json', '--pretty', 'false'], root)).toBe('light')
    expect(compilerGateTier(['-b', 'packages/util/brand', '--verbose'], root)).toBe('light')
    expect(compilerGateTier(['-b', 'leaf', '--pretty', 'false'], root)).toBe('light')
    expect(compilerGateTier(['-b', 'packages/util/brand', 'packages/util/brand-core'], root)).toBe('medium')
    expect(compilerGateTier(['-b', '--noCheck', 'packages/a', 'packages/b'], root)).toBe('medium')
    expect(compilerGateTier(['-b', 'tsconfig.host.json'], root)).toBe('heavy')
    expect(compilerGateTier(['-p', 'tsconfig.client.json'], root)).toBe('heavy')
    expect(compilerGateTier(['-b', 'tsconfig.json'], root)).toBe('heavy')
    expect(compilerGateTier(['-b'], join(root, 'packages/util/brand'))).toBe('light')
    expect(compilerGateTier(['-b'], root)).toBe('heavy')
    expect(compilerGateTier([], root)).toBe('heavy')
    expect(compilerGateTier(['--version'], root)).toBe('light')
    expect(compilerGateTier(['--showConfig'], root)).toBe('light')
    expect(compilerGateTier(['-b', '/tmp/elsewhere/tsconfig.json'], root)).toBe('light')
  })

  it('starts batch compiles directly in CI and on other platforms', () => {
    const args = ['-b', 'packages/util/brand']
    expect(compilerInvocation('tsrs', args, { CI: 'true' }, root))
      .toEqual({ command: process.execPath, args: implementationArgs('tsrs', args, { CI: 'true' }) })
  })

  it('places a local batch compile behind the named gate at the tier of its scope', () => {
    const env = { DSH_SERIAL_HEAVY: managedGate }
    const single = compilerInvocation('tsrs', ['-b', 'packages/util/brand'], env, root)
    expect(single.command).toBe(managedGate)
    expect(single.args.slice(0, 3)).toEqual(['--light', '--', process.execPath])
    const aggregate = compilerInvocation('tsrs', ['-b', 'tsconfig.client.json'], env, root)
    expect(aggregate.args.slice(0, 3)).toEqual(['--heavy', '--', process.execPath])
  })

  it('starts watch mode directly, never holding a gate slot', () => {
    const invocation = compilerInvocation('tsrs', ['-b', 'packages/util/brand', '--watch'], { DSH_SERIAL_HEAVY: managedGate }, root)
    expect(invocation.command).toBe(process.execPath)
  })

  it.runIf(process.platform === 'linux')('runs the command through the managed gate end to end', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-serial-gate-'))
    onTestFinished(() => { removeFixtureSafely(home) })
    const env = environment({})
    Reflect.deleteProperty(env, 'DSH_DISABLE_RESOURCE_GATE')
    env.DSH_HOME = home
    env.DSH_DISABLE_CGROUP = '1'
    const result = spawnSync(process.execPath, [launcher, '--version'], { cwd: root, encoding: 'utf8', env })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain(compilerManifest('tsrs').version)
    expect(result.stderr).toContain('[serial-heavy] tier=light')
  }, 30_000)
})

// These cases start the command through pnpm on every platform, Windows included, where a pnpm process takes
// seconds to start: each has a 120 s limit and no platform condition.
describe('the tsc-compat command', () => {
  /** What `--version` prints for the locked compiler. */
  const lockedVersion = compilerManifest('tsrs').version
  const versionLines = (output: string): string[] => output.split(/\r?\n/).filter(line => line.startsWith('Version '))

  it('is a local dependency of the root manifest, so one installation serves every workspace package', () => {
    const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> }
    expect(manifest.devDependencies[commandManifest.name]).toBe('link:./scripts/tsc-compat')
    expect(commandManifest).toMatchObject({ name: 'tsc-compat', private: true, bin: { 'tsc-compat': './bin.ts' } })
  })

  it('names Node in the first line of its launcher', () => {
    // pnpm reads from this line which program its shim runs the launcher with, and it has no default program
    // for `.ts`: without the line, the shim executes the file itself, which fails on every platform.
    expect(readFileSync(launcher, 'utf8').split(/\r?\n/)[0]).toBe('#!/usr/bin/env node')
  })

  // pnpm puts the commands of the root package on the PATH of every workspace package; the nested packages
  // install no copy of their own, and two of them declare `typescript`, whose `tsc` there is TypeScript 6.
  it.each(['.', 'apps/desktop', 'native/system/packages/entry', 'packages/util/brand'])('starts the locked compiler by name from %s', (directory) => {
    const result = runCommandByName(directory, ['--version'])
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain(lockedVersion)
  }, 120_000)

  it('starts the locked compiler even when the environment names another one, from a nested workspace package', () => {
    const result = runCommandByName('native/system/packages/entry', ['--version'], { [COMPILER_SELECTOR]: 'typescript6' })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain(`tsrs ${lockedVersion}`)
  }, 120_000)

  // Package scripts chain the command in one line, as in `tsc-compat --noEmit && tsc-compat -b --dry`.
  it('runs each command of a script line in a nested workspace package', () => {
    const result = runScriptLine('native/system/packages/entry', 'tsc-compat --version && tsc-compat --version')
    expect(result.status, result.stderr).toBe(0)
    expect(versionLines(result.stdout)).toHaveLength(2)
    for (const line of versionLines(result.stdout)) expect(line).toContain(compilerManifest('typescript7').version)
  }, 120_000)

  it('the entry module refuses to run as a command and names tsc-compat', () => {
    const result = spawnSync(process.execPath, [entry, '--version'], { cwd: root, encoding: 'utf8', env: environment({}) })
    expect([result.status, result.stdout]).toEqual([1, ''])
    expect(result.stderr).toContain('this module is not a command')
    expect(result.stderr).toContain('`tsc-compat <arguments>` in a package script')
    expect(result.stderr).toContain('`pnpm exec tsc-compat <arguments>` in a terminal')
  })
})

describe('compiler reports', () => {
  it('renders a step as the command of the implementation it starts', () => {
    expect(compilers.map(compiler => compilerDisplayCommand(compiler, '-b tsconfig.host.json')))
      .toEqual(['tsc -b tsconfig.host.json', 'tsc -b tsconfig.host.json', 'tsrs -b tsconfig.host.json'])
  })

  it.each(compilers)('describes %s by name and installed version', (compiler) => {
    expect(describeCompiler(compiler)).toBe(`${compiler} ${compilerManifest(compiler).version}`)
  })

  it('describes the locked selection without a switch note', () => {
    expect(describeCompilerSelection(resolveCompilerSelection({ DSH_EXPERIMENTAL_TYPESCRIPT_COMPILER: '1' }))).toBe(describeCompiler('tsrs'))
    expect(describeCompilerSelection(resolveCompilerSelection({}))).toBe(describeCompiler('tsrs'))
  })
})
