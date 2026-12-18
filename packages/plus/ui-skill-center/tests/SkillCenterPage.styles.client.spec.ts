/**
 * Skill Center grid layout contract.
 *
 * The overlap bug was CSS-only: a `grid-auto-rows: 1fr` track plus a `height: 100%`
 * card compressed rows inside a height-limited page, so card content painted over
 * the next row. These assertions keep the row track content-sized and keep the
 * equal-height/bottom-aligned behaviour that a row of cards needs.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/SkillCenterPage.module.css', import.meta.url)), 'utf8')
const cardGridCss = readFileSync(fileURLToPath(new URL('../../../client/ui-primitives/src/client/CardGrid.module.css', import.meta.url)), 'utf8')
const cardRowCss = readFileSync(fileURLToPath(new URL('../../../client/ui-primitives/src/client/CardRow.module.css', import.meta.url)), 'utf8')

/** Declarations of one exact selector in one stylesheet. */
function declarationsIn(source: string, selector: string): Map<string, string> | undefined {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, ' ')
  for (const [, selectorList = '', body = ''] of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectorList.split(',').map(value => value.trim()).includes(selector)) continue
    const found = new Map<string, string>()
    for (const part of body.split(';')) {
      const colon = part.indexOf(':')
      if (colon === -1) continue
      found.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim().replace(/\s+/g, ' '))
    }
    return found
  }
  return undefined
}

/** Declarations of one exact selector in the skill center stylesheet. */
function declarations(selector: string): Map<string, string> | undefined {
  return declarationsIn(css, selector)
}

describe('SkillCenterPage grid layout', () => {
  it('lets rows grow to the tallest card instead of compressing them to a fraction', () => {
    const cards = declarationsIn(cardGridCss, '.cards')
    expect(cards).toBeDefined()
    expect(cards?.get('grid-auto-rows')).toBeUndefined()
    expect(cards?.get('align-content')).toBe('start')
    expect(cards?.get('align-items')).toBe('stretch')
    expect(cardGridCss).not.toMatch(/grid-auto-rows\s*:\s*(?:1fr|\d+px)/u)
  })

  it('does not pin a row to a percentage of a grid track that is still being sized', () => {
    const row = declarationsIn(cardRowCss, '.row')
    expect(row?.get('height')).toBeUndefined()
    expect(row?.get('max-height')).toBeUndefined()
    expect(row?.get('display')).toBe('flex')
    expect(row?.get('min-height')).toBe('0')
  })

  it('keeps rows equal-height within a grid row and the controls on one edge', () => {
    expect(declarationsIn(cardGridCss, '.cards')?.get('align-items')).toBe('stretch')
    expect(declarationsIn(cardRowCss, '.rowEnd')?.get('flex')).toBe('none')
    expect(declarationsIn(cardRowCss, '.row')?.get('min-height')).toBe('0')
  })
})

describe('SkillCenterPage market row measurements', () => {
  it('uses the reference flat row: gap, padding, radius, and translucent hover fill', () => {
    const row = declarationsIn(cardRowCss, '.row')
    expect(row?.get('gap')).toBe('12px')
    expect(row?.get('padding')).toBe('8px')
    expect(row?.get('border-radius')).toBe('12px')
    expect(row?.get('background')).toBe('transparent')
    expect(row?.get('border')).toBe('0')
    expect(cardRowCss).toMatch(/\.row:hover\s*\{[^}]*background: var\(--dsw-alias-interactive-bg-hover\)/u)
    // Keyboard and touch get the fill without a hover pointer.
    expect(cardRowCss).toMatch(/\.row:focus-within\s*\{[^}]*background: var\(--dsw-alias-interactive-bg-hover\)/u)
    expect(cardRowCss).toMatch(/@media \(hover: none\)[\s\S]*?\.row:active/u)
  })

  it('fills the column with readable rows and no fixed fraction track', () => {
    const cards = declarationsIn(cardGridCss, '.cards')
    expect(cards?.get('grid-template-columns')).toBe('repeat(auto-fill, minmax(min(100%, 320px), 1fr))')
    expect(cards?.get('column-gap')).toBe('16px')
    expect(cards?.get('row-gap')).toBe('4px')
  })

  it('matches the Plugins page frame, group divider, and type scale', () => {
    expect(declarations('.pageContent')?.get('max-width')).toBe('960px')
    expect(declarations('.pageContent')?.get('padding')).toBe('0')
    expect(declarations('.pageContent')?.get('margin')).toBe('0 auto')
    expect(declarations('.page')?.get('padding')).toBe('0 clamp(24px, 4vw, 48px) 48px')
    expect(declarations('.pageHead')?.get('padding-top')).toBe('28px')
    expect(declarations('.pageHead')?.get('margin-bottom')).toBe('32px')
    expect(declarations('.detailPage')?.get('padding-top')).toBe('28px')
    expect(declarations('.group + .group')?.get('border-top')).toBe('0.5px solid var(--dsw-alias-border-l1)')
    expect(declarations('.group + .group')?.get('padding-top')).toBe('20px')
    expect(declarations('.groupTitle')?.get('font-size')).toBe('15px')
    expect(declarations('.groupTitle')?.get('font-weight')).toBe('600')
    expect(declarationsIn(cardRowCss, '.rowTitle')?.get('font-size')).toBe('15px')
    expect(declarationsIn(cardRowCss, '.rowSummary')?.get('font-size')).toBe('13px')
    expect(declarationsIn(cardRowCss, '.rowSummary')?.get('white-space')).toBe('nowrap')
    expect(declarations('.viewAll')?.get('margin-inline-start')).toBe('auto')
  })
})

