/**
 * Build the icon-library assets and manifest, then sync copies to consumers.
 *
 * Sources of truth:
 * - brands/: first-party connector SVGs, simple-icons (CC0), LobeHub (MIT),
 *   the ego lite vendor mark (vectorized), and original gradient brand bodies.
 * - gradients/: original gradient drawings from subjects.mjs, plus verbatim
 *   reuse of the master per-skill icons.
 * manifest.json records every asset's source, license, brand, skill mapping,
 * and SHA-256 so the focused test can verify provenance and detect drift.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HUES, SUBJECTS, GRADIENT_PLAN, REUSE, svgDoc, grad, LIB, PKG, REPO } from './subjects.mjs'

const MODE = process.argv[2] ?? '--write'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const read = p => readFileSync(p, 'utf8')
/** Resolve a node_modules source path: this worktree first, then the primary checkout (same pinned version). */
function nmSource(rel) {
  const local = join(REPO, rel)
  if (existsSync(local)) return local
  const primary = join(REPO, '../deepseek-harness-plus', rel)
  if (existsSync(primary)) return primary
  throw new Error(`source not found: ${rel}`)
}
const write = (p, content) => {
  if (MODE === '--check') {
    const cur = existsSync(p) ? read(p) : undefined
    if (cur !== content) { console.error('DRIFT:', p); process.exitCode = 1 }
    return
  }
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, content)
}

/** Normalize a harvested brand SVG: strip title/role/style, set 36×36, keep viewBox. */
function normalizeBrand(svg, { size = 36, viewBox } = {}) {
  let s = svg
    .replace(/<title>[\s\S]*?<\/title>/g, '')
    .replace(/\srole="img"/g, '')
    .replace(/\sstyle="[^"]*"/g, '')
    .replace(/width="1em"/g, `width="${size}"`)
    .replace(/height="1em"/g, `height="${size}"`)
  if (!/width="/.test(s)) s = s.replace('<svg ', `<svg width="${size}" height="${size}" `)
  if (!/height="/.test(s)) s = s.replace('<svg ', `<svg height="${size}" `)
  if (viewBox !== undefined) s = s.replace(/viewBox="[^"]*"/, `viewBox="${viewBox}"`)
  return s.trim() + '\n'
}

/** Recolor a monochrome brand path set with a gradient fill (disclosed adaptation). */
function recolor(svg, id, stops, coords, viewBox) {
  const g = grad(id, coords, stops)
  const stripped = svg.replace(/<title>[\s\S]*?<\/title>/g, '').replace(/\srole="img"/g, '')
  let s = stripped.replace(/<svg([^>]*)>/, (m, attrs) => {
    const vb = viewBox ?? /viewBox="([^"]*)"/.exec(attrs)?.[1] ?? '0 0 24 24'
    return `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="${vb}" fill="none"><defs>${g}</defs>`
  })
  // simple-icons paths carry no fill; give the first path the gradient and drop fill="currentColor".
  s = s.replace(/fill="currentColor"/g, `fill="url(#${id})"`)
  s = s.replace(/<path (?![^>]*fill=)/g, `<path fill="url(#${id})" `)
  return s.trim() + '\n'
}

/** Tight content bounds per brand (canvas-measured); the crop removes empty viewBox margin only. */
const BRAND_VIEWBOX = {
  'deepseek': '0 3 24 17.75',
  'dingtalk': '9.5 5 17 26',
  'docker': '0 3.25 24 17.5',
  'ego-lite': '36 125.5 439.5 262',
  'feishu': '5 7.5 26 21',
  'github': '0 0.25 24 23.5',
  'linear': '4.75 4.75 26.5 26.5',
  'notion': '4.25 4 27.25 28',
  'obsidian': '3 0 18.75 24',
  'python': '5.5 6.25 111.25 112.75',
  'tencent-docs': '6 7.25 24 21.5',
  'tencent-meeting': '5 11 25.75 14',
  'wechat': '0 2 24 20',
  'wecom': '5.5 7.5 24.75 20.75',
}

const brands = []   // {file, brand, source, url, license, skills, adaptation?}
const gradients = [] // {file, skills, source, license, subject?, hue?}

