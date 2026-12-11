// Skill-icon size normalization acceptance on the isolated :3091 carrier (plus profile).
// Measures every rendered skill row's visible glyph box (canvas alpha scan, strokes and
// opacity included) against the file-document baseline box, and scans every icon asset's
// content bounds in viewBox units. Kit globals come from the generated run-ego entry.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clickByText, clickWithFallback } from '../scripts/deploy/verify-kit/ego-page.mjs'
import { openMemorySettings } from '../scripts/deploy/verify-kit/flows.mjs'
import { wslToUnc } from '../scripts/deploy/verify-kit/paths.mjs'
const { test } = globalThis.__VERIFY_KIT__

const EVID = wslToUnc('/root/.dsh/evidence/skill-icon-size-normalize')
const PHASE = readFileSync(join(EVID, 'phase.txt'), 'utf8').trim()
const TOL = 0.5

/** In-page visible-glyph measurement: rasterize the icon body at S px per viewBox unit and alpha-scan. */
const SCAN_ROW = skill => {
  const S = 4
  const row = document.querySelector(`li[data-skill-name="${skill}"]`)
  if (row === null) return { present: false }
  const ground = row.querySelector('[data-skill-file-icon]')
  const body = ground === null ? null : ground.querySelector('img, svg')
  if (body === null) return { present: true, body: false }
  const rect = body.getBoundingClientRect()
  const groundRect = ground.getBoundingClientRect()
  let vbText = body.getAttribute('viewBox')
  let svgText = null
  if (body.tagName === 'IMG') {
    const src = String(body.getAttribute('src'))
    const raw = src.includes(';base64,') ? atob(src.split(';base64,')[1]) : decodeURIComponent(src.split(',').slice(1).join(','))
    vbText = /viewBox="([^"]+)"/.exec(raw)?.[1] ?? null
    svgText = raw
  } else {
    svgText = body.outerHTML
  }
  if (vbText === null) return { present: true, body: true, vb: null }
  const [vx, vy, vw, vh] = vbText.split(/[\s,]+/).map(Number)
  const scale = Math.min(rect.width / vw, rect.height / vh)
  const doc = svgText
    .replace(/width="[^"]*"/, `width="${vw * S}"`)
    .replace(/height="[^"]*"/, `height="${vh * S}"`)
  const url = URL.createObjectURL(new Blob([doc], { type: 'image/svg+xml' }))
  return new Promise(resolve => {
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(vw * S)
      canvas.height = Math.ceil(vh * S)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      let minX = canvas.width, minY = canvas.height, maxX = -1, maxY = -1
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          if (px[(y * canvas.width + x) * 4 + 3] > 8) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
          }
        }
      }
      const user = maxX < 0 ? null : { x: vx + minX / S, y: vy + minY / S, w: (maxX - minX + 1) / S, h: (maxY - minY + 1) / S }
      resolve({
        present: true,
        body: true,
        mark: ground.getAttribute('data-skill-file-icon'),
        artwork: ground.getAttribute('data-skill-artwork') === 'package',
        brand: ground.getAttribute('data-skill-brand'),
        tag: body.tagName,
        dom: { w: rect.width, h: rect.height },
        ground: { w: groundRect.width, h: groundRect.height },
        vb: { x: vx, y: vy, w: vw, h: vh },
        user,
        visible: user === null ? null : { w: user.w * scale, h: user.h * scale },
      })
    }
    image.onerror = () => { URL.revokeObjectURL(url); resolve({ present: true, body: true, scanError: true }) }
    image.src = url
  })
}

/** In-page asset content-bounds scan at S px per viewBox unit. */
const SCAN_ASSET = ({ svg, S }) => {
  const vbText = /viewBox="([^"]+)"/.exec(svg)?.[1] ?? null
  if (vbText === null) return { vb: null }
  const [vx, vy, vw, vh] = vbText.split(/[\s,]+/).map(Number)
  const doc = svg
    .replace(/width="[^"]*"/, `width="${vw * S}"`)
    .replace(/height="[^"]*"/, `height="${vh * S}"`)
  const url = URL.createObjectURL(new Blob([doc], { type: 'image/svg+xml' }))
  return new Promise(resolve => {
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(vw * S)
      canvas.height = Math.ceil(vh * S)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      let minX = canvas.width, minY = canvas.height, maxX = -1, maxY = -1
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          if (px[(y * canvas.width + x) * 4 + 3] > 8) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
          }
        }
      }
      resolve(maxX < 0 ? { vb: { x: vx, y: vy, w: vw, h: vh }, user: null } : {
        vb: { x: vx, y: vy, w: vw, h: vh },
        user: { x: vx + minX / S, y: vy + minY / S, w: (maxX - minX + 1) / S, h: (maxY - minY + 1) / S },
      })
    }
    image.onerror = () => { URL.revokeObjectURL(url); resolve({ vb: { x: vx, y: vy, w: vw, h: vh }, scanError: true }) }
    image.src = url
  })
}

const COLLECTOR = `
window.__iconVerifyErrors = [];
window.addEventListener('error', e => { window.__iconVerifyErrors.push({ kind: 'error', text: String(e.message).slice(0, 300) }) });
window.addEventListener('unhandledrejection', e => { window.__iconVerifyErrors.push({ kind: 'rejection', text: String(e.reason).slice(0, 300) }) });
const origError = console.error.bind(console);
console.error = (...args) => { window.__iconVerifyErrors.push({ kind: 'console.error', text: args.map(a => String(a && a.message ? a.message : a)).join(' ').slice(0, 300) }); origError(...args) };
`

