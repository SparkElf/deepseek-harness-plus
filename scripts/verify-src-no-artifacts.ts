/**
 * Reject compiler output under a workspace package's `src/` directory.
 *
 * The source plane and the artifact plane never mix: tsc and tsdown emit into `lib/`, and a compiler
 * misconfiguration that emits into `src/` leaves `.js`, `.d.ts`, and `.map` files beside their `.ts` sources.
 * Directory-entry resolution prefers the `.js` file, so a committed artifact hijacks every source-plane import
 * of the package: a clean tree loads the stale compiled entry instead of the TypeScript source, and a `.js`
 * importer falls out of the tsconfig `paths` facade onto Node resolution.
 *
 * The scan reads the Git index plus unignored worktree files, so a tracked artifact is caught even when
 * `.gitignore` later names its pattern, and an uncommitted emit is caught before it is tracked. Two forms are
 * declared source rather than output: an ambient `.d.ts` declaration with no same-stem source beside it
 * (`css-modules.d.ts`, module declarations for untyped dependencies), and the hand-written Host entries in
 * {@link HAND_WRITTEN_HOST_ENTRIES}. Every other `.js`, `.cjs`, `.mjs`, `.d.ts`, and `.map` under a package
 * `src/` directory is a violation.
 */

import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const GATE = 'verify-src-no-artifacts'
const root = resolve(import.meta.dirname, '..')

/** Build-output extensions the scan examines under a package `src/`. */
const OUTPUT_EXTENSION = /\.(?:js|cjs|mjs|d\.ts|map)$/u

/** Extensions whose same-stem file marks a `.d.ts` candidate as a compiled declaration. */
const DECLARATION_SIBLINGS = ['ts', 'tsx', 'js', 'cjs', 'mjs'] as const

/** Extensions whose same-stem file marks a JavaScript candidate as compiled output. */
const JAVASCRIPT_SIBLINGS = ['ts', 'tsx'] as const

/**
 * Hand-written JavaScript Host entries that are source, not output. Each is the empty `apply` of an
 * `immediately` Client row whose `src/` has no `index.ts`: tsx resolves the package root to the `.js` file so
 * the Host Loader never evaluates `client/index.ts`, whose stylesheet imports only a browser bundle can load,
 * and tsdown builds the file into `lib/index.js`. The admission holds only while the directory has no
 * same-stem TypeScript source; a new `index.ts` beside an entry makes the `.js` file a hijack again.
 */
export const HAND_WRITTEN_HOST_ENTRIES: readonly string[] = [
  'packages/client/ui-dockkit/src/index.js',
  'packages/client/ui-primitives/src/index.js',
  'packages/client/ui-slots/src/index.js',
]

/** Which kind of compiler output a candidate file is. */
export type SrcArtifactKind = 'javascript' | 'declaration' | 'source-map'

/** One compiler-output file under a package `src/`. */
export interface SrcArtifactViolation {
  /** Repository-relative path with forward slashes. */
  readonly file: string
  /** Which output form the file is. */
  readonly kind: SrcArtifactKind
}

/** A candidate file admitted as declared source. */
export interface AdmittedSource {
  /** Repository-relative path with forward slashes. */
  readonly file: string
  /** Which declared source form admits the file. */
  readonly form: 'ambient-declaration' | 'hand-written-host-entry'
}

/** What one repository scan examined, admitted, and found. */
export interface ScanResult {
  /** Candidate files examined: tracked and unignored `.js`, `.cjs`, `.mjs`, `.d.ts`, `.map` under package `src/`. */
  readonly checked: number
  /** Candidates admitted as declared source, in listing order. */
  readonly admitted: readonly AdmittedSource[]
  /** Compiler output under package `src/`, in listing order. */
  readonly violations: readonly SrcArtifactViolation[]
}

/**
 * Whether a repository-relative path lies under a workspace package's `src/` directory.
 * @param file - repository-relative path with forward slashes.
 * @returns true for `packages/<group>/<pkg>/src/…` at any depth below `src/`.
 */
export function isPackageSource(file: string): boolean {
  return /^packages\/[^/]+\/[^/]+\/src\//u.test(file)
}

/**
 * The same-stem path of a candidate file with its output extension removed.
 * @param file - candidate path ending in `.d.ts`, `.js`, `.cjs`, `.mjs`, or `.map`.
 * @returns the path without the extension; `.d.ts` is removed whole.
 */
function stem(file: string): string {
  return file.endsWith('.d.ts') ? file.slice(0, -'.d.ts'.length) : file.slice(0, file.lastIndexOf('.'))
}

/**
 * Classify one candidate file against the repository's tracked and unignored files.
 * @param file - repository-relative path with forward slashes.
 * @param files - every listed repository path, for same-stem sibling lookup.
 * @returns the output kind, or undefined when the file is not a candidate or is declared source.
 */