// ---- Brand assets -----------------------------------------------------------
const connectorBrands = [
  ['dingtalk', 'DingTalk', ['dingtalk']],
  ['feishu', 'Feishu', ['feishu']],
  ['wecom', 'WeCom', ['wecom']],
  ['tencent-meeting', 'Tencent Meeting', ['tencent-meeting']],
  ['tencent-docs', 'Tencent Docs', ['tencent-docs']],
  ['notion', 'Notion', ['notion']],
]
for (const [id, brand, skills] of connectorBrands) {
  const src = `packages/connector/${id}/icon.svg`
  const content = normalizeBrand(read(join(REPO, src)), { viewBox: BRAND_VIEWBOX[id] })
  write(join(LIB, 'brands', `${id}.svg`), content)
  brands.push({ file: `brands/${id}.svg`, brand, source: 'first-party-connector', url: `https://github.com/deepseek-ai/deepseek-harness/tree/master/${src}`, license: 'trademark-nominative', skills, note: 'Official connector brand mark shipped in the DSH monorepo; used nominatively to identify the integration.' })
}

// Linear: connector geometry is near-black; recolor to Linear's official indigo for dual-theme visibility.
{
  const src = 'packages/connector/linear/icon.svg'
  const raw = read(join(REPO, src))
  const content = raw.replace(/#222326/g, '#5E6AD2').replace(/#fff/g, '#E0E3FF')
  write(join(LIB, 'brands/linear.svg'), normalizeBrand(content, { viewBox: BRAND_VIEWBOX.linear }))
  brands.push({ file: 'brands/linear.svg', brand: 'Linear', source: 'first-party-connector', url: `https://github.com/deepseek-ai/deepseek-harness/tree/master/${src}`, license: 'trademark-nominative', skills: ['linear'], adaptation: 'Recolored near-black geometry to Linear official indigo #5E6AD2 for dark-theme visibility.' })
}

// simple-icons CC0 monochrome → official brand color gradient.
{
  const si = 'node_modules/.pnpm/simple-icons@16.35.0/node_modules/simple-icons/icons'
  const gh = read(nmSource(join(si, 'github.svg')))
  write(join(LIB, 'brands/github.svg'), recolor(gh, 'gh', HUES.slate, [4, 2, 20, 22], BRAND_VIEWBOX.github))
  brands.push({ file: 'brands/github.svg', brand: 'GitHub', source: 'simple-icons', url: 'https://github.com/simple-icons/simple-icons/blob/develop/icons/github.svg', license: 'CC0-1.0', skills: [], adaptation: 'CC0 geometry; monochrome fill replaced with a theme-neutral slate gradient (GitHub brand is black/white) for dual-theme visibility. Brand-needle fallback for github-* skills; the DSH git-workflow skills keep the approved git gradient.' })
  const wc = read(nmSource(join(si, 'wechat.svg')))
  write(join(LIB, 'brands/wechat.svg'), recolor(wc, 'wc', [HUES.green[0], ['100%', '#07C160']], [4, 4, 20, 20], BRAND_VIEWBOX.wechat))
  brands.push({ file: 'brands/wechat.svg', brand: 'WeChat', source: 'simple-icons', url: 'https://github.com/simple-icons/simple-icons/blob/develop/icons/wechat.svg', license: 'CC0-1.0', skills: [], adaptation: 'CC0 geometry; monochrome fill replaced with WeChat official green #07C160 gradient.' })
}

// LobeHub MIT color brands (harvested via GitHub contents API; raw CDN blocked here).
for (const [id, brand, skills] of [['deepseek', 'DeepSeek', []], ['obsidian', 'Obsidian', ['obsidian']]]) {
  const content = normalizeBrand(read(join(LIB, 'brands', `${id}.svg`)), { viewBox: BRAND_VIEWBOX[id] })
  write(join(LIB, 'brands', `${id}.svg`), content)
  brands.push({ file: `brands/${id}.svg`, brand, source: 'lobehub-lobe-icons', url: `https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/${id === 'deepseek' ? 'deepseek-color' : 'obsidian-color'}.svg`, license: 'MIT', skills, note: 'LobeHub lobe-icons (MIT, (c) 2023 LobeHub); official brand color variant.' })
}

// Docker / Python: reuse the base gradient-artwork brand bodies (official colors, simple-icons geometry).
{
  const base = read(join(REPO, 'packages/client/ui-primitives/src/client/semantic-file-icon-artwork.ts'))
  const extract = kind => {
    const re = new RegExp(`${kind}: \\{[\\s\\S]*?markup:\\s*([\\s\\S]*?)\\n  \\},`)
    const m = re.exec(base)
    if (!m) throw new Error(`no ${kind} artwork`)
    // Evaluate the concatenated string literal body.
    const body = m[1].replace(/'\s*\+\s*'/g, '').replace(/^'/, '').replace(/',?$/, '')
    return body
  }
  const docker = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="${BRAND_VIEWBOX.docker}" fill="none">${extract('docker')}</svg>\n`
  write(join(LIB, 'brands/docker.svg'), docker)
  brands.push({ file: 'brands/docker.svg', brand: 'Docker', source: 'base-artwork', url: 'https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-primitives/src/client/semantic-file-icon-artwork.ts', license: 'CC0-1.0', skills: ['docker'], note: 'Docker official blue #2496ED body from the shared gradient artwork (simple-icons geometry).' })
  const py = extract('python')
  const python = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="${BRAND_VIEWBOX.python}" fill="none">${py}</svg>\n`
  write(join(LIB, 'brands/python.svg'), python)
  brands.push({ file: 'brands/python.svg', brand: 'Python', source: 'base-artwork', url: 'https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-primitives/src/client/semantic-file-icon-artwork.ts', license: 'PSF', skills: ['python'], note: 'Python official blue/yellow body from the shared gradient artwork.' })
}

// ego lite: vendor mark vectorized from the official 512×512 PNG (circle XOR ellipse + ellipse),
// recolored with a browser-family gradient because the official mark is monochrome black.
{
  const g = grad('ego', [36, 126, 475, 387], [HUES.cyan[0], ['50%', '#3B82F6'], HUES.indigo[1]])
  const ego = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="${BRAND_VIEWBOX['ego-lite']}" fill="none">
  <defs>${g}</defs>
  <path fill-rule="evenodd" clip-rule="evenodd" d="M167 125.5a131 131 0 1 0 0 262 131 131 0 0 0 0-262Zm136 0a66 131 0 1 0 0 262 66 131 0 0 0 0-262Z" fill="url(#ego)"/>
  <ellipse cx="441.5" cy="256.5" rx="34" ry="131" fill="url(#ego)"/>
</svg>\n`
  write(join(LIB, 'brands/ego-lite.svg'), ego)
  brands.push({ file: 'brands/ego-lite.svg', brand: 'ego lite', source: 'vendor-png-vectorized', url: 'file:///C:/Program%20Files/Citro%20Labs/ego%20lite/Application/Current/ego-skills/ego-browser/assets/logo.png', license: 'trademark-nominative', skills: ['ego-browser'], adaptation: 'Official ego lite mark is a monochrome black PNG (circle XOR ellipse + ellipse). Vectorized to SVG geometry and recolored with a cyan→blue→indigo gradient for dual-theme visibility; geometry preserved.' })
}

// ---- Gradient skill assets --------------------------------------------------
const skillToFile = {}
for (const [skill, plan] of Object.entries(GRADIENT_PLAN)) {
  if (plan.reuse) {
    const src = REUSE[plan.reuse]
    const content = read(join(REPO, src))
    const file = `gradients/${skill}.svg`
    write(join(LIB, file), content)
    gradients.push({ file, skills: [skill], source: 'reuse-master', url: `https://github.com/deepseek-ai/deepseek-harness/tree/master/${src}`, license: 'MIT', reuse: plan.reuse })
    skillToFile[skill] = file
    continue
  }
  const hue = HUES[plan.hue]
  const accent = plan.accent ? HUES[plan.accent] : undefined
  const prefix = skill.replace(/[^a-z0-9]/g, '')
  const art = SUBJECTS[plan.subject](prefix, hue, accent)
  const file = `gradients/${skill}.svg`
  write(join(LIB, file), svgDoc(skill, art))
  gradients.push({ file, skills: [skill], source: 'original-gradient', license: 'MIT', subject: plan.subject, hue: plan.hue, accent: plan.accent })
  skillToFile[skill] = file
}

