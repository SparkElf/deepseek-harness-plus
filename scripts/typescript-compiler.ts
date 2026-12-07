/**
 * Select and start the TypeScript compiler that emits and type-checks this repository.
 *
 * `DSH_TYPESCRIPT_COMPILER` names one of three interchangeable implementations: `typescript6`, the JavaScript
 * compiler of the `typescript` dependency; `typescript7`, the official native compiler installed under that
 * alias; and `tsrs`, the Rust port of the same TypeScript 7 release.
 *
 * Selection is locked to {@link DEFAULT_COMPILER} (`tsrs`). {@link resolveCompilerSelection} ignores
 * `DSH_TYPESCRIPT_COMPILER` and every other environment value: the typescript6 fallback ran an 8 GiB heap
 * outside the host resource gate and froze the workstation (2026-12-07), and tsrs emits byte-identical
 * output, so no machine selects another implementation for its builds and checks. The variable still names
 * the resolved compiler in the environment of a command's children. Verification tools that must compare
 * implementations start one by name instead of selecting it: `verify-compiler-parity`, the Wine gate,
 * `verify-node-next-types`, and `build.ts --cross-check` pass the implementation they need to
 * {@link implementationArgs} directly.
 *
 * Command text starts the compiler with the `tsc-compat` command: `tsc-compat -b tsconfig.client.json` in a
 * package script, and `pnpm exec tsc-compat -b tsconfig.client.json` in a terminal, workflow, hook, or shell
 * script. [Its package](./tsc-compat/package.json) is a local dependency of the root manifest, so pnpm puts
 * the command on the `PATH` of every workspace package script, and its launcher calls
 * {@link runSelectedCompiler}. A repository script imports this module instead. Every package script,
 * workflow, and repository script starts a compiler through this module, because a bare `tsc` resolves to a
 * different TypeScript major depending on which workspace package runs it
 * ([call-site check](./verify-typescript-compiler.ts)). The module is not a command itself: run as one, it
 * names `tsc-compat` and exits with 1.
 *
 * A batch step starts the compiler with {@link compilerInvocation}, which places the compile behind the
 * [host resource gate](./resource-gate.ts) at the tier of its project scope and lets an explicit
 * `NODE_OPTIONS` heap cap win over the implementation's own Node options. Interactive watch mode starts
 * directly with {@link implementationArgs}, never holding a gate slot.
 *
 * The compiler API that gates, Typert, and tests import is the `typescript` dependency, TypeScript 6,
 * whatever this module starts.
 *
 * The `tsc-compat` launcher runs under plain `node` and imports this file. Node type stripping accepts
 * erasable syntax only and resolves no tsconfig `paths`, so the file imports only `node:` modules and
 * sibling modules with the same constraint.
 */

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gatedInvocation } from './resource-gate.ts'
import type { ResourceGateTier } from './resource-gate.ts'

/** Environment variable that names the resolved compiler for the children of a command; selection ignores it. */
export const COMPILER_SELECTOR = 'DSH_TYPESCRIPT_COMPILER'

/** How one compiler implementation starts. */
export interface CompilerImplementation {
  /** Name the root manifest installs the package under. */
  readonly package: string
  /** Key of the launcher in the package's `bin` map. */
  readonly bin: string
  /** Node options the launcher needs when the environment caps no heap. */
  readonly nodeArguments: readonly string[]
  /** Compiler arguments that make its watch mode poll for changes; empty when it has no polling option. */
  readonly pollingWatchArguments: readonly string[]
  /** Name of the official compiler of the other TypeScript major, which type-checks a second time what this one builds. */
  readonly crossCheck: string
}

/**
 * The compiler implementations by name. `typescript6` runs on the V8 heap, and the Host programs exceed
 * Node's default heap limit; a `NODE_OPTIONS` heap cap (a resource-gate tier) replaces its 8 GiB default.
 * The native compilers reject the watch options of `typescript6` and have no polling option of their own.
 */
export const IMPLEMENTATIONS = {
  typescript6: {
    package: 'typescript',
    bin: 'tsc',
    nodeArguments: ['--max-old-space-size=8192'],
    pollingWatchArguments: ['--watchFile', 'fixedPollingInterval', '--watchDirectory', 'fixedPollingInterval'],
    crossCheck: 'typescript7',
  },
  typescript7: { package: 'typescript7', bin: 'tsc', nodeArguments: [], pollingWatchArguments: [], crossCheck: 'typescript6' },
  tsrs: { package: 'tsrs', bin: 'tsrs', nodeArguments: [], pollingWatchArguments: [], crossCheck: 'typescript6' },
} as const satisfies Record<string, CompilerImplementation>

/** Name of a compiler implementation. */
export type TypeScriptCompiler = keyof typeof IMPLEMENTATIONS

/**
 * Implementation that compiles on every machine. Selection is locked to it: tsrs emits byte-identical
 * output to the official compiler of the release it reproduces, without the V8 heap of typescript6.
 */
export const DEFAULT_COMPILER: TypeScriptCompiler = 'tsrs'