describe('SkillCenterPage narrow-screen framework', () => {
  it('narrows the inline inset to 20px at ≤767px like the Plugins page', () => {
    expect(css).toMatch(/@media \(max-width: 767px\)\s*\{\s*\.page\s*\{[^}]*padding-inline: 20px/u)
  })

  it('stacks the detail sidebar under the reading column on narrow screens', () => {
    const narrow = css.slice(css.indexOf('@media (max-width: 860px)'))
    expect(narrow).toMatch(/\.detailColumns\s*\{[^}]*grid-template-columns: 1fr/u)
  })

  it('collapses to one column and moves the tab strip to a fixed bottom bar at ≤860px', () => {
    expect(css).toMatch(/@media \(max-width: 860px\)/u)
    const narrow = css.slice(css.indexOf('@media (max-width: 860px)'))
    expect(cardGridCss).toMatch(/@media \(max-width: 860px\)[\s\S]*?\.cards\s*\{[^}]*grid-template-columns: 1fr/u)
    expect(narrow).toMatch(/\.tabs\s*\{[^}]*position: fixed/u)
    expect(narrow).toMatch(/\.tabs\s*\{[^}]*env\(safe-area-inset-bottom\)/u)
    expect(narrow).toMatch(/\.page\s*\{[^}]*env\(safe-area-inset-bottom\)/u)
  })

  it('folds the category filter into a burger drawer and grows touch targets to 44px', () => {
    const narrow = css.slice(css.indexOf('@media (max-width: 860px)'))
    expect(narrow).toMatch(/\.burger\s*\{[^}]*display: inline-flex/u)
    expect(narrow).toMatch(/\.filterPanel\s*\{[^}]*position: fixed/u)
    expect(narrow).toMatch(/\.iconButton\s*\{[^}]*width: 44px[^}]*height: 44px/u)
  })
})

describe('SkillCenterPage tab and search measurements', () => {
  it('splits the detail into a reading column and a 320px action sidebar', () => {
    const columns = declarations('.detailColumns')
    expect(columns?.get('grid-template-columns')).toBe('minmax(0, 1fr) 320px')
    expect(columns?.get('gap')).toBe('32px')
    expect(declarations('.detailSide')?.get('gap')).toBe('24px')
  })

  it('matches the automation task page pill', () => {
    const tab = declarations('.tab')
    expect(tab?.get('height')).toBe('28px')
    expect(tab?.get('padding')).toBe('0 10px')
    expect(tab?.get('border-radius')).toBe('14px')
    expect(tab?.get('color')).toBe('var(--dsw-alias-label-tertiary)')
    const active = declarations('.tabActive')
    expect(active?.get('background')).toBe('var(--dsw-alias-interactive-bg-hover)')
    expect(active?.get('color')).toBe('var(--dsw-alias-label-primary)')
    expect(declarations('.tab:focus-visible')?.get('outline')).toContain('2px solid')
  })

  it('matches the automation task page search box', () => {
    const search = declarations('.searchField')
    expect(search?.get('height')).toBe('40px')
    expect(search?.get('border')).toBe('0')
    expect(search?.get('border-radius')).toBe('10px')
    expect(search?.get('background')).toBe('var(--dsw-alias-bg-layer-2)')
    expect(declarations('.searchField:focus-within')?.get('box-shadow')).toBe('0 0 0 1px var(--dsw-alias-state-business-primary)')
    expect(declarations('.searchField input::placeholder')?.get('color')).toBe('var(--dsw-alias-label-caption)')
  })
})