// Reused master icons that keep their own skill (excel/word/pptx/memory/skill-authoring/book).
for (const [name, src] of Object.entries(REUSE)) {
  if (gradients.some(g => g.reuse === name)) continue
  const content = read(join(REPO, src))
  const file = `gradients/${name}.svg`
  write(join(LIB, file), content)
  gradients.push({ file, skills: [name], source: 'reuse-master', url: `https://github.com/deepseek-ai/deepseek-harness/tree/master/${src}`, license: 'MIT', reuse: name })
  skillToFile[name] = file
}

// ---- Manifest ---------------------------------------------------------------
const assets = []
for (const b of brands) {
  const content = read(join(LIB, b.file))
  assets.push({ id: b.file.replace(/\.(svg)$/, '').replace('/', ':'), kind: 'brand', ...b, sha256: sha(content), bytes: Buffer.byteLength(content) })
}
for (const g of gradients) {
  const content = read(join(LIB, g.file))
  assets.push({ id: g.file.replace(/\.(svg)$/, '').replace('/', ':'), kind: 'gradient', ...g, sha256: sha(content), bytes: Buffer.byteLength(content) })
}
const manifest = {
  $schema: './manifest.schema.md',
  library: '@sparkelf/dsh-client-ui-skill-center/icon-library',
  placement: 'packages/plus/ui-skill-center/icon-library (skill-center package-owned, shipped via files whitelist)',
  tiers: ['official-file-icons (ui-primitives FileTypeIcon)', 'brand-logos (this library brands/)', 'original-gradient (this library gradients/)'],
  trademarkPolicy: 'Brand logos are trademarks of their owners. They are used nominatively (nominative fair use) solely to identify the product a skill integrates or operates; no endorsement is implied. Assets are not relicensed; the recorded license covers the SVG drawing/source, and trademark rights remain with the brand owner.',
  sources: {
    'first-party-connector': 'Official DSH connector package brand SVG (packages/connector/*/icon.svg).',
    'simple-icons': 'simple-icons v16.35.0, CC0-1.0 (https://github.com/simple-icons/simple-icons).',
    'lobehub-lobe-icons': 'LobeHub lobe-icons, MIT (c) 2023 LobeHub (https://github.com/lobehub/lobe-icons). Harvested brand color variants only; no third-party original drawings.',
    'base-artwork': 'Shared gradient artwork in packages/client/ui-primitives (official brand colors).',
    'vendor-png-vectorized': 'ego lite official vendor PNG, vectorized to SVG (see adaptation).',
    'original-gradient': 'Original gradient drawing authored for this library (MIT).',
    'reuse-master': 'Verbatim reuse of a per-skill icon already merged on master.',
  },
  assets,
}
write(join(LIB, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')

// ---- Placement map ----------------------------------------------------------
// Each record places one library asset as `icon.svg` beside a skill's instruction
// file. `root` selects the base directory:
//   repo            — this worktree (committed; package skills ship via files)
//   monorepo-agents — this worktree .agents/skills (committed; synced to the
//                     workspace by scripts/sync-harness-skills.sh symlinks)
//   workspace-agents— /root/projects/.agents/skills real dirs (dataops repo /
//                     untracked local skills; local placement, not committed here)
//   user-dsh        — ~/.dsh/skills (local user skills)
//   user-agents     — ~/.agents/skills (local user skills)
const HOME = process.env.HOME ?? '/root'
const ROOTS = {
  repo: REPO,
  'monorepo-agents': join(REPO, '.agents/skills'),
  'workspace-agents': '/root/projects/.agents/skills',
  'user-dsh': join(HOME, '.dsh/skills'),
  'user-agents': join(HOME, '.agents/skills'),
}
/** Package skill directories that ship a per-skill icon (worktree-relative). */
const PACKAGE_PLACEMENT = [
  ['packages/connector/dingtalk/skills/dingtalk', 'brands/dingtalk.svg'],
  ['packages/connector/feishu/skills/feishu', 'brands/feishu.svg'],
  ['packages/connector/wecom/skills/wecom', 'brands/wecom.svg'],
  ['packages/connector/tencent-meeting/skills/tencent-meeting', 'brands/tencent-meeting.svg'],
  ['downstream/packages/plugins/officecli/skills/data-dashboard', 'gradients/data-dashboard.svg'],
  ['downstream/packages/plugins/data-insight/skills/data-insight-analysis', 'gradients/data-insight-analysis.svg'],
  ['downstream/packages/plugins/frontend-dev-skills/skills/design-md-spec', 'gradients/design-md-spec.svg'],
  ['downstream/packages/plugins/frontend-dev-skills/skills/extract-design-md', 'gradients/extract-design-md.svg'],
  ['downstream/packages/plugins/frontend-dev-skills/skills/modern-web-guidance', 'gradients/modern-web-guidance.svg'],
]
/** Skills whose source lives in the monorepo .agents/skills (workspace symlinks). */
const MONOREPO_AGENT_SKILLS = [
  'agent-experience', 'architecture-planning', 'chroma-key-cutout', 'code-review',
  'cordis-styling-nitpicking', 'design-taste-frontend', 'implementation',
  'office-monthly-progress-report', 'online-course-automation', 'online-exam-automation',
  'product-design', 'record-browser-gif', 'test-governance', 'verification',
  'dsh-archive-agent-notes', 'dsh-base-upgrade', 'dsh-ci-test-reliability', 'dsh-client-ui-ux',
  'dsh-code-review', 'dsh-create-upgrade-guide', 'dsh-cua-macos-signing', 'dsh-doc',
  'dsh-doc-writing', 'dsh-error-handling', 'dsh-find-simplifications', 'dsh-merging-stacked-prs',
  'dsh-official-plugin-artwork', 'dsh-plugin-ownership-and-distribution', 'dsh-pr-description',
  'dsh-pre-push-checks', 'dsh-promote-deployment', 'dsh-prose-standard', 'dsh-repo-release-pr',
  'dsh-responsive-ui', 'dsh-session-projection', 'dsh-skill-discovery-links', 'dsh-speed-up-perf',
  'dsh-supervisor-restart', 'dsh-translate-docs', 'dsh-trim-cot-leakage',
  'dataops-workspace-image-customization',
]
/** Skills whose source is a real workspace dir (dataops repo / untracked local). */
const WORKSPACE_AGENT_SKILLS = [
  'dataops-box-operations', 'dataops-intranet-transfer', 'dataops-portal-theme', 'dataops-push',
  'dataops-web-frontend', 'wanxiang-closeout',
  'session-bridge', 'triad-design-loop', 'ego-browser',
]
const USER_DSH_SKILLS = [
  'baseline-worktree-failure-set-diff', 'fanout-timeboxed-closeout', 'guardian-send-verify',
  'parallel-dev-subagents-lead-deploys', 'research-growth-signals', 'restart-recovery-check-concurrency',
]
const USER_AGENTS_SKILLS = ['officecli', 'officecli-xlsx', 'wsl-disk-reclaim']

/** Resolve the library asset file for a skill (gradient plan or brand). */
function assetForSkill(skill) {
  if (skillToFile[skill]) return skillToFile[skill]
  const brand = brands.find(b => b.skills.includes(skill))
  if (brand) return brand.file
  return undefined
}

const placements = []
for (const [rel, asset] of PACKAGE_PLACEMENT) placements.push({ root: 'repo', dir: rel, asset })
for (const skill of MONOREPO_AGENT_SKILLS) placements.push({ root: 'monorepo-agents', dir: skill, asset: assetForSkill(skill) })
for (const skill of WORKSPACE_AGENT_SKILLS) placements.push({ root: 'workspace-agents', dir: skill, asset: assetForSkill(skill) })
for (const skill of USER_DSH_SKILLS) placements.push({ root: 'user-dsh', dir: skill, asset: assetForSkill(skill) })
for (const skill of USER_AGENTS_SKILLS) placements.push({ root: 'user-agents', dir: skill, asset: assetForSkill(skill) })

// ---- Sync to consumers ------------------------------------------------------
if (MODE === '--sync') {
  // Client brand fallback assets (tsdown requires src/client/assets/).
  const clientBrands = join(PKG, 'src/client/assets/brands')
  for (const b of brands) {
    const dest = join(clientBrands, b.file.split('/')[1])
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, read(join(LIB, b.file)))
  }
  // Per-skill icon.svg placements.
  let placed = 0, skipped = 0
  for (const p of placements) {
    if (!p.asset) { console.error('no asset for skill', p.dir); process.exitCode = 1; continue }
    const base = ROOTS[p.root]
    const skillDir = join(base, p.dir)
    if (!existsSync(skillDir) || !statSync(skillDir).isDirectory()) { skipped++; continue }
    writeFileSync(join(skillDir, 'icon.svg'), read(join(LIB, p.asset)))
    placed++
  }
  console.log(`placed ${placed} skill icons, skipped ${skipped} absent dirs`)
}

console.log(`brands: ${brands.length}, gradients: ${gradients.length}, assets: ${assets.length}, mode: ${MODE}`)
if (process.exitCode) console.error('manifest/asset drift detected')