async function openSkillCenter(page) {
  await clickByText(page, ['技能', '技能中心', 'Skills', 'Skill Center'], { timeout: 10000 })
  await page.waitForTimeout(2500)
}

async function expandAllGroups(page) {
  // The view-all button is a toggle (it becomes view-less with the same attribute),
  // so each group key is clicked exactly once.
  const keys = await page.evaluate(() => [...document.querySelectorAll('[data-view-all]')].map(b => b.getAttribute('data-view-all')))
  for (const key of keys) await clickWithFallback(page, `[data-view-all="${key}"]`)
  await page.waitForTimeout(1200)
}

async function measureRows(page) {
  const names = await page.evaluate(() => [...document.querySelectorAll('li[data-skill-name]')].map(r => r.getAttribute('data-skill-name')))
  const rows = []
  for (const name of names) rows.push({ name, ...(await page.evaluate(SCAN_ROW, name)) })
  return rows
}

function formulaReport(rows) {
  const files = rows.filter(r => ['excel', 'word', 'pptx'].includes(r.name) && r.visible)
  if (files.length !== 3) throw new Error(`baseline file rows missing: ${files.map(f => f.name).join(',')}`)
  const W = files.reduce((s, f) => s + f.visible.w, 0) / 3
  const H = files.reduce((s, f) => s + f.visible.h, 0) / 3
  const checked = rows.filter(r => r.visible).map(r => ({
    name: r.name,
    w: Number(r.visible.w.toFixed(2)),
    h: Number(r.visible.h.toFixed(2)),
    withinW: r.visible.w <= W + TOL,
    withinH: r.visible.h <= H + TOL,
    touches: Math.abs(r.visible.w - W) <= TOL || Math.abs(r.visible.h - H) <= TOL,
  }))
  const bad = checked.filter(c => !(c.withinW && c.withinH && c.touches))
  return { baseline: { W: Number(W.toFixed(2)), H: Number(H.toFixed(2)) }, checked, bad }
}

async function setTheme(page, label) {
  await openMemorySettings(page)
  await clickByText(page, [label], { timeout: 8000 })
  await page.waitForTimeout(900)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(700)
}

test('installed rows visible-box table and grid shots', async ({ page, shot, assert }) => {
  // The persistent ego profile can serve a stale module bundle from HTTP cache;
  // disable it so the measured page is exactly this boot's artifacts.
  await page.cdp('Network.setCacheDisabled', { cacheDisabled: true })
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: COLLECTOR })
  await page.reload()
  await page.waitForTimeout(2500)
  // A kept home can carry a previous run's open overlay; clear it before navigating.
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  await openSkillCenter(page)
  await expandAllGroups(page)
  await assert.assertNoRedBanner(page)
  const rows = await measureRows(page)
  const report = formulaReport(rows)
  writeFileSync(join(EVID, `rows-${PHASE}.json`), JSON.stringify({ phase: PHASE, ...report, rows }, null, 2))
  console.log(JSON.stringify({ phase: PHASE, baseline: report.baseline, bad: report.bad, rowCount: rows.length }))
  await shot.set({ name: `icon-size-grid-${PHASE}-dark`, viewports: ['desktop'], fullPage: true })
  await setTheme(page, '浅色')
  await shot.set({ name: `icon-size-grid-${PHASE}-light`, viewports: ['desktop'], fullPage: true })
  await setTheme(page, '深色')
})

test('plaza rows visible-box table when rendered', async ({ page, shot }) => {
  await clickWithFallback(page, '[data-tab="plaza"]')
  let names = []
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await page.waitForTimeout(1000)
    names = await page.evaluate(() => [...document.querySelectorAll('[data-market-section] li[data-skill-name], [data-market-list] li[data-skill-name]')].map(r => r.getAttribute('data-skill-name')))
    if (names.length > 0) break
  }
  if (names.length === 0) {
    writeFileSync(join(EVID, `plaza-${PHASE}.json`), JSON.stringify({ phase: PHASE, rendered: false }))
    console.log(JSON.stringify({ phase: PHASE, plaza: 'not-rendered' }))
    return
  }
  const rows = []
  for (const name of names) rows.push({ name, ...(await page.evaluate(SCAN_ROW, name)) })
  writeFileSync(join(EVID, `plaza-${PHASE}.json`), JSON.stringify({ phase: PHASE, rendered: true, rows }, null, 2))
  await shot.set({ name: `icon-size-plaza-${PHASE}`, viewports: ['desktop'], fullPage: true })
  console.log(JSON.stringify({ phase: PHASE, plaza: rows.length }))
})

test('asset content bounds and console error sweep', async ({ page }) => {
  const assets = JSON.parse(readFileSync(join(EVID, `assets-${PHASE}.json`), 'utf8'))
  const bounds = []
  for (const asset of assets) bounds.push({ id: asset.id, ...(await page.evaluate(SCAN_ASSET, { svg: asset.svg, S: 4 })) })
  writeFileSync(join(EVID, `asset-bounds-${PHASE}.json`), JSON.stringify(bounds, null, 2))
  const errors = await page.evaluate(() => window.__iconVerifyErrors ?? [])
  writeFileSync(join(EVID, `console-${PHASE}.json`), JSON.stringify(errors, null, 2))
  const fatal = errors.filter(e => e.kind !== 'console.error')
  console.log(JSON.stringify({ phase: PHASE, assets: bounds.length, consoleErrors: errors.length, fatal }))
  if (fatal.length > 0) throw new Error(`uncaught page errors: ${JSON.stringify(fatal)}`)
})
