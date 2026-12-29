#!/usr/bin/env node
/**
 * Build gate: the browser client bundle may only leave platform module-table
 * rows external (the loader's `require` answers exactly those).
 *
 * Regression 0.18.0-sparkelf.1: the twitter-text IDNA path leaked Node's
 * deprecated `punycode` builtin as a factory require because the sync dropped
 * upstream's twitterTextPlugin. The host module table has no punycode row, the
 * whole client import failed ("1 entry did not activate") and every dsh-ui
 * fence fell back to a raw code block. Fail closed on any require outside the
 * table so the next externals drift stops the build, not the conversation.
 */
import { readFileSync } from 'node:fs'
import ts from 'typescript'

/** Mirrors EXTERNALS in tsdown.config.ts — the host platform seed rows,
 * including the `/client` face the loader resolves to the same row. */
const ALLOWED = new Set([
  'react', 'react/jsx-runtime', 'react-dom', 'react-dom/client',
  '@deepseek-ai/cordis', '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-primitives/client',
])

const code = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const source = ts.createSourceFile('client.js', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)

/** Find the loader factory arrow and return its module-table require parameter. */
function factoryParameter(file) {
  for (const statement of file.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) continue
    const call = statement.expression
    const callee = call.expression
    if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'load') continue
    const options = call.arguments[0]
    if (options === undefined || !ts.isObjectLiteralExpression(options)) continue
    const factory = options.properties.find(property => ts.isPropertyAssignment(property)
      && ts.isIdentifier(property.name) && property.name.text === 'factory')
    if (factory === undefined || !ts.isPropertyAssignment(factory)) continue
    const fn = factory.initializer
    if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) continue
    const parameter = fn.parameters[0]
    if (parameter !== undefined && ts.isIdentifier(parameter.name)) return { fn, param: parameter.name.text }
  }
  return undefined
}

const loader = factoryParameter(source)
if (loader === undefined) throw new Error('check-client-externals: loader banner missing from lib/client.js')
const requires = new Set()
/** Collect direct factory-body require calls; nested scopes may reuse the minified name. */
function collectTopLevelRequires(node) {
  if (ts.isFunctionLike(node) && node !== loader.fn) return
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === loader.param) {
    const argument = node.arguments[0]
    if (argument !== undefined && (ts.isStringLiteral(argument) || ts.isNoSubstitutionTemplateLiteral(argument))) {
      requires.add(argument.text)
    }
  }
  ts.forEachChild(node, collectTopLevelRequires)
}
collectTopLevelRequires(loader.fn.body)
const foreign = [...requires].filter(id => !ALLOWED.has(id))
if (foreign.length > 0) {
  throw new Error(
    `check-client-externals: client bundle requires outside the module table: ${foreign.join(', ')} — `
    + 'bundle them at build time (see twitterTextPlugin in tsdown.config.ts) instead of externalizing',
  )
}
console.log(`check-client-externals: ok (${String(requires.size)} external rows: ${[...requires].join(', ')})`)