/** A resolved compiler and what selected it. */
export interface CompilerSelection {
  readonly compiler: TypeScriptCompiler
  /** Always `locked`: the environment selects no implementation. */
  readonly source: 'locked'
}

/**
 * Test whether a string names a compiler implementation.
 * @param name - Candidate name.
 * @returns Whether {@link IMPLEMENTATIONS} has a row of that name.
 */
export function isCompiler(name: string): name is TypeScriptCompiler {
  return Object.hasOwn(IMPLEMENTATIONS, name)
}

/**
 * Resolve the compiler that compiles on this machine: always {@link DEFAULT_COMPILER}. The environment
 * names no implementation; a verification tool that needs another one passes it by name.
 * @param _env - Environment of the command; read by no rule.
 * @returns The locked implementation.
 */
export function resolveCompilerSelection(_env: NodeJS.ProcessEnv = process.env): CompilerSelection {
  return { compiler: DEFAULT_COMPILER, source: 'locked' }
}

/**
 * Resolve the compiler that compiles on this machine.
 * @param env - Environment of the command; read by no rule.
 * @returns {@link DEFAULT_COMPILER}.
 */
export function resolveCompiler(env: NodeJS.ProcessEnv = process.env): TypeScriptCompiler {
  return resolveCompilerSelection(env).compiler
}

/**
 * Resolve the compiler of the command that this process runs, and name it in the environment. Every process
 * the command starts, including a package script that runs `tsc-compat`, then compiles with the same implementation.
 * @param env - Environment of this process; receives the resolved name in `DSH_TYPESCRIPT_COMPILER`.
 * @returns The resolved implementation.
 */
export function resolveCommandCompiler(env: NodeJS.ProcessEnv = process.env): TypeScriptCompiler {
  const compiler = resolveCompiler(env)
  env[COMPILER_SELECTOR] = compiler
  return compiler
}

/** The manifest fields this repository reads from an installed compiler package. */
export interface CompilerManifest {
  readonly name: string
  readonly version: string
  readonly bin?: Readonly<Record<string, string>>
  /** Present in tsrs: the TypeScript release whose behavior the port reproduces. */
  readonly tsrs?: { readonly typescriptVersion?: string }
}

function manifestPath(compiler: TypeScriptCompiler): string {
  // The packages export no `./bin/*`, so the launcher is located through the exported manifest.
  return fileURLToPath(import.meta.resolve(`${IMPLEMENTATIONS[compiler].package}/package.json`))
}

/**
 * Read the manifest of an installed compiler package.
 * @param compiler - Implementation whose package is read.
 * @returns The installed manifest.
 * @throws If the package is not installed.
 */
export function compilerManifest(compiler: TypeScriptCompiler): CompilerManifest {
  return JSON.parse(readFileSync(manifestPath(compiler), 'utf8')) as CompilerManifest
}

/**
 * Describe a compiler for a command's start line.
 * @param compiler - Implementation to describe.
 * @returns The implementation name and its installed version.
 * @throws If the package is not installed.
 */
export function describeCompiler(compiler: TypeScriptCompiler): string {
  return `${compiler} ${compilerManifest(compiler).version}`
}

/**
 * Describe the compiler a command resolved, for its start line.
 * @param selection - Selection the command resolved where it started.
 * @returns The description of the compiler.
 * @throws If the package is not installed.
 */
export function describeCompilerSelection(selection: CompilerSelection): string {
  return describeCompiler(selection.compiler)
}

/** An explicit `NODE_OPTIONS` heap cap, as a resource-gate tier sets. */
const NODE_HEAP_CAP = /--max-old-space-size(?:=|\s+)\d+/u

/**
 * Resolve the Node arguments that start one implementation. A step passes the compiler its command resolved;
 * a caller that must compile with one particular implementation names it. An explicit `NODE_OPTIONS` heap cap
 * wins over the implementation's own heap option, so a gated typescript6 compile runs at the tier's cap
 * instead of its 8 GiB default.
 * @param compiler - Implementation to start.
 * @param compilerArguments - Arguments after the compiler command, exactly as `tsc` would receive them.
 * @param env - Environment whose `NODE_OPTIONS` may cap the heap.
 * @returns Arguments for `process.execPath`.
 * @throws If the package is not installed or declares no such command.
 */
export function implementationArgs(
  compiler: TypeScriptCompiler,
  compilerArguments: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const implementation: CompilerImplementation = IMPLEMENTATIONS[compiler]
  const launcher = compilerManifest(compiler).bin?.[implementation.bin]
  if (launcher === undefined) throw new Error(`typescript-compiler: ${implementation.package} declares no ${implementation.bin} command`)
  const capped = env.NODE_OPTIONS !== undefined && NODE_HEAP_CAP.test(env.NODE_OPTIONS)
  const nodeArguments = capped
    ? implementation.nodeArguments.filter(argument => !argument.startsWith('--max-old-space-size'))
    : implementation.nodeArguments
  return [...nodeArguments, join(dirname(manifestPath(compiler)), launcher), ...compilerArguments]
}

/**
 * Render a compiler command for progress and failure reports.
 * @param compiler - Implementation the step starts.
 * @param summary - Compiler arguments as shown to the reader; a caller summarizes a long reference list.
 * @returns The implementation's command name followed by the summary.
 */
