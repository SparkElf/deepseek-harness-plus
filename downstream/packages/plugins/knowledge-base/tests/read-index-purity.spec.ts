/**
 * Purity gates for the external read-only chain (`./read-index`).
 *
 * The bundle is the DataOps knowledge MCP's entire runtime surface on hosts that
 * cannot load native FFI libraries, so its import closure must be Node builtins
 * only. Two layers guard that contract:
 *
 * - the source graph reachable from `src/read-index.ts` carries no non-builtin
 *   import; this runs without a build, so CI catches a dependency edge before
 *   any artifact exists;
 * - the built `lib/read-index.js` carries no `@relate/relate`/`koffi` text and
 *   every import specifier is a builtin; this runs after a build, and CI enforces
 *   it post-build with `DSH_READ_INDEX_ARTIFACT_REQUIRED=1`.
 */
import { existsSync, readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BUILTINS = new Set([...builtinModules, ...builtinModules.map(id => 'node:' + id)])

/**
 * Static `import`/`export ... from` statements (multi-line included) plus bare
 * side-effect imports. The lazy span cannot cross a quote, so a value export
 * like `export const X = 'y'` never matches.
 */
const STATIC_RE = /(?:^|\n)[ \t]*(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/g
/** Literal dynamic imports: `import('...')`. */
const DYNAMIC_RE = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g
/** A statement whose bindings are all erased by the compiler. */
const TYPE_ONLY_RE = /(?:^|\n)[ \t]*(?:import|export)\s+type\b/

/** Every runtime module specifier one source text asks for. */
function specifiersOf(text: string): string[] {
  const specs: string[] = []
  for (const m of text.matchAll(STATIC_RE)) {
    if (TYPE_ONLY_RE.test(m[0])) continue
    specs.push(m[1])
  }
  for (const m of text.matchAll(DYNAMIC_RE)) specs.push(m[1])
  return specs
}

/** Resolve a relative specifier the way the package's explicit-`.ts` sources use it. */
function resolveRelative(spec: string, importer: string): string | undefined {
  const base = resolve(dirname(importer), spec)
  for (const cand of [base, base + '.ts', join(base, 'index.ts')]) {
    if (cand.endsWith('.ts') && existsSync(cand)) return cand
  }
  return undefined
}

/** Walk the relative-import closure of `src/read-index.ts`. */
function sourceGraph() {
  const entry = join(PKG_ROOT, 'src', 'read-index.ts')
  const reachable = new Set([entry])
  const violations: { file: string, spec: string }[] = []
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.shift()!
    for (const spec of specifiersOf(readFileSync(file, 'utf8'))) {
      if (BUILTINS.has(spec)) continue
      if (!spec.startsWith('.')) {
        violations.push({ file: file.slice(PKG_ROOT.length + 1), spec })
        continue
      }
      const target = resolveRelative(spec, file)
      // An unresolvable relative edge is itself a defect: fail closed and name it.
      if (target === undefined) {
        violations.push({ file: file.slice(PKG_ROOT.length + 1), spec })
        continue
      }
      if (!reachable.has(target)) {
        reachable.add(target)
        queue.push(target)
      }
    }
  }
  return { reachable, violations }
}

describe('read-index source graph', () => {
  it('imports nothing but Node builtins', () => {
    const { violations } = sourceGraph()
    expect(violations).toEqual([])
  })

  it('cannot reach graphStore or @relate/relate', () => {
    const { reachable, violations } = sourceGraph()
    expect(reachable.has(join(PKG_ROOT, 'src', 'graphStore.ts'))).toBe(false)
    expect(violations.filter(v => v.spec === '@relate/relate')).toEqual([])
  })
})

const artifactPath = join(PKG_ROOT, 'lib', 'read-index.js')
const artifactRequired = process.env.DSH_READ_INDEX_ARTIFACT_REQUIRED === '1'
const artifactExists = existsSync(artifactPath)

// Before a build there is no artifact to judge; CI's post-build step sets
// DSH_READ_INDEX_ARTIFACT_REQUIRED=1 so a missing file then fails the gate.
describe.skipIf(!artifactExists && !artifactRequired)('built lib/read-index.js', () => {
  it('carries no relate/koffi reference', () => {
    const text = readFileSync(artifactPath, 'utf8')
    expect(text).not.toContain('@relate/relate')
    expect(text).not.toContain('koffi')
    expect(text).not.toContain('librelate')
  })

  it('imports only Node builtins', () => {
    const text = readFileSync(artifactPath, 'utf8')
    const specs = specifiersOf(text)
    expect(specs.length).toBeGreaterThan(0)
    for (const spec of specs) {
      expect(BUILTINS.has(spec), `non-builtin import: ${spec}`).toBe(true)
    }
    // Neither CommonJS require nor a computed dynamic import may smuggle a dependency.
    expect(text).not.toMatch(/\brequire\s*\(/)
    expect(text).not.toMatch(/\bimport\s*\(\s*[^'")\s]/)
  })
})