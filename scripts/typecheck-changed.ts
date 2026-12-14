/**
 * Focused pre-push typecheck: check only the projects an outgoing change touches.
 *
 * The repository-wide `pnpm run typecheck` builds both face aggregates and every
 * referenced project. A push that edits one leaf package does not need that whole
 * graph, and a documentation-only push needs no compiler at all. This script
 * resolves the committed outgoing scope against a base ref, classifies it, and
 * either skips, checks the affected package projects, or falls back to the full
 * typecheck when the change reaches build infrastructure. CI still owns the
 * exhaustive repository-wide gate.
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { renderChangeScope } from './change-scope.ts'
import { compilerInvocation, resolveCommandCompiler } from './typescript-compiler.ts'

/** Whether the outgoing change needs no compiler, a project subset, or the full typecheck. */
export type TypecheckMode = 'skip' | 'focused' | 'full'

/** The selected check mode and the package project directories a focused check builds. */
export interface TypecheckScope {
  mode: TypecheckMode
  projects: string[]
}

const DOCUMENTATION_DIRECTORY = /^(?:docs|website|snapshots|\.agents|\.github)\//u
const DOCUMENTATION_FILE = /\.(?:md|i18n\.yaml|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|otf|txt|pdf)$/iu
const INFRASTRUCTURE_DIRECTORY = /^(?:scripts|vendor|native|python|benchmarks)\//u
const NON_TS_ASSET_DIRECTORY = /^(?:images|\.github|patches|snapshots|scripts\/deploy)\//u
const PACKAGE_PROJECT = /^(packages\/[^/]+\/[^/]+)\//u
const APP_PROJECT = /^(apps\/[^/]+)\//u

/**
 * Classify one repository-relative path as documentation, infrastructure, or a project.
 * @param path - Repository-relative path with `/` separators.
 * @returns The project directory for a package/app source path, `'doc'` for a
 * documentation path, or `'infra'` for a path that reaches the build graph.
 */
function classifyPath(path: string): string {
  if (DOCUMENTATION_DIRECTORY.test(path) || DOCUMENTATION_FILE.test(path)) return 'doc'
  if (!path.includes('/')) return 'infra'
  if (NON_TS_ASSET_DIRECTORY.test(path) && !/\.(?:[cm]?ts|tsx)$/u.test(path)) return 'doc'
  if (INFRASTRUCTURE_DIRECTORY.test(path)) return 'infra'
  const packageMatch = PACKAGE_PROJECT.exec(path)
  if (packageMatch !== null) return packageMatch[1] as string
  const appMatch = APP_PROJECT.exec(path)
  if (appMatch !== null) return appMatch[1] as string
  return 'infra'
}

/**
 * Select the narrowest check that covers an outgoing change.
 *
 * An infrastructure path forces the full typecheck because it can reach every
 * project. Otherwise the affected package projects are checked through their own
 * `tsconfig.json`, whose project references build their dependencies. A change
 * confined to documentation needs no compiler. Consumers of a changed package are
 * left to CI; the hook stays narrow.
 * @param paths - Committed repository-relative paths of the outgoing change.
 * @returns The check mode and the sorted, deduplicated project directories.
 */
export function selectTypecheckScope(paths: readonly string[]): TypecheckScope {
  const projects = new Set<string>()
  let infrastructure = false
  for (const path of paths) {
    const normalized = path.replace(/\\/gu, '/')
    const classified = classifyPath(normalized)
    if (classified === 'infra') infrastructure = true
    else if (classified !== 'doc') projects.add(classified)
  }
  if (infrastructure) return { mode: 'full', projects: [] }
  if (projects.size > 0) return { mode: 'focused', projects: [...projects].sort() }
  return { mode: 'skip', projects: [] }
}

function run(command: string, args: readonly string[], cwd: string): number {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' })
  if (result.error !== undefined) {
    console.error(`typecheck-changed: cannot start ${command}: ${result.error.message}`)
    return 1
  }
  return result.status ?? 1
}

/** Run the source-only Typert generation that supplies declarations before compilation. */
function generateTypert(root: string): number {
  return run(process.execPath, [
    '--import', import.meta.resolve('tsx/esm'),
    fileURLToPath(new URL('generate-typert.ts', import.meta.url)),
  ], root)
}

function main(): number {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      base: { type: 'string', default: 'origin/master' },
      head: { type: 'string', default: 'HEAD' },
    },
    strict: true,
  })
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
  const base = values.base as string
  const head = values.head as string

  let committed: string[]
  try {
    const report = JSON.parse(renderChangeScope(['--base', base, '--head', head], root)) as {
      paths: { committed: string[] }
    }
    committed = report.paths.committed
  } catch (error) {
    console.error(`typecheck-changed: cannot resolve outgoing scope against ${base}; running the full typecheck`)
    console.error(error instanceof Error ? error.message : String(error))
    return run('pnpm', ['run', 'typecheck'], root)
  }

  const scope = selectTypecheckScope(committed)
  if (scope.mode === 'skip') {
    console.log(`typecheck-changed: ${committed.length} changed path(s), documentation only; no typecheck needed`)
    return 0
  }
  if (scope.mode === 'full') {
    console.log('typecheck-changed: change reaches build infrastructure; running the full typecheck')
    return run('pnpm', ['run', 'typecheck'], root)
  }

  const projects = scope.projects.filter(project => existsSync(join(root, project, 'tsconfig.json')))
  if (projects.length !== scope.projects.length) {
    console.log('typecheck-changed: a changed project has no tsconfig.json; running the full typecheck')
    return run('pnpm', ['run', 'typecheck'], root)
  }
  console.log(`typecheck-changed: focused check of ${projects.length} project(s): ${projects.join(', ')}`)
  const typertStatus = generateTypert(root)
  if (typertStatus !== 0) return typertStatus
  const compiler = resolveCommandCompiler(process.env)
  const invocation = compilerInvocation(compiler, ['-b', ...projects.map(project => join(project, 'tsconfig.json'))], process.env, root)
  return run(invocation.command, invocation.args, root)
}

const entryPath = process.argv[1]
if (entryPath !== undefined && resolve(entryPath) === fileURLToPath(import.meta.url)) {
  process.exitCode = main()
}