export function srcArtifactKind(file: string, files: ReadonlySet<string>): SrcArtifactKind | undefined {
  if (!isPackageSource(file) || !OUTPUT_EXTENSION.test(file)) return undefined
  if (file.endsWith('.map')) return 'source-map'
  const base = stem(file)
  if (file.endsWith('.d.ts')) {
    return DECLARATION_SIBLINGS.some(extension => files.has(`${base}.${extension}`)) ? 'declaration' : undefined
  }
  if (JAVASCRIPT_SIBLINGS.some(extension => files.has(`${base}.${extension}`))) return 'javascript'
  return HAND_WRITTEN_HOST_ENTRIES.includes(file) ? undefined : 'javascript'
}

/**
 * Whether a directory tree contains a TypeScript or TSX source, walked without the Git listing.
 * @param directory - absolute directory path, which may be absent.
 * @returns true when at least one `.ts` or `.tsx` file lies below it.
 */
function holdsTypeScript(directory: string): boolean {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch (error) {
    // A package without a src/ directory contributes nothing to the corpus.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
  return entries.some(entry => entry.isDirectory()
    ? holdsTypeScript(join(directory, entry.name))
    : /\.tsx?$/u.test(entry.name) && !entry.name.endsWith('.d.ts'))
}

/**
 * Scan the repository's package sources for compiler output.
 * @param repositoryRoot - absolute repository root containing the Git index.
 * @param pathspec - Git pathspec of the scan; only tests pass another value, to prove a narrowed scan is refused.
 * @returns the examined count, the admitted declared sources, and every violation.
 * @throws when the listing is empty, holds no TypeScript package source, names a hand-written Host entry that
 * is absent, or leaves out a package `src/` directory that holds TypeScript sources on disk.
 */
export function scanSrcArtifacts(repositoryRoot: string = root, pathspec: readonly string[] = ['packages']): ScanResult {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', ...pathspec], {
    cwd: repositoryRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  }).split('\0').filter(Boolean)
  if (files.length === 0) throw new Error(`${GATE}: scanned an empty file list; the Git listing no longer covers the repository.`)
  const listed = new Set(files)
  if (!files.some(file => isPackageSource(file) && /\.tsx?$/u.test(file) && !file.endsWith('.d.ts'))) {
    throw new Error(`${GATE}: the listing holds no TypeScript package source; the scan no longer covers packages/*/*/src.`)
  }
  for (const entry of HAND_WRITTEN_HOST_ENTRIES) {
    if (!listed.has(entry)) {
      throw new Error(`${GATE}: hand-written Host entry ${entry} is absent; prune HAND_WRITTEN_HOST_ENTRIES in the change that removes it.`)
    }
  }
  const covered = new Set(files.map(file => file.split('/').slice(0, 3).join('/')))
  const missing: string[] = []
  const packagesRoot = join(repositoryRoot, 'packages')
  for (const group of readdirSync(packagesRoot, { withFileTypes: true })) {
    if (!group.isDirectory()) continue
    for (const pkg of readdirSync(join(packagesRoot, group.name), { withFileTypes: true })) {
      const directory = `packages/${group.name}/${pkg.name}`
      if (!pkg.isDirectory() || covered.has(directory)) continue
      if (holdsTypeScript(join(repositoryRoot, directory, 'src'))) missing.push(`${directory}/src`)
    }
  }
  if (missing.length > 0) {
    throw new Error(`${GATE}: the scan leaves out package sources: ${missing.join(', ')}.`)
  }
  const admitted: AdmittedSource[] = []
  const violations: SrcArtifactViolation[] = []
  let checked = 0
  for (const file of files) {
    if (!isPackageSource(file) || !OUTPUT_EXTENSION.test(file)) continue
    checked += 1
    const kind = srcArtifactKind(file, listed)
    if (kind !== undefined) violations.push({ file, kind })
    else admitted.push({ file, form: file.endsWith('.d.ts') ? 'ambient-declaration' : 'hand-written-host-entry' })
  }
  return { checked, admitted, violations }
}

/**
 * Report every compiler-output file and set a failing exit code when one exists.
 * @param repositoryRoot - absolute repository root.
 */
export function main(repositoryRoot: string = root): void {
  const { checked, admitted, violations } = scanSrcArtifacts(repositoryRoot)
  if (violations.length === 0) {
    console.log(`${GATE}: ${String(checked)} build-output candidate(s) under package src/ are all declared source `
      + `(${String(admitted.length)} admitted); no compiler output is tracked or present.`)
    return
  }
  console.error(`${GATE}: ${String(violations.length)} compiler-output file(s) under package src/:`)
  for (const violation of violations) console.error(`  ${violation.file} (${violation.kind})`)
  console.error('Remove the output from src/ and fix the emit configuration (tsc outDir, tsdown entry) so the build writes only lib/.')
  console.error('Only an ambient declaration without a same-stem source and the declared hand-written Host entries are source under src/.')
  process.exitCode = 1
}

if (import.meta.filename === resolve(process.argv[1] ?? '')) main()
