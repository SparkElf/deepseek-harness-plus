/**
 * Artifact gate for the chrome60 fallback bundle (dist-legacy). Every emitted
 * script must survive an esbuild chrome60 syntax pass; every legacy chunk must
 * be a SystemJS module free of post-chrome60 syntax; the top-level-await
 * preview surface must be absent; and the polyfill chunk must carry the
 * design's initial API list. Run after `pnpm run build:legacy`.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as acorn from 'acorn'
import { transformSync } from 'esbuild'

const appRoot = fileURLToPath(new URL('..', import.meta.url))
const dist = join(appRoot, 'dist-legacy')

const failures: string[] = []

function fail(message: string): void {
  failures.push(message)
}

function collectScripts(directory: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) found.push(...collectScripts(path))
    else if (entry.name.endsWith('.js')) found.push(path)
  }
  return found
}

/** Syntax chrome60 lacks; babel lowers these for the legacy target, so any survivor is a build drift. */
const FORBIDDEN_NODES = new Set([
  'ImportExpression', // dynamic import: chrome63
  'ChainExpression', // optional chaining: chrome80
  'StaticBlock', // class static block: chrome94
  'PropertyDefinition', // class fields: chrome72
  'PrivateIdentifier', // private names: chrome74
])

function walk(node: unknown, visit: (record: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit)
    return
  }
  if (typeof node !== 'object' || node === null) return
  const record = node as Record<string, unknown>
  if (typeof record.type === 'string') visit(record)
  for (const value of Object.values(record)) walk(value, visit)
}

function chrome60SyntaxViolations(code: string): string[] {
  const violations: string[] = []
  const ast = acorn.parse(code, { ecmaVersion: 2022, sourceType: 'script' })
  walk(ast, node => {
    const type = node.type as string
    if (FORBIDDEN_NODES.has(type)) violations.push(type)
    if (type === 'LogicalExpression' && node.operator === '??') violations.push('nullish coalescing (chrome80)')
    if (type === 'ForOfStatement' && node.await === true) violations.push('for-await (chrome63)')
    if ((type === 'FunctionDeclaration' || type === 'FunctionExpression') && node.async === true && node.generator === true) violations.push('async generator (chrome63)')
    if (type === 'CatchClause' && node.param === null) violations.push('optional catch binding (chrome66)')
    if (type === 'Literal') {
      if (typeof node.bigint === 'string') violations.push('BigInt literal (chrome67)')
      const regex = node.regex as { pattern: string } | undefined
      if (regex !== undefined && /\(\?</u.test(regex.pattern)) violations.push('regex lookbehind/named group (chrome62/64)')
      const raw = typeof node.raw === 'string' ? node.raw : ''
      if (typeof node.value === 'number' && raw.includes('_')) violations.push('numeric separator (chrome75)')
    }
  })
  return violations
}

if (!existsSync(dist)) {
  console.error('verify-legacy-bundle: dist-legacy missing; run pnpm run build:legacy first')
  process.exit(1)
}

if (!existsSync(join(dist, 'index.html'))) fail('dist-legacy/index.html missing')
if (existsSync(join(dist, 'preview.html'))) fail('preview.html must stay excluded from the legacy bundle (top-level await)')
if (existsSync(join(dist, 'preview'))) fail('preview/ must stay excluded from the legacy bundle (top-level await)')

const scripts = collectScripts(dist)
if (scripts.length === 0) fail('no scripts emitted')

let legacyChunks = 0
let polyfillChunk = ''
for (const path of scripts) {
  const name = relative(dist, path)
  const code = readFileSync(path, 'utf8')
  try {
    transformSync(code, { target: 'chrome60', format: 'esm', loader: 'js' })
  } catch (error) {
    fail(`${name}: esbuild chrome60 syntax pass failed: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!name.includes('-legacy')) continue
  legacyChunks += 1
  // The polyfill chunk is an IIFE by plugin-legacy design; app chunks are SystemJS modules.
  if (!name.includes('polyfills-legacy') && !/System\.register/u.test(code)) fail(`${name}: legacy chunk is not SystemJS-wrapped`)
  let violations: string[]
  try {
    violations = chrome60SyntaxViolations(code)
  } catch (error) {
    fail(`${name}: legacy chunk does not parse as a script: ${error instanceof Error ? error.message : String(error)}`)
    continue
  }
  for (const violation of violations) fail(`${name}: post-chrome60 syntax survived: ${violation}`)
  if (name.includes('polyfills-legacy')) polyfillChunk = code
}

if (legacyChunks === 0) fail('no legacy chunks emitted; plugin-legacy is not active')
if (polyfillChunk === '') fail('polyfills-legacy chunk missing')
else {
  for (const marker of ['ResizeObserver', 'structuredClone', 'AbortController', 'replaceAll', 'hasOwn']) {
    if (!polyfillChunk.includes(marker)) fail(`polyfills-legacy chunk lacks the ${marker} polyfill`)
  }
}

const html = existsSync(join(dist, 'index.html')) ? readFileSync(join(dist, 'index.html'), 'utf8') : ''
if (/type="module"/u.test(html)) fail('index.html still carries a module entry; dist-legacy must be SystemJS-only')
if (!/System/u.test(html)) fail('index.html lacks the SystemJS loader')

if (failures.length > 0) {
  console.error('verify-legacy-bundle: chrome60 artifact gate failed:\n' + failures.map(line => '  - ' + line).join('\n'))
  process.exit(1)
}
console.info(`verify-legacy-bundle: PASS (${scripts.length} scripts, ${legacyChunks} legacy chunks, chrome60 syntax clean, preview excluded)`)
