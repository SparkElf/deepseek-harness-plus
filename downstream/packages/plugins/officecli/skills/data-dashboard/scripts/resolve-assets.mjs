#!/usr/bin/env node
/**
 * Tri-state vendor asset resolver for data-dashboard HTML reports.
 *
 * The AI authors a report with `data-vendor` placeholder tags and no library
 * URLs; this script fills them from one pinned manifest in three supply modes:
 *
 *   personal  pinned jsdelivr URLs (online personal edition)
 *   team      Wanxiang static proxy `/static/vendor/<lib>@<ver>/<file>` with
 *             SRI from `GET <origin>/api/static/vendor/manifest` (schemaVersion 1)
 *   offline   fetch from the team source when its manifest answers, else the
 *             CDN, and inline everything into a self-contained single file
 *   auto      probe the team manifest when --team-origin is given; team on
 *             success, personal otherwise (default)
 *
 * Resolution is idempotent: resolved tags keep their `data-vendor` anchor, so
 * re-running in any mode rebuilds them from the marker. No big library is ever
 * bundled into the skill; this script carries only the pinned URL manifest.
 *
 * Usage:
 *   node resolve-assets.mjs <report.html> [--mode auto|personal|team|offline]
 *        [--team-origin http://<portal>] [--out <file>]
 *
 * @module data-dashboard/scripts/resolve-assets
 */

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/** CDN base for the personal supply mode; every file URL below is version-pinned. */
const CDN_BASE = 'https://cdn.jsdelivr.net/npm'

/**
 * The pinned vendor manifest: one library per purpose, exact versions shared
 * with the Wanxiang static proxy preseed (P2 contract).
 */
export const VENDOR_LIBS = {
  echarts: {
    version: '5.5.0',
    files: {
      'echarts.min.js': { cdn: `${CDN_BASE}/echarts@5.5.0/dist/echarts.min.js`, kind: 'script' },
    },
  },
  marked: {
    version: '12.0.2',
    files: {
      'marked.min.js': { cdn: `${CDN_BASE}/marked@12.0.2/marked.min.js`, kind: 'script' },
    },
  },
  katex: {
    version: '0.16.10',
    files: {
      'katex.min.js': { cdn: `${CDN_BASE}/katex@0.16.10/dist/katex.min.js`, kind: 'script' },
      'katex.min.css': { cdn: `${CDN_BASE}/katex@0.16.10/dist/katex.min.css`, kind: 'style' },
    },
  },
  gsap: {
    version: '3.12.5',
    files: {
      'gsap.min.js': { cdn: `${CDN_BASE}/gsap@3.12.5/dist/gsap.min.js`, kind: 'script' },
      'ScrollTrigger.min.js': { cdn: `${CDN_BASE}/gsap@3.12.5/dist/ScrollTrigger.min.js`, kind: 'script' },
    },
  },
  three: {
    version: '0.165.0',
    files: {
      // r160+ ships ESM only; the report imports it through an importmap.
      'three.module.min.js': { cdn: `${CDN_BASE}/three@0.165.0/build/three.module.min.js`, kind: 'module' },
    },
  },
}

/** Marker name → library file it resolves to. */
export const VENDOR_MARKERS = {
  'echarts': { lib: 'echarts', file: 'echarts.min.js' },
  'marked': { lib: 'marked', file: 'marked.min.js' },
  'katex': { lib: 'katex', file: 'katex.min.js' },
  'katex-css': { lib: 'katex', file: 'katex.min.css' },
  'gsap': { lib: 'gsap', file: 'gsap.min.js' },
  'gsap-scrolltrigger': { lib: 'gsap', file: 'ScrollTrigger.min.js' },
  'three-importmap': { lib: 'three', file: 'three.module.min.js' },
}

/** Team manifest probe budget; an unreachable portal must not hang generation. */
const PROBE_TIMEOUT_MS = 5000

/**
 * Probe the team manifest.
 * @param origin - portal origin, no trailing slash.
 * @param fetchImpl - fetch implementation, injectable for tests.
 * @returns the manifest when it answers schemaVersion 1, else undefined.
 */
export async function probeTeamManifest(origin, fetchImpl) {
  let response
  try {
    response = await fetchImpl(`${origin}/api/static/vendor/manifest`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) })
  } catch {
    return undefined
  }
  if (!response.ok) return undefined
  let manifest
  try {
    manifest = await response.json()
  } catch {
    return undefined
  }
  if (manifest?.schemaVersion !== 1 || typeof manifest.baseUrl !== 'string' || typeof manifest.libs !== 'object' || manifest.libs === null) {
    return undefined
  }
  return manifest
}

