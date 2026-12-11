import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../src/client/guide-uniform.module.css', import.meta.url), 'utf8')
const selectors = css.replace(/\/\*[\s\S]*?\*\//g, '')

describe('guide-uniform yields to the better-sidebar start-page takeover', () => {
  it('scopes every guide selector away from the takeover root', () => {
    const bare = /\[data-sidebar-right-guide\](?!:not\(\[data-dsh-guide-grid\]\))/g
    expect(selectors.match(bare)).toBeNull()
  })

  it('keeps the scoped ancestor on the entry aspect-ratio rule', () => {
    expect(selectors).toContain(
      '[data-sidebar-right-guide]:not([data-dsh-guide-grid]) [data-sidebar-right-guide-entry] {',
    )
    expect(selectors).toContain('aspect-ratio: 1 / 1 !important;')
  })

  it('scopes the narrow-viewport media query with the same yield', () => {
    expect(selectors).toContain(
      '@media (max-width: 640px) {\n  [data-sidebar-right-guide]:not([data-dsh-guide-grid]) {',
    )
  })

  it('leaves the host slot outlet and order-dialog rules untouched', () => {
    expect(selectors).toContain('[data-slot="sidebar.right.tab.guide.entry"] {')
    expect(selectors).toContain('[role="dialog"]:has([class*="_orderList"]) {')
  })
})