/**
 * Subagent catalog avatar activity contract, asserted against the CSS text on
 * disk: a populated avatar seat keeps the shared bottom-right badge for every
 * live state, and ongoing activity spins a small ring inside that badge rather
 * than wrapping the whole avatar, matching the sidebar session row.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/SubagentCatalog.module.css', import.meta.url)), 'utf8')

/**
 * Declarations of one selector rule, keyed by property with whitespace collapsed.
 * @param source - CSS text to read.
 * @param selector - one exact selector, including a leading dot for local classes.
 * @returns the rule's declarations, or undefined when no such rule exists.
 */
function declarationsFrom(source: string, selector: string): Map<string, string> | undefined {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, ' ')
  const found = new Map<string, string>()
  for (const [, selectorList = '', body = ''] of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectorList.split(',').map(value => value.trim()).includes(selector)) continue
    for (const part of body.split(';')) {
      const colon = part.indexOf(':')
      if (colon === -1) continue
      found.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim().replace(/\s+/g, ' '))
    }
  }
  return found.size === 0 ? undefined : found
}

describe('SubagentCatalog.module.css avatar activity', () => {
  const seat = ".rowActivitySlot:has([data-slot='subagent.catalog.row.avatar'] [data-slot-item]:not(:empty))"
  const ongoing = `${seat} .rowStatus[data-status='ongoing']`
  const [ordinary = '', reduced = ''] = css.split('@media (prefers-reduced-motion: reduce)')

  it('keeps the shared bottom-right badge and spins a small corner ring for ongoing activity', () => {
    const badge = declarationsFrom(ordinary, `${seat} .rowStatus`)
    expect(badge?.get('width')).toBe('9px')
    expect(badge?.get('right')).toBe('-2px')
    expect(badge?.get('bottom')).toBe('-1px')
    expect(declarationsFrom(ordinary, ongoing)).toBeUndefined()
    const ring = declarationsFrom(ordinary, `${ongoing}::after`)
    expect(ring?.get('width')).toBe('7px')
    expect(ring?.get('height')).toBe('7px')
    expect(ring?.get('border-radius')).toBe('50%')
    expect(ring?.get('border-top-color')).toBe('transparent')
    expect(ring?.get('animation')).toContain('catalogAvatarRingSpin')
    expect(declarationsFrom(ordinary, `${ongoing} svg[data-state='ongoing']`)?.get('display')).toBe('none')
  })

  it('settles the ring into a solid ongoing dot under reduced motion', () => {
    const still = declarationsFrom(reduced, `${ongoing}::after`)
    expect(still?.get('animation')).toBe('none')
    expect(still?.get('background')).toBe('var(--dsw-static-deepseek-450)')
  })
})