/** One resolved marker, reported in the run summary. */
/**
 * @typedef {{ marker: string, lib: string, file: string, supply: 'url'|'inline', url?: string, bytes?: number }} ResolvedAsset
 */

/**
 * Resolve every vendor marker in one HTML document.
 * @param html - the authored report source.
 * @param options - mode/teamOrigin/fetchImpl overrides.
 * @returns the rewritten HTML plus a machine-readable supply summary.
 */
export async function resolveAssets(html, options = {}) {
  const mode = options.mode ?? 'auto'
  if (!['auto', 'personal', 'team', 'offline'].includes(mode)) throw new Error(`unknown mode: ${mode}`)
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const teamOrigin = typeof options.teamOrigin === 'string' ? options.teamOrigin.replace(/\/+$/u, '') : undefined
  const warnings = []

  const wanted = collectMarkers(html)
  let manifest
  if (teamOrigin !== undefined && mode !== 'personal') {
    manifest = await probeTeamManifest(teamOrigin, fetchImpl)
    if (manifest === undefined && mode === 'team') throw new Error(`team manifest unavailable at ${teamOrigin}/api/static/vendor/manifest`)
    if (manifest === undefined && mode === 'auto') warnings.push('team manifest unavailable; fell back to personal CDN')
  }
  let effectiveMode = mode === 'auto' ? (manifest !== undefined ? 'team' : 'personal') : mode
  if (effectiveMode === 'team') {
    const missing = wanted.filter(({ lib, file }) => {
      const entry = manifest.libs[lib]?.files?.[file]
      return entry === undefined || typeof entry.integrity !== 'string'
    })
    if (missing.length > 0) {
      const names = missing.map(({ lib, file }) => `${lib}/${file}`).join(', ')
      if (mode !== 'auto') throw new Error(`team manifest missing ${names}; preseed it or use another mode`)
      manifest = undefined
      effectiveMode = 'personal'
      warnings.push(`team manifest missing ${names}; fell back to personal CDN`)
    }
  }

  /** URL of one library file in the effective online supply. */
  const onlineUrl = (lib, file) => {
    if (effectiveMode === 'team') {
      const dir = manifest.libs[lib].dir ?? `${lib}@${VENDOR_LIBS[lib].version}`
      return `${teamOrigin}${manifest.baseUrl}${dir}/${file}`
    }
    return VENDOR_LIBS[lib].files[file].cdn
  }
  /** SRI attributes for the team supply; the CDN supply is pinned by URL. */
  const sriAttrs = (lib, file) => effectiveMode === 'team'
    ? ` integrity="${manifest.libs[lib].files[file].integrity}" crossorigin="anonymous"`
    : ''

  const resolved = []
  let output = html

  // script markers (including type="importmap"); content is captured so an
  // offline-inlined tag re-resolves from its anchor on the next run.
  output = await replaceAsync(output, /<script\b([^>]*\bdata-vendor="([^"]+)"[^>]*)>([\s\S]*?)<\/script>/gu, async (match, attrs, marker) => {
    const spec = markerSpec(marker)
    const clean = stripSupplyAttrs(attrs)
    if (marker === 'three-importmap') {
      const url = effectiveMode === 'offline'
        ? await inlineModuleUrl(spec, onlineUrl, manifest, teamOrigin, fetchImpl)
        : onlineUrl(spec.lib, spec.file)
      resolved.push({ marker, lib: spec.lib, file: spec.file, supply: effectiveMode === 'offline' ? 'inline' : 'url', ...(effectiveMode === 'offline' ? {} : { url }) })
      const importmapAttrs = clean.replace(/\stype="[^"]*"/gu, '')
      return `<script${importmapAttrs} type="importmap">${JSON.stringify({ imports: { three: url } })}</script>`
    }
    if (effectiveMode === 'offline') {
      const text = await fetchText(fetchUrl(spec, onlineUrl, manifest, teamOrigin), fetchImpl)
      resolved.push({ marker, lib: spec.lib, file: spec.file, supply: 'inline', bytes: Buffer.byteLength(text) })
      return `<script${clean}>${escapeInlineScript(text)}</script>`
    }
    const url = onlineUrl(spec.lib, spec.file)
    resolved.push({ marker, lib: spec.lib, file: spec.file, supply: 'url', url })
    return `<script${clean} src="${url}"${sriAttrs(spec.lib, spec.file)}></script>`
  })

  // link markers (katex-css) and their offline <style> form.
  output = await replaceAsync(output, /<link\b([^>]*\bdata-vendor="([^"]+)"[^>]*)\/?>/gu, async (match, attrs, marker) => {
    const spec = markerSpec(marker)
    const clean = stripSupplyAttrs(attrs)
    if (effectiveMode === 'offline') {
      const css = await inlineKatexCss(fetchUrl(spec, onlineUrl, manifest, teamOrigin), spec, onlineUrl, manifest, teamOrigin, fetchImpl)
      resolved.push({ marker, lib: spec.lib, file: spec.file, supply: 'inline', bytes: Buffer.byteLength(css) })
      return `<style${clean.replace(/\srel="[^"]*"/gu, '')}>${css}</style>`
    }
    const url = onlineUrl(spec.lib, spec.file)
    resolved.push({ marker, lib: spec.lib, file: spec.file, supply: 'url', url })
    const rel = /\brel="/u.test(clean) ? clean : `${clean} rel="stylesheet"`
    return `<link${rel} href="${url}"${sriAttrs(spec.lib, spec.file)}>`
  })
  output = await replaceAsync(output, /<style\b([^>]*\bdata-vendor="([^"]+)"[^>]*)>([\s\S]*?)<\/style>/gu, async (match, attrs, marker) => {
    const spec = markerSpec(marker)
    const clean = stripSupplyAttrs(attrs).replace(/\srel="[^"]*"/gu, '')
    if (effectiveMode === 'offline') {
      const css = await inlineKatexCss(fetchUrl(spec, onlineUrl, manifest, teamOrigin), spec, onlineUrl, manifest, teamOrigin, fetchImpl)
      resolved.push({ marker, lib: spec.lib, file: spec.file, supply: 'inline', bytes: Buffer.byteLength(css) })
      return `<style${clean}>${css}</style>`
    }
    const url = onlineUrl(spec.lib, spec.file)
    resolved.push({ marker, lib: spec.lib, file: spec.file, supply: 'url', url })
    return `<link${clean} rel="stylesheet" href="${url}"${sriAttrs(spec.lib, spec.file)}>`
  })

  return { html: output, mode: effectiveMode, resolved, warnings, outputBytes: Buffer.byteLength(output) }
}

