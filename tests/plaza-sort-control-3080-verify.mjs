// Ego acceptance on the running personal-edition carrier (3080 direct) for the
// plaza ordering control: the head is one desktop row (title + count + source
// chips + sort trigger, no refresh), the default order is cross-source installs
// descending, switching the ordering re-sorts and resets the pager while counts
// and badges stay global, and the 390px head keeps at most two rows. Evidence
// archives locally; nothing uploads.
const { test } = globalThis.__VERIFY_KIT__
const KIT = 'file://wsl.localhost/Ubuntu-24.04/root/projects/deepseek-harness-plus/scripts/deploy/verify-kit'
const { clickWithFallback, clickByText } = await import(`${KIT}/ego-page.mjs`)

/** Open the skill center via the left-nav 技能 entry (the personal-edition entry point). */
async function openSkillCenter(page) {
  await clickByText(page, ['技能', '技能中心', 'Skills', 'Skill Center'], { timeout: 10000 })
  await page.waitForTimeout(2500)
}

/** The served listing keyed by the host's dedupe identity (source+name), read in-page so the base URI matches the carrier. */
async function listingByName(page) {
  return page.evaluate(async () => {
    const response = await fetch(new URL('api/dsh-skill-center/market', document.baseURI))
    const listing = await response.json()
    return Object.fromEntries(listing.skills.map(skill => [skill.source + ':' + skill.name, skill]))
  })
}

/** The rendered first-page rows with their source, the host's dedupe identity. */
async function domRows(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-market-list] [data-market-card]')].map(row => ({ source: row.dataset.marketSource, name: row.dataset.marketCard })))
}

/** Head geometry: the three head blocks' rects plus the refresh probe. */
async function headGeometry(page) {
  return page.evaluate(() => {
    const head = document.querySelector('[data-market-head]')
    if (head === null) return null
    const rect = el => {
      const box = el.getBoundingClientRect()
      return { x: box.x, y: box.y, w: box.width, bottom: box.bottom }
    }
    const title = head.querySelector('h2')
    const chips = head.querySelector('[data-market-sources]')
    const sort = head.querySelector('[data-market-sort-trigger]')
    return {
      title: rect(title), chips: rect(chips), sort: rect(sort),
      refresh: head.querySelector('[aria-label="刷新"], [aria-label="Refresh"]') !== null,
      count: head.querySelector('h2 span')?.textContent ?? null,
      chipsText: chips.textContent,
    }
  })
}

/** One row means the three blocks' vertical spans overlap. */
const sameRow = geo => Math.max(geo.title.y, geo.chips.y, geo.sort.y) < Math.min(geo.title.bottom, geo.chips.bottom, geo.sort.bottom)

test('plaza head is one desktop row without refresh, default installs descending', async ({ page, shot, assert }) => {
  await openSkillCenter(page)
  await clickWithFallback(page, '[data-tab="plaza"]')
  await page.waitForTimeout(4000)
  const geo = await headGeometry(page)
  if (geo === null) throw new Error('market head missing')
  if (geo.refresh) throw new Error('the manual refresh button is still in the head')
  if (!sameRow(geo)) throw new Error('head blocks are not on one desktop row: ' + JSON.stringify(geo))
  if (!(geo.sort.x > geo.chips.x)) throw new Error('sort trigger is not right of the source chips')
  const byName = await listingByName(page)
  const rows = await domRows(page)
  const installs = rows.map(row => byName[row.source + ':' + row.name]?.installs)
  const seenMissing = installs.some(value => value === undefined)
  for (let index = 1; index < installs.length; index += 1) {
    const prev = installs[index - 1]
    const cur = installs[index]
    if (prev === undefined && cur !== undefined) throw new Error('a missing-installs row sorts before a dated row')
    if (prev !== undefined && cur !== undefined && cur > prev) throw new Error('installs order is not descending at row ' + String(index))
  }
  await assert.assertNoRedBanner(page)
  const shots = await shot.set({ name: 'plaza-sort-default' })
  console.log(JSON.stringify({ head: 'one-row', defaultOrder: 'installs-desc', missingLast: seenMissing, count: geo.count, shots }))
})

