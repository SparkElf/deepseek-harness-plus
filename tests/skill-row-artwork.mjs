// Skill-row package-artwork acceptance on the isolated :3091 carrier (plus profile, kept home).
// Kit globals come from the generated run-ego entry; helpers are the kit's own.
// Bundled rows with a declared package icon render the served artwork; a package
// without one keeps the semantic glyph; both themes and the plaza tab are captured.
import { clickByText, clickWithFallback } from '../scripts/deploy/verify-kit/ego-page.mjs'
import { openMemorySettings } from '../scripts/deploy/verify-kit/flows.mjs'
const { test } = globalThis.__VERIFY_KIT__

/** Bundled skills whose installed packages declare icon.svg (dolphin / radar / chart). */
const ARTWORK_SKILLS = ['dolphinscheduler-ops', 'proactive-agent', 'data-insight-analysis']

async function openSkillCenter(page) {
  await clickByText(page, ['技能', '技能中心', 'Skills', 'Skill Center'], { timeout: 10000 })
  await page.waitForTimeout(2500)
}

async function rowIconState(page, name) {
  return page.evaluate(skill => {
    const row = document.querySelector(`li[data-skill-name="${skill}"]`)
    if (row === null) return { present: false }
    const img = row.querySelector('[data-skill-artwork="package"] img')
    const svg = row.querySelector('[data-skill-file-icon] svg')
    return {
      present: true,
      artwork: img !== null,
      src: img === null ? null : String(img.getAttribute('src')).slice(0, 24),
      semantic: svg !== null,
    }
  }, name)
}

async function assertArtworkRows(page) {
  for (const name of ARTWORK_SKILLS) {
    const state = await rowIconState(page, name)
    if (!state.present) throw new Error(`bundled row missing: ${name}`)
    if (!state.artwork || !String(state.src).startsWith('data:image/')) {
      throw new Error(`${name} did not render the served package artwork: ${JSON.stringify(state)}`)
    }
  }
  // A bundled row whose package declares no icon must keep the semantic glyph.
  const rows = await page.evaluate(() => [...document.querySelectorAll('li[data-skill-name]')].map(row => ({
    name: row.getAttribute('data-skill-name'),
    artwork: row.querySelector('[data-skill-artwork="package"] img') !== null,
    semantic: row.querySelector('[data-skill-file-icon] svg') !== null,
  })))
  console.log(JSON.stringify({ rows }))
  const fallback = rows.find(row => !row.artwork)
  if (fallback === undefined) {
    // Every installed skill package on this carrier declares an icon; the no-icon
    // fallback is then evidenced by the plaza's remote rows and the unit specs.
    console.log(JSON.stringify({ fallback: 'none-on-carrier' }))
    return null
  }
  if (!fallback.semantic) throw new Error(`${fallback.name} lost the semantic glyph: ${JSON.stringify(fallback)}`)
  return fallback.name
}

/** Switch the palette through the settings appearance row, the real user path. */
async function setThemePreference(page, label) {
  await openMemorySettings(page)
  await clickByText(page, [label], { timeout: 8000 })
  await page.waitForTimeout(900)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(700)
  const stillOpen = await page.evaluate(() => Boolean(document.querySelector('[data-shortcut-modal="settings"]')))
  if (stillOpen) throw new Error('settings modal did not close after the theme switch')
}

const bodyBackground = page => page.evaluate(() => getComputedStyle(document.body).backgroundColor)

/** Parse an rgb()/rgba() background into a 0-255 luminance proxy. */
function luminance(color) {
  const parts = String(color).match(/[\d.]+/gu)?.map(Number) ?? []
  if (parts.length < 3) return Number.NaN
  return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]
}

test('builtin rows prefer package artwork in the light theme', async ({ page, shot, assert }) => {
  await openSkillCenter(page)
  await clickWithFallback(page, '[data-view-all="bundled"]')
  await page.waitForTimeout(1000)
  await setThemePreference(page, '浅色')
  const fallback = await assertArtworkRows(page)
  const background = await bodyBackground(page)
  if (!(luminance(background) > 160)) throw new Error(`expected a light ground, got ${background}`)
  await assert.assertNoRedBanner(page)
  const shots = await shot.set({ name: 'skills-builtin-light', viewports: ['desktop'] })
  console.log(JSON.stringify({ light: 'ok', background, fallback, shots }))
})

test('dark theme keeps the artwork priority and the semantic fallback', async ({ page, shot, assert }) => {
  await setThemePreference(page, '深色')
  const background = await bodyBackground(page)
  if (!(luminance(background) < 90)) throw new Error(`expected a dark ground, got ${background}`)
  const fallback = await assertArtworkRows(page)
  await assert.assertNoRedBanner(page)
  const shots = await shot.set({ name: 'skills-builtin-dark', viewports: ['desktop'] })
  console.log(JSON.stringify({ dark: 'ok', background, fallback, shots }))
})

test('plaza rows share the icon component and its fallback', async ({ page, shot }) => {
  await clickWithFallback(page, '[data-tab="plaza"]')
  // The merged listing reads remote sources; poll until rows or explicit source status rows answer.
  let state = { present: false }
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await page.waitForTimeout(1000)
    state = await page.evaluate(() => {
      const section = document.querySelector('[data-market-section]')
      if (section === null) return { present: false }
      const listRows = section.querySelectorAll('[data-market-list] [data-skill-file-icon] svg').length
      const statusRows = section.querySelectorAll('[data-market-source-rows] [data-skill-file-icon] svg').length
      const artwork = section.querySelectorAll('[data-skill-artwork="package"]').length
      return { present: true, listRows, statusRows, artwork }
    })
    if (state.present && state.listRows + state.statusRows > 0) break
  }
  if (!state.present) throw new Error('market section missing from plaza tab')
  if (state.listRows + state.statusRows === 0) {
    await shot.set({ name: 'skills-plaza-unloaded', viewports: ['desktop'] })
    throw new Error(`no semantic icon rows in plaza after 20s (remote sources unreachable?): ${JSON.stringify(state)}`)
  }
  const darkShots = await shot.set({ name: 'skills-plaza-dark', viewports: ['desktop'] })
  await setThemePreference(page, '浅色')
  const lightShots = await shot.set({ name: 'skills-plaza-light', viewports: ['desktop'] })
  console.log(JSON.stringify({ plaza: 'ok', state, darkShots, lightShots }))
})
