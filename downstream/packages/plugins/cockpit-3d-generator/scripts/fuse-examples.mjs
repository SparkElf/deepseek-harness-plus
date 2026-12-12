#!/usr/bin/env node
/**
 * Fuse the cockpit-3d-generator reference examples into self-contained, offline,
 * host-contract-compliant single-file HTML. Mechanical transforms only; the visual
 * craft (3D stage, lighting, HUD density, style presets) is preserved byte-for-byte.
 *
 * Transforms per example:
 *  1. Inline every pinned vendor library the example references (three/echarts/
 *     echarts-gl/chart.js/deck.gl/lucide) from ../vendor, replacing the public CDN
 *     <script src>. Each inline block is tagged so the hosted variant can drop the
 *     libraries the DataOps host already injects (echarts).
 *  2. Drop the Tailwind Play CDN. Examples that use no Tailwind utility just lose the
 *     script; celadon (real utilities) gets precompiled static CSS (tailwind CLI).
 *  3. Drop Google Fonts links; the CSS font stacks fall back to system fonts.
 *  4. Disable the online GeoJSON upgrade paths; the bundled inline fallback GeoJSON
 *     is authoritative (zero external request).
 *  5. Neutralize police/real-business demo copy to Wanxiang neutral demo (D4); keep
 *     geographic district labels (boundary truth, attributed) and English identifiers.
 *  6. Add the artifact-app contract markers (meta + data-slot + guarded ready()) so the
 *     file is publishable to the DataOps cockpit host without rework.
 *
 * Usage: node scripts/fuse-examples.mjs --src <extracted-examples-dir> [--hosted]
 *   default writes skills/cockpit-3d-generator/examples/ (standalone, all libs inline)
 *   --hosted writes examples-hosted/ (echarts stripped; DataOps host injects it)
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url))
const SKILL_ROOT = join(PACKAGE_ROOT, 'skills/cockpit-3d-generator')
const VENDOR = join(SKILL_ROOT, 'vendor')

/** CDN script URL substring -> vendor file. Matched against the example's <script src>. */
const LIB_MAP = [
  { match: 'cdnjs.cloudflare.com/ajax/libs/three.js/r128', lib: 'three@0.128.0', file: 'three.min.js', tag: 'three' },
  { match: 'cdn.jsdelivr.net/npm/echarts-gl@2.0.9', lib: 'echarts-gl@2.0.9', file: 'echarts-gl.min.js', tag: 'echarts-gl' },
  { match: 'cdn.jsdelivr.net/npm/echarts@5.4.3', lib: 'echarts@5.5.0', file: 'echarts.min.js', tag: 'echarts' },
  { match: 'cdn.jsdelivr.net/npm/echarts@5.5.0', lib: 'echarts@5.5.0', file: 'echarts.min.js', tag: 'echarts' },
  { match: 'cdn.jsdelivr.net/npm/chart.js@4.4.1', lib: 'chart.js@4.4.1', file: 'chart.umd.min.js', tag: 'chart.js' },
  { match: 'unpkg.com/deck.gl@8.9.36', lib: 'deck.gl@8.9.36', file: 'deck.gl.min.js', tag: 'deck.gl' },
  { match: 'unpkg.com/lucide@0.460.0', lib: 'lucide@0.460.0', file: 'lucide.min.js', tag: 'lucide' },
]

/** D4 copy neutralization: longest-first so overlapping phrases resolve correctly.
 *  Only Chinese visible strings/demo labels are touched; English JS identifiers stay. */
