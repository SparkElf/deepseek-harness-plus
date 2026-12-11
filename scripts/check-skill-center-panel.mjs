/** Assert the Skill Center panel renders in a real browser instead of blanking on a runtime error.
 *
 * A plugin can pass tsc, its bundler, and the client i18n gate and still render nothing: a
 * component that resolves to `undefined` at runtime makes React throw error #130 ("element type is
 * invalid"), the slot entry unmounts, and the panel becomes an empty region. The failure is
 * invisible to every static check because the compile-time module is not the one the deployment
 * serves (see `scripts/check-browser-platform-module-exports.mjs`).
 *
 * Measured 2026-10-16: a skill-center build importing `IconSearchOutline16` blanked the panel on
 * deploy while every gate passed. The panel must therefore be opened once and judged on what it
 * renders. A crashed slot entry leaves a `[data-slot-error]`/`[data-factory-error]` crash face
 * (ui-renderer SlotErrorBoundary/FactoryErrorBoundary), so the crash check reads the DOM instead
 * of console events, which ego's page session hides from CDP.
 *
 * Stable anchors are the row's `data-skill-name`, the detail page's `data-skill-detail`, and the
 * shared document's `data-detail-document`; CSS-module class names are matched by substring only
 * where no data attribute exists (rowSummary, progressCount, the Input atom wrapper).
 *
 * Usage (carrier URL and launch token are parameters, never literals):
 *   node scripts/deploy/verify-kit/run-ego.mjs --task scripts/check-skill-center-panel.mjs \
 *     --url http://127.0.0.1:3080 --token <launch-token> [--upload --shot-branch skill-center-panel-assets]
 * Login, overlay acknowledgement, and screenshots ride the kit fixtures; `pnpm run
 * verify:skill-center-panel -- --url <url> --token <token>` is the packaged entry.
 */
const { test } = globalThis.__VERIFY_KIT__

/** In-page click on the first button whose trimmed text equals one candidate. */
async function clickButtonByText(page, candidates) {
  const clicked = await page.evaluate(texts => {
    const buttons = [...document.querySelectorAll('button, [role=button]')]
    for (const text of texts) {
      const button = buttons.find(el => (el.textContent || '').trim() === text)
      if (button) { button.click(); return text }
    }
    return null
  }, candidates)
  if (clicked === null) throw new Error(`skill-center-panel: no button with text among [${candidates.join('|')}]`)
  return clicked
}