describe('publish dialog frame', () => {
  it('caps the desktop dialog and gives the body the only scrollport', () => {
    const dialog = declarations('.publishDialog.publishDialog')
    expect(dialog?.get('width')).toBe('min(720px, calc(100vw - 32px))')
    expect(dialog?.get('max-height')).toBe('min(82vh, 760px)')
    const body = declarations('.dialogBody')
    expect(body?.get('flex')).toBe('1')
    expect(body?.get('min-height')).toBe('0')
    expect(body?.get('overflow-y')).toBe('auto')
    expect(declarations('.dialogHeader')?.get('flex')).toBe('none')
    expect(declarations('.dialogFooter')?.get('flex')).toBe('none')
  })

  it('inherits an explicit color scheme through the portal and styles native options', () => {
    expect(css).toMatch(/:global\(body\[data-ds-dark-theme\]\) \.dialog \{\s*color-scheme: dark;/u)
    expect(css).toMatch(
      /\.input option \{[^}]*background-color: var\(--dsw-alias-bg-layer-2\);[^}]*color: var\(--dsw-alias-label-primary\);/u,
    )
    expect(css).toMatch(/\.input option:disabled \{[^}]*color: var\(--dsw-alias-label-caption\);/u)
    expect(declarations('.input:focus-visible')?.get('outline')).toContain('2px solid')
  })
})

describe('SkillDetail viewport-fixed regions at every width', () => {
  it('locks the detail page and bounds both regions to the panel height', () => {
    expect(declarations('.pageDetail')?.get('overflow')).toBe('hidden')
    expect(css).toMatch(/\.pageDetail \.safeArea,\s*\.pageDetail \.pageContent\s*\{[^}]*flex: 1[^}]*min-height: 0/u)
    expect(css).toMatch(/\.detailPage\s*\{[^}]*flex: 1[^}]*min-height: 0/u)
    const columns = declarations('.detailColumns')
    expect(columns?.get('grid-template-rows')).toBe('minmax(0, 1fr)')
    expect(columns?.get('align-items')).toBe('stretch')
    expect(columns?.get('flex')).toBe('1')
    expect(css).toMatch(/\.detailSide\s*\{[^}]*min-height: 0[^}]*overflow-y: auto/u)
  })

  it('gives the file tree its own scrollport instead of stretching the page', () => {
    const scroll = declarations('.treeScroll')
    expect(scroll?.get('overflow-y')).toBe('auto')
    expect(scroll?.get('flex')).toBe('1')
    expect(scroll?.get('min-height')).toBe('0')
    expect(scroll?.get('max-height')).toBeUndefined()
    expect(declarations('.sideTreeCard')?.get('flex')).toBe('1')
    expect(declarations('.sideTreeCard')?.get('min-height')).toBe('160px')
  })

  it('lets the document and raw-text previews fill the reading region with one scrollport', () => {
    expect(css).toMatch(/\.previewCard\s*\{[^}]*display: flex[^}]*flex: 1[^}]*min-height: 0/u)
    expect(css).toMatch(/\.previewBody\s*\{[^}]*display: flex[^}]*flex: 1[^}]*min-height: 0/u)
    expect(css).toMatch(/\.previewBody \[data-detail-document\] > \[role='region'\]\s*\{[^}]*flex: 1[^}]*max-height: none/u)
    expect(css).toMatch(/\.previewBody \.bodyPre\s*\{[^}]*flex: 1[^}]*max-height: none/u)
  })

  it('stacks narrow screens into two bounded rows that each scroll inside themselves', () => {
    const narrow = css.slice(css.indexOf('@media (max-width: 860px)'))
    expect(narrow).toMatch(/\.detailColumns\s*\{[^}]*grid-template-columns: 1fr[^}]*grid-template-rows: minmax\(0, 1fr\) minmax\(0, 1fr\)/u)
    // The page lock applies at every width: no min-width media query gates it.
    expect(css).not.toMatch(/@media \(min-width: 861px\)/u)
  })
})

describe('market head narrow grid', () => {
  it('keeps the two-row head grid outranking the base flex rule', () => {
    const narrow = css.slice(css.indexOf('@media (max-width: 860px)'))
    // The double class beats the later .marketHead flex declaration at equal
    // specificity; a single-class grid rule here would lose to it.
    expect(narrow).toMatch(/\.marketHead\.marketHeadGrid\s*\{[^}]*display: grid[^}]*grid-template-areas: 'title sort' 'sources sources'/u)
    expect(declarations('.marketHeadGrid')).toBeUndefined()
    expect(declarations('.marketHead')?.get('display')).toBe('flex')
  })
})
