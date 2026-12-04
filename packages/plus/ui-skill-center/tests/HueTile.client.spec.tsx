// @vitest-environment jsdom
/**
 * The hue tile paints a hue gradient with a white stroke glyph, names itself for
 * assistive tech when given a label, and is decorative otherwise.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { HueTile } from '../src/client/HueTile.tsx'

afterEach(() => { cleanup() })

describe('HueTile', () => {
  it('is decorative without a label and named with one', () => {
    const { container, rerender } = render(<HueTile hue={222} glyph="M4 4h16v16H4Z" size={40} />)
    const svg = container.querySelector('svg') as SVGElement
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('width')).toBe('40')
    expect(svg.querySelector('path[stroke="#fff"]')).not.toBeNull()
    rerender(<HueTile hue={222} glyph="M4 4h16v16H4Z" size={40} label="编程" />)
    const named = container.querySelector('svg') as SVGElement
    expect(named.getAttribute('role')).toBe('img')
    expect(named.getAttribute('aria-label')).toBe('编程')
  })

  it('encodes the hue and saturation into the gradient stops', () => {
    const { container } = render(<HueTile hue={215} sat={12} glyph="M4 4h16v16H4Z" size={28} />)
    const stops = [...container.querySelectorAll('stop')].map(stop => stop.getAttribute('stop-color'))
    expect(stops[0]).toBe('hsl(215 12% 64%)')
    expect(stops[1]).toBe('hsl(215 6% 46%)')
  })
})