/** Collect the distinct markers a document uses, in first-appearance order. */
function collectMarkers(html) {
  const seen = new Map()
  for (const match of html.matchAll(/\bdata-vendor="([^"]+)"/gu)) {
    const marker = match[1]
    const spec = markerSpec(marker)
    if (!seen.has(marker)) seen.set(marker, spec)
  }
  return [...seen.values()]
}

/** Validate one marker name against the pinned manifest. */
function markerSpec(marker) {
  const spec = VENDOR_MARKERS[marker]
  if (spec === undefined) throw new Error(`unknown data-vendor marker: ${marker}`)
  return { marker, ...spec }
}

/** Remove supply attributes so a re-run rebuilds them from the marker alone. */
function stripSupplyAttrs(attrs) {
  return attrs.replace(/\s(?:src|href|integrity|crossorigin)="[^"]*"/gu, '')
}

/** The fetch URL for one file: team proxy when the manifest covers it, else CDN. */
function fetchUrl(spec, onlineUrl, manifest, teamOrigin) {
  if (manifest !== undefined && manifest.libs[spec.lib]?.files?.[spec.file] !== undefined) {
    const dir = manifest.libs[spec.lib].dir ?? `${spec.lib}@${VENDOR_LIBS[spec.lib].version}`
    return `${teamOrigin}${manifest.baseUrl}${dir}/${spec.file}`
  }
  return onlineUrl(spec.lib, spec.file)
}

/** Fetch one text asset; a failure aborts generation rather than shipping a hole. */
async function fetchText(url, fetchImpl) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`asset fetch failed: ${url} (HTTP ${response.status})`)
  return await response.text()
}

/** Fetch one binary asset as a Buffer. */
async function fetchBytes(url, fetchImpl) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`asset fetch failed: ${url} (HTTP ${response.status})`)
  return Buffer.from(await response.arrayBuffer())
}