export function compilerDisplayCommand(compiler: TypeScriptCompiler, summary: string): string {
  return `${IMPLEMENTATIONS[compiler].bin} ${summary}`
}

const REPOSITORY_ROOT = resolve(import.meta.dirname, '..')

/** Compiler flags that consume the next argument as their value rather than a project path. */
const VALUE_FLAGS = new Set([
  '--pretty', '--target', '--module', '--moduleResolution', '--outDir', '--rootDir', '--declarationDir',
  '--tsBuildInfoFile', '--locale', '--jsx', '--newLine', '--lib', '--types', '--typeRoots',
  '--generateCpuProfile', '--maxNodeModuleJsDepth',
])

/** Whether one absolute path is a repository-root aggregate program rather than a package project. */
function isRootAggregate(absolute: string): boolean {
  if (dirname(absolute) !== REPOSITORY_ROOT) return false
  const base = basename(absolute)
  if (base === 'tsconfig.json') return true
  return base.startsWith('tsconfig.') && base.endsWith('.json') && !base.includes('.base.')
}

/**
 * Concurrency tier of one batch compiler invocation. A root aggregate program is heavy; one project is
 * light; several projects are medium. An invocation without project paths compiles the working directory's
 * project: light in a package, heavy at the repository root. Report flags alone (`--version`, `--help`,
 * `--showConfig`) are light.
 * @param compilerArguments - Arguments after the compiler command.
 * @param cwd - Directory the compiler runs in.
 * @returns The tier of the work.
 */
export function compilerGateTier(compilerArguments: readonly string[], cwd: string = process.cwd()): ResourceGateTier {
  const reportFlags = new Set(['--version', '-v', '--help', '-h', '--showConfig'])
  if (compilerArguments.length > 0 && compilerArguments.every(argument => reportFlags.has(argument))) return 'light'
  let build = false
  const projects: string[] = []
  let consumed = false
  for (const [index, argument] of compilerArguments.entries()) {
    if (consumed) {
      consumed = false
      continue
    }
    if (argument === '-b' || argument === '--build') {
      build = true
      continue
    }
    if (argument === '-p' || argument === '--project') {
      const next = compilerArguments[index + 1]
      if (next !== undefined && !next.startsWith('-')) {
        projects.push(next)
        consumed = true
      }
      continue
    }
    if (VALUE_FLAGS.has(argument)) {
      consumed = true
      continue
    }
    if (argument.startsWith('-')) continue
    if (build) projects.push(argument)
  }
  if (projects.length === 0) projects.push('tsconfig.json')
  if (projects.some(project => isRootAggregate(resolve(cwd, project)))) return 'heavy'
  return projects.length === 1 ? 'light' : 'medium'
}

/** One compiler start as a child-process invocation. */
export interface CompilerInvocation {
  readonly command: string
  readonly args: string[]
}

/**
 * Start one batch compile behind the host resource gate at the tier of its project scope. Watch mode is
 * interactive and long-lived: it starts directly, never holding a gate slot.
 * @param compiler - Implementation the command resolved, or the one a verification tool names.
 * @param compilerArguments - Arguments after the compiler command.
 * @param env - Environment of the entry; selects the gate and caps the heap.
 * @param cwd - Directory the compiler runs in.
 * @returns The gate script with the tier and the compiler invocation, or the compiler invocation itself.
 * @throws If the package is not installed or declares no such command.
 */
export function compilerInvocation(
  compiler: TypeScriptCompiler,
  compilerArguments: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): CompilerInvocation {
  const args = implementationArgs(compiler, compilerArguments, env)
  if (compilerArguments.some(argument => argument === '--watch' || argument === '-w')) {
    return { command: process.execPath, args }
  }
  return gatedInvocation(process.execPath, args, compilerGateTier(compilerArguments, cwd), env)
}

/**
 * Run the `tsc-compat` command in this process: resolve the compiler and start it behind the resource gate.
 * Where Node can replace its process, the started program replaces this one and the call does not return.
 * Where it cannot, as on Windows, the program runs as a child, and its exit code becomes the exit code of
 * this process.
 * @param compilerArguments - Arguments after the command, exactly as `tsc` would receive them.
 * @throws If the package of the compiler is not installed or declares no such command.
 */
export function runSelectedCompiler(compilerArguments: readonly string[]): void {
  const compiler = resolveCompiler()
  const invocation = compilerInvocation(compiler, compilerArguments)
  // Node cannot replace its process on Windows; there the compiler runs as a child.
  if (process.platform !== 'win32' && process.execve !== undefined) {
    process.execve(invocation.command, [invocation.command, ...invocation.args])
  }
  process.exitCode = spawnSync(invocation.command, invocation.args, { stdio: 'inherit' }).status ?? 1
}

if (import.meta.main) {
  console.error(
    'typescript-compiler: this module is not a command. Start the compiler with `tsc-compat <arguments>` in a package script,'
    + ' or with `pnpm exec tsc-compat <arguments>` in a terminal, workflow, hook, or shell script.',
  )
  process.exitCode = 1
}
