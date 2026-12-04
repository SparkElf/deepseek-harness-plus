/**
 * Bot management page market-parity measurements: the 880px column opens flush
 * after the sidebar, and the user's agents browse as flat rows (padding 8, no
 * border, translucent hover fill) with the reference column gap and type scale.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/BotPanel.module.css', import.meta.url)), 'utf8')

/** Declarations of one exact selector. */
function declarations(selector: string): Map<string, string> | undefined {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, ' ')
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

describe('BotPanel frame alignment', () => {
  it('centers the 880px column with symmetric side margins and an explicit width', () => {
    const frame = declarations('.frame')
    expect(frame?.get('max-width')).toBe('880px')
    expect(frame?.get('margin')).toBe('0 auto')
    expect(frame?.get('width')).toBe('min(880px, calc(100% - 64px))')
  })

  it('drops the side margin on narrow screens', () => {
    const narrow = css.slice(css.indexOf('@media (max-width: 860px)'))
    expect(narrow).toMatch(/\.frame\s*\{[^}]*margin: 0[^}]*width: 100%/u)
  })
})

describe('BotPanel flat row measurements', () => {
  it('uses the reference flat row: padding 8, no border, 12 radius, hover fill', () => {
    const card = declarations('.card')
    expect(card?.get('padding')).toBe('8px')
    expect(card?.get('border')).toBe('0')
    expect(card?.get('border-radius')).toBe('12px')
    expect(card?.get('background')).toBe('transparent')
    expect(card?.get('gap')).toBe('12px')
    expect(css).toMatch(/\.card:hover\s*\{[^}]*background: var\(--dsw-alias-interactive-bg-hover\)/u)
  })

  it('keeps the 16px column gap and the 15/600 name scale', () => {
    expect(declarations('.grid')?.get('column-gap')).toBe('16px')
    expect(declarations('.grid')?.get('grid-template-columns')).toBe('repeat(auto-fill, minmax(min(100%, 320px), 1fr))')
    expect(declarations('.cardName')?.get('font-size')).toBe('15px')
    expect(declarations('.cardName')?.get('font-weight')).toBe('600')
    expect(declarations('.cardSummary')?.get('white-space')).toBe('nowrap')
  })
})