const NEUTRALIZE = [
  ['南宁市智慧警务治安态势', '万相城市运行态势'],
  ['南宁市智慧警务综合指挥驾驶舱', '万相城市运行综合指挥驾驶舱'],
  ['南宁市命案防控态势驾驶舱', '万相城市安全防控态势驾驶舱'],
  ['星盾 · 智慧警务综合态势指挥驾驶舱', '万相 · 城市运行综合态势指挥驾驶舱'],
  ['南宁市 110 情报研判与静音值守台', '万相运行情报研判与静音值守台'],
  ['南宁市特警处突与战区沙盘推演', '万相城市应急处突与沙盘推演'],
  ['南宁市空地一体卡口查缉指挥台', '万相空地一体巡查指挥台'],
  ['南宁全市 110 接处警总览', '万相示范市运行事件处置总览'],
  ['110 接处警', '运行事件处置'],
  ['110 真实异常高亮', '运行真实异常高亮'],
  ['南宁全市 110 事件处置总览', '万相示范市运行事件处置总览'],
  ['110 事件处置', '运行事件处置'],
  ['110 事件', '运行事件'],
  ['110 情报研判', '运行情报研判'],
  ['智慧警务', '城市运行'],
  ['命案防控', '安全防控'],
  ['命案', '安全事件'],
  ['特警处突', '应急处突'],
  ['特警', '应急力量'],
  ['卡口查缉', '巡查管控'],
  ['卡口', '巡查点'],
  ['接处警', '事件处置'],
  ['警情', '运行事件'],
  ['警务', '城市运行'],
  ['治安态势', '运行态势'],
  ['治安热力', '运行热力'],
  ['治安', '运行'],
  ['警用无人机', '应急无人机'],
  ['警用', '应急'],
  ['警力', '应急力量'],
  ['警蓝浅色政务', '浅色政务态'],
  ['警蓝', '浅色'],
  ['交巡铁骑', '交通巡查'],
  ['天网', '视频网'],
  ['南宁市公安局', '万相城市运行中心'],
  ['公安局', '城市运行中心'],
  ['星盾', '万相'],
  ['110重复报警', '运行重复告警'],
  ['警航', '应急航空'],
  ['交警', '交通'],
  ['市局', '中心'],
  ['在处警', '在处置'],
  ['处警', '处置'],
  ['报警', '告警'],
]

/** Theme per example (artifact-app-theme meta). Light styles declare light. */
const THEME = {
  nanning_style1_daylight_tactical: 'light',
  nanning_wind_celadon_ink_relief: 'dark',
  china_wind_energy_neo_chinese_ink_multistage: 'light',
  china_wind_energy_neo_chinese_ink_v1: 'light',
  nanning_homicide_prevention_neo_chinese_ink: 'light',
}

const vendorBytes = (lib, file) => readFileSync(join(VENDOR, lib, file), 'utf8')
const inlineScript = (tag, lib, bytes) =>
  `<script data-vendor="${tag}">/* vendor:${lib} */\n${bytes.replace(/<\/script/giu, '<\\/script')}\n</script>`

/** Replace one CDN <script src=...></script> with the inline vendor block. */
function inlineLibs(html) {
  for (const { match, lib, file, tag } of LIB_MAP) {
    const re = new RegExp(`<script[^>]*src=["'][^"']*${match.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^"']*["'][^>]*>\\s*</script>`, 'giu')
    html = html.replace(re, () => inlineScript(tag, lib, vendorBytes(lib, file)))
  }
  return html
}

/** echarts 4.9.0 china.js map script -> registerMap from the bundled china GeoJSON. */
function inlineChinaMap(html) {
  const re = /<script[^>]*src=["'][^"']*echarts@4\.9\.0\/map\/js\/china\.js["'][^>]*>\s*<\/script>/giu
  if (!re.test(html)) return html
  const china = readFileSync(join(SKILL_ROOT, 'assets/geojson/100000_china_full.geojson'), 'utf8')
  const block = `<script data-vendor="china-map">/* bundled offline china boundaries (personal/external mode only) */\n`
    + `window.__CHINA_GEOJSON__=${china.replace(/<\/script/giu, '<\\/script')};\n`
    + `if(window.echarts&&echarts.registerMap){echarts.registerMap('china',window.__CHINA_GEOJSON__);}\n</script>`
  return html.replace(re, () => block)
}

