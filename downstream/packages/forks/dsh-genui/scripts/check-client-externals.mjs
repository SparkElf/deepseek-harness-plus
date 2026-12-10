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

/** Mirrors EXTERNALS in tsdown.config.ts — the host platform seed rows,
 * including the `/client` face the loader resolves to the same row. */
const ALLOWED = new Set([
  'react', 'react/jsx-runtime', 'react-dom', 'react-dom/client',
  '@deepseek-ai/cordis', '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-primitives/client',
])

const code = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const banner = code.match(/window\.__ModuleLoader__\.load\(\{id:`@sparkelf\/dsh-genui`,factory:(\w+)=>/)
if (!banner) throw new Error('check-client-externals: loader banner missing from lib/client.js')
const param = banner[1]
const requires = new Set()
const call = new RegExp(`\\b${param}\\((["\`])([^"\`]+)\\1\\)`, 'g')
for (const match of code.matchAll(call)) requires.add(match[2])
const foreign = [...requires].filter(id => !ALLOWED.has(id))
if (foreign.length > 0) {
  throw new Error(
    `check-client-externals: client bundle requires outside the module table: ${foreign.join(', ')} — `
    + 'bundle them at build time (see twitterTextPlugin in tsdown.config.ts) instead of externalizing',
  )
}
console.log(`check-client-externals: ok (${String(requires.size)} external rows: ${[...requires].join(', ')})`)