test('ordering switches re-sort, reset the pager, and keep counts global', async ({ page, shot }) => {
  const before = await headGeometry(page)
  const pager = await page.evaluate(() => document.querySelector('[data-pager-page="2"]') !== null)
  if (pager) {
    await clickWithFallback(page, '[data-pager-page="2"]')
    await page.waitForTimeout(1200)
  }
  await clickWithFallback(page, '[data-market-sort-trigger]')
  await clickByText(page, ['名称 A-Z', 'Name A-Z'], { timeout: 5000 })
  await page.waitForTimeout(1500)
  const byName = await listingByName(page)
  const rows = await domRows(page)
  for (let index = 1; index < rows.length; index += 1) {
    const a = byName[rows[index - 1].source + ':' + rows[index - 1].name]
    const b = byName[rows[index].source + ':' + rows[index].name]
    if ((a.displayName ?? a.name).localeCompare(b.displayName ?? b.name) > 0) throw new Error('name order is not A-Z at row ' + String(index))
  }
  const afterName = await headGeometry(page)
  if (afterName.count !== before.count || afterName.chipsText !== before.chipsText) throw new Error('head count or source chips changed with the ordering')
  const pageOne = await page.evaluate(() => document.querySelector('[data-pager-page="1"]')?.getAttribute('aria-current'))
  if (pager && pageOne !== 'page') throw new Error('the pager did not reset to page 1 on the ordering change')
  const nameShots = await shot.set({ name: 'plaza-sort-name' })
  await clickWithFallback(page, '[data-market-sort-trigger]')
  await clickByText(page, ['最近更新', 'Recently updated'], { timeout: 5000 })
  await page.waitForTimeout(1500)
  const updatedRows = await domRows(page)
  const stamps = updatedRows.map(row => byName[row.source + ':' + row.name]?.updatedAt)
  for (let index = 1; index < stamps.length; index += 1) {
    const prev = stamps[index - 1]
    const cur = stamps[index]
    if (prev === undefined && cur !== undefined) throw new Error('an undated row sorts before a dated row')
    if (prev !== undefined && cur !== undefined && Date.parse(cur) > Date.parse(prev)) throw new Error('updatedAt order is not descending at row ' + String(index))
  }
  const afterUpdated = await headGeometry(page)
  if (afterUpdated.count !== before.count || afterUpdated.chipsText !== before.chipsText) throw new Error('head count or source chips changed with the ordering')
  const shots = await shot.set({ name: 'plaza-sort-updated' })
  console.log(JSON.stringify({ nameOrder: 'a-z', updatedOrder: 'desc', pagerReset: pager ? pageOne : 'single-page', nameShots, shots }))
})

test('the 390px head keeps at most two rows and other tabs carry no sort control', async ({ page, shot }) => {
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await page.waitForTimeout(1200)
  const geo = await headGeometry(page)
  const rows = new Set([geo.title.y, geo.chips.y, geo.sort.y].map(y => Math.round(y / 4)))
  if (rows.size > 2) throw new Error('the mobile head spans more than two rows: ' + JSON.stringify(geo))
  const mobileShots = await shot.set({ name: 'plaza-sort-mobile', viewports: ['mobile'] })
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await page.waitForTimeout(800)
  for (const tab of ['builtin', 'personal']) {
    await clickWithFallback(page, `[data-tab="${tab}"]`)
    await page.waitForTimeout(1500)
    const present = await page.evaluate(() => document.querySelector('[data-market-sort-trigger]') !== null)
    if (present) throw new Error(`the ${tab} tab carries an ordering control`)
  }
  console.log(JSON.stringify({ mobileHeadRows: rows.size, otherTabs: 'no-sort', mobileShots }))
})