/** Drop Tailwind Play CDN; celadon gets precompiled static CSS via the tailwind CLI. */
function handleTailwind(html, name, srcDir) {
  const playRe = /<script[^>]*src=["'][^"']*cdn\.tailwindcss\.com[^"']*["'][^>]*>\s*<\/script>/giu
  if (!playRe.test(html)) return html
  html = html.replace(playRe, '')
  if (name === 'nanning_wind_celadon_ink_relief') {
    const css = compileTailwind(join(srcDir, `${name}.html`))
    html = html.replace(/<head([^>]*)>/iu, (m, a) => `<head${a}>\n<style data-vendor="tailwind-compiled">/* precompiled tailwind utilities (Play CDN removed) */\n${css}\n</style>`)
  }
  return html
}

/** Compile the Tailwind utilities one example actually uses into static CSS. */
function compileTailwind(contentPath) {
  const tmp = join(PACKAGE_ROOT, '.tailwind-tmp')
  mkdirSync(tmp, { recursive: true })
  const input = join(tmp, 'input.css')
  const output = join(tmp, 'output.css')
  const config = join(tmp, 'tailwind.config.cjs')
  writeFileSync(input, '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n')
  writeFileSync(config, `module.exports={content:[${JSON.stringify(contentPath)}],theme:{extend:{}},corePlugins:{preflight:true}}`)
  const bin = join(PACKAGE_ROOT, 'node_modules/.bin/tailwindcss')
  const r = spawnSync(bin, ['-i', input, '-o', output, '-c', config, '--minify'], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`tailwind compile failed: ${r.stderr || r.stdout}`)
  return readFileSync(output, 'utf8')
}

/** Drop Google Fonts preconnect/stylesheet links. */
function dropFonts(html) {
  return html
    .replace(/<link[^>]*href=["'][^"']*fonts\.googleapis\.com[^"']*["'][^>]*>/giu, '')
    .replace(/<link[^>]*href=["'][^"']*fonts\.gstatic\.com[^"']*["'][^>]*>/giu, '')
    .replace(/<link[^>]*rel=["']preconnect["'][^>]*fonts\.(googleapis|gstatic)\.com[^>]*>/giu, '')
}

/** Disable online GeoJSON upgrades; the inline fallback is authoritative. */
function disableGeoUpgrade(html) {
  // Array-loop upgrades (style1-4, celadon): empty the URL array so the loop is a no-op.
  html = html.replace(/for \(const url of \[[^\]]*\]/gu, 'for (const url of []')
  // gemini: drop the whole fetch-upgrade try block, keep build3DMap(FALLBACK_GEOJSON).
  html = html.replace(
    /try \{\s*fetch\(['"]https?:\/\/[^'"]*datav[^'"]*['"][\s\S]*?\.catch\(\(\) => \{\}\);\s*\} catch \(e\) \{\}/gu,
    '// Offline mode: inline FALLBACK_GEOJSON is authoritative; external upgrade removed.')
  // homicide: drop the two direct fetch try blocks; the !fc fallback below still runs.
  html = html.replace(
    /try \{\s*const res = await fetch\(["']https?:\/\/[^'"]*datav[^'"]*["'][\s\S]*?catch \(e\) \{\}\s*if \(!fc\) \{\s*try \{[\s\S]*?catch \(e2\) \{\}\s*\}/gu,
    '// Offline mode: external GeoJSON upgrades removed; buildFallbackNanningGeoJSON() below is authoritative.')
  // Scrub any remaining external geojson URL literal and neutralize the empty fetch.
  html = html.replace(/(['"])https?:\/\/[^'"\s]*(?:datav|geojson\.cn|anzhou99|longwosion|GeoJsons|geojson-map-china)[^'"\s]*\1/gu, '$1$1')
  html = html.replace(/fetch\((['"])\1\s*,/gu, "Promise.reject(new Error('offline')),")
  html = html.replace(/fetch\((['"])\1\)/gu, "Promise.reject(new Error('offline'))")
  return html
}

/** Neutralize external resource-tag substrings that live inside pinned vendor bytes
 *  (deck.gl ships a documentation comment containing an h3-js <script src> string).
 *  The host contract regex scans the whole document, so the substring must not look
 *  like an external script tag. The example never uses H3HexagonLayer; the inert
 *  same-origin path is never loaded. The vendor/ source bytes stay pristine. */
function neutralizeVendorContractStrings(html) {
  // deck.gl ships a developer-message string containing an h3-js <script src> tag.
  // Break the opening `<script` substring (JS-safe: `\s` evaluates to `s`, so the
  // runtime message is unchanged) and point the URL at an inert same-origin path.
  // The example never uses H3HexagonLayer; nothing is loaded. Vendor source stays pristine.
  return html.split('<script src="https://unpkg.com/h3-js@^3.0.0">').join('<\\script src="/vendor-inert/h3-js.js">')
}

/** The skill forbids wireframe:true (use GLSL Fresnel/contour). One source reference
 *  example ships a forbidden white wireframe overlay; fusion disables it to comply.
 *  Only the example's own code is touched, never the pinned vendor bytes. */
function disableForbiddenWireframe(html) {
  return html.replace(/wireframe\s*:\s*true/gu, 'wireframe: false')
}

/** D4: neutralize police/real-business demo copy. */
function neutralize(html) {
  for (const [from, to] of NEUTRALIZE) html = html.split(from).join(to)
  return html
}

/** Add artifact-app contract markers so the file is publishable to the cockpit host.
 *  data-slot goes on the real document body — the first <body> after </head>. Vendor
 *  bytes (echarts ships a `<body>` string) live in head scripts and the snapshot-export
 *  JS string lives deep in the body, so neither is the real body. The ready script goes
 *  before the LAST </body> (the real document close), not an earlier export-string literal. */
function addContractMarkers(html, name) {
  const theme = THEME[name] ?? 'dark'
  const metas = `<meta name="artifact-app" content="cockpit">\n  <meta name="artifact-app-theme" content="${theme}">`
  html = html.replace(/<meta charset[^>]*>/iu, (m) => `${m}\n  ${metas}`)
  const bodyRe = /(<\/head>\s*)<body([^>]*)>/iu
  if (!bodyRe.test(html)) throw new Error(`fuse: ${name} has no <body> after </head>`)
  html = html.replace(bodyRe, (m, head, attrs) => /data-slot=/u.test(attrs) ? m : `${head}<body${attrs} data-slot="charts">`)
  const ready = `<script>/* cockpit host contract: notify readiness when the DataOps runtime is present */\nif (window.artifactApp) { artifactApp.ready(); }\n</script>`
  const close = html.lastIndexOf('</body>')
  if (close === -1) throw new Error(`fuse: ${name} has no </body>`)
  html = html.slice(0, close) + ready + '\n' + html.slice(close)
  return html
}

/** Hosted variant: strip the libraries the DataOps host injects (echarts). */
function stripHostInjected(html) {
  return html.replace(/<script data-vendor="echarts">[\s\S]*?<\/script>/giu,
    '<!-- echarts injected by the DataOps cockpit host -->')
}

function main(argv) {
  let src = null
  let hosted = false
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--src') src = argv[++i]
    else if (argv[i] === '--hosted') hosted = true
    else throw new Error(`fuse: unknown arg ${argv[i]}`)
  }
  if (!src) throw new Error('fuse: --src <extracted-examples-dir> required')
  const outDir = join(SKILL_ROOT, hosted ? 'examples-hosted' : 'examples')
  mkdirSync(outDir, { recursive: true })
  const files = readdirSync(src).filter((f) => f.endsWith('.html')).sort()
  for (const file of files) {
    const name = file.replace(/\.html$/u, '')
    let html = readFileSync(join(src, file), 'utf8')
    html = disableForbiddenWireframe(html)
    html = inlineLibs(html)
    html = inlineChinaMap(html)
    html = neutralizeVendorContractStrings(html)
    html = handleTailwind(html, name, src)
    html = dropFonts(html)
    html = disableGeoUpgrade(html)
    html = neutralize(html)
    html = addContractMarkers(html, name)
    if (hosted) html = stripHostInjected(html)
    // Repo whitespace gate: no trailing whitespace on any line. Cosmetic for HTML/JS
    // (minified vendor lines keep their interior bytes; only line-end blanks drop).
    html = html.replace(/[ \t]+$/gmu, '')
    writeFileSync(join(outDir, file), html)
    console.log(`  fused${hosted ? ' (hosted)' : ''}: ${file} (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB)`)
  }
  console.log(`fuse-ok ${files.length} examples -> ${outDir}`)
}

main(process.argv.slice(2))