test('skill center panel renders', async ({ page, flows, shot, assert }) => {
  await flows.navSkills(page)
  await page.waitForSelector('li[data-skill-name]', { timeout: 60000 })

  // The crash signature of an undefined component: the slot error boundary's crash face,
  // or a panel that renders no rows at all.
  const crashFaces = await page.evaluate(() => document.querySelectorAll('[data-slot-error], [data-factory-error]').length)
  if (crashFaces > 0) throw new Error(`skill-center-panel: ${String(crashFaces)} crashed slot/factory error face(s) present`)
  const cards = await page.evaluate(() => document.querySelectorAll('li[data-skill-name]').length)
  if (cards === 0) throw new Error('skill-center-panel: panel renders no skill rows (blank region)')

  // The index progress bar is hidden once every skill is indexed; any visible count must be
  // complete, because a partial one means the batch did not finish.
  const progress = await page.evaluate(() => [...document.querySelectorAll('[class*="progressCount"]')].map(el => (el.textContent || '').trim()))
  const partial = progress.filter(text => {
    const match = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(text)
    return match === null || Number(match[1]) < Number(match[2])
  })
  if (partial.length > 0) throw new Error(`skill-center-panel: incomplete translation batch: ${JSON.stringify(partial)}`)

  const searchSelector = 'input[placeholder*="Search skills"], input[placeholder*="搜索技能"]'
  const searchCount = await page.evaluate(sel => document.querySelectorAll(sel).length, searchSelector)
  if (searchCount !== 1) throw new Error(`skill-center-panel: search box matched ${String(searchCount)} elements (expected exactly 1)`)

  // The shared Input atom wraps the native input beside a leading icon; a locally styled
  // control would satisfy "a search box exists" while skipping the atom.
  const atom = await page.evaluate(sel => {
    const wrap = document.querySelector(sel).parentElement
    const icon = wrap === null ? null : wrap.firstElementChild
    return { children: wrap === null ? -1 : wrap.children.length,
             icon: icon !== null && icon.querySelector !== null && icon.querySelector('svg') !== null }
  }, searchSelector)
  if (atom.children !== 2 || !atom.icon) throw new Error(`skill-center-panel: search box is not the shared Input atom: ${JSON.stringify(atom)}`)

  // The focus ring is the brand colour: searchField draws it as a 1px box-shadow on focus,
  // while the inner Input atom is borderless by design. The brand token is declared on an
  // ancestor rather than :root, so walk up for it.
  await page.focus(searchSelector)
  await page.waitForTimeout(300)
  const ring = await page.evaluate(sel => {
    const element = document.querySelector(sel)
    const field = element.parentElement.parentElement
    let node = element
    let brand = ''
    while (node !== null && brand === '') {
      brand = getComputedStyle(node).getPropertyValue('--dsw-alias-state-business-primary').trim()
      node = node.parentElement
    }
    const probe = document.createElement('span')
    probe.style.color = brand === '' ? 'inherit' : brand
    document.body.appendChild(probe)
    const resolved = getComputedStyle(probe).color
    probe.remove()
    return { shadow: getComputedStyle(field).boxShadow, resolved }
  }, searchSelector)
  if (ring.resolved === '' || !ring.shadow.includes(ring.resolved)) throw new Error(`skill-center-panel: focus ring is not the brand colour: ${JSON.stringify(ring)}`)
  await page.evaluate(() => document.activeElement.blur())

  // Search narrows the list and clearing it restores the full count.
  await page.fill(searchSelector, 'genui')
  await page.waitForTimeout(1200)
  const filtered = await page.evaluate(() => document.querySelectorAll('li[data-skill-name]').length)
  await page.fill(searchSelector, '')
  await page.waitForTimeout(800)
  const restored = await page.evaluate(() => document.querySelectorAll('li[data-skill-name]').length)
  if (!(filtered > 0 && filtered < cards && restored === cards)) {
    throw new Error(`skill-center-panel: search did not narrow and restore (filtered=${String(filtered)} restored=${String(restored)} total=${String(cards)})`)
  }

  // One line of copy per row: the summary, without a second description paragraph.
  const summaries = await page.evaluate(() => {
    const list = [...document.querySelectorAll('li[data-skill-name]')]
    return { total: list.length,
             one: list.filter(row => row.querySelectorAll('[class*="rowSummary"]').length === 1).length }
  })
  if (!(summaries.total > 0 && summaries.one === summaries.total)) {
    throw new Error(`skill-center-panel: rows do not carry exactly one line of copy: ${JSON.stringify(summaries)}`)
  }

  await assert.assertNoRedBanner(page)

  // The detail page serves the skill's own SKILL.md body, frontmatter stripped. The row's main
  // button opens it; the shared DetailDocument renders the body under data-detail-document.
  await page.evaluate(() => document.querySelector('li[data-skill-name] [class*="rowMain"]').click())
  // The ready document renders a role=region inside data-detail-document; the skeleton does not.
  await page.waitForSelector('[data-skill-detail] [data-detail-document] [role=region]', { timeout: 30000 })
  const body = await page.evaluate(() => {
    const doc = document.querySelector('[data-skill-detail] [data-detail-document]')
    const text = doc.innerText
    return { chars: text.length, frontmatter: /^\s*---/.test(text) }
  })
  if (!(body.chars > 200 && !body.frontmatter)) throw new Error(`skill-center-panel: detail body invalid: ${JSON.stringify(body)}`)
  const detailShots = await shot.set({ name: 'skill-center-detail' })
  await clickButtonByText(page, ['Back', '返回'])
  await page.waitForSelector('li[data-skill-name]', { timeout: 30000 })

  const panelShots = await shot.set({ name: 'skill-center-panel' })
  console.log(JSON.stringify({ cards, filtered, restored, summaries, ring, body, shots: [...detailShots, ...panelShots] }, null, 1))
})