/** three.js ESM as an importmap data URL for the offline supply. */
async function inlineModuleUrl(spec, onlineUrl, manifest, teamOrigin, fetchImpl) {
  const text = await fetchText(fetchUrl(spec, onlineUrl, manifest, teamOrigin), fetchImpl)
  return `data:text/javascript;base64,${Buffer.from(text, 'utf8').toString('base64')}`
}

/**
 * Inline the KaTeX stylesheet with its woff2 fonts as data URLs.
 *
 * The pinned KaTeX CSS declares each face as
 * `src:url(fonts/<name>.woff2) format("woff2"),url(...woff)...,url(...ttf)...`;
 * the rewrite keeps only the woff2 face (modern browsers) so no woff/ttf
 * fallback URL survives in a self-contained file.
 */
async function inlineKatexCss(cssUrl, spec, onlineUrl, manifest, teamOrigin, fetchImpl) {
  const css = await fetchText(cssUrl, fetchImpl)
  const fontNames = [...new Set([...css.matchAll(/url\(fonts\/([^)]+\.woff2)\)/gu)].map(match => match[1]))]
  if (fontNames.length === 0) throw new Error('KaTeX CSS carries no woff2 font faces; cannot inline offline')
  const cache = new Map()
  for (const name of fontNames) {
    const fontSpec = { lib: spec.lib, file: `fonts/${name}` }
    const url = manifest !== undefined && manifest.libs[spec.lib]?.files?.[`fonts/${name}`] !== undefined
      ? fetchUrl(fontSpec, onlineUrl, manifest, teamOrigin)
      : `${CDN_BASE}/katex@${VENDOR_LIBS.katex.version}/dist/fonts/${name}`
    const bytes = await fetchBytes(url, fetchImpl)
    cache.set(name, `data:font/woff2;base64,${bytes.toString('base64')}`)
  }
  let rewritten = 0
  const out = css.replace(/src:url\(fonts\/([^)]+\.woff2)\)[^;}]*/gu, (match, name) => {
    rewritten += 1
    return `src:url(${cache.get(name)}) format("woff2")`
  })
  if (rewritten < fontNames.length) throw new Error('KaTeX CSS font-face rewrite incomplete; refusing a partial offline file')
  if (/url\(fonts\//u.test(out)) throw new Error('KaTeX CSS still references external fonts after rewrite')
  return out
}

/** Neutralise sequences that would terminate an inline script early. */
function escapeInlineScript(text) {
  return text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')
}

/** String.replace with an async replacer, applied sequentially. */
async function replaceAsync(text, regex, replacer) {
  const matches = [...text.matchAll(regex)]
  let out = ''
  let last = 0
  for (const match of matches) {
    out += text.slice(last, match.index)
    out += await replacer(...match)
    last = match.index + match[0].length
  }
  return out + text.slice(last)
}

/**
 * Parse the CLI arguments.
 * @param argv - arguments after the script name.
 * @returns input path and options; throws on a missing input or unknown flag.
 */
export function parseArgs(argv) {
  const options = { mode: 'auto' }
  let input
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--mode') { options.mode = argv[++index] }
    else if (arg === '--team-origin') { options.teamOrigin = argv[++index] }
    else if (arg === '--out') { options.out = argv[++index] }
    else if (arg.startsWith('--')) throw new Error(`unknown flag: ${arg}`)
    else if (input === undefined) input = arg
    else throw new Error(`unexpected argument: ${arg}`)
  }
  if (input === undefined) throw new Error('usage: resolve-assets.mjs <report.html> [--mode auto|personal|team|offline] [--team-origin <origin>] [--out <file>]')
  if (options.mode === undefined || options.mode.startsWith('--')) throw new Error('--mode requires a value')
  return { input, ...options }
}

/** CLI entry: resolve one file and print the supply summary as JSON. */
async function main() {
  const { input, mode, teamOrigin, out } = parseArgs(process.argv.slice(2))
  const html = readFileSync(input, 'utf8')
  const result = await resolveAssets(html, { mode, teamOrigin })
  const target = out ?? input
  writeFileSync(target, result.html, 'utf8')
  console.log(JSON.stringify({
    input: path.resolve(input),
    output: path.resolve(target),
    mode: result.mode,
    resolved: result.resolved,
    warnings: result.warnings,
    outputBytes: result.outputBytes,
  }, null, 2))
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`[resolve-assets] FAIL ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  })
}
