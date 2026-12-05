// @vitest-environment jsdom
/**
 * Bot avatar render: the seeded mark carries the catalog shape and color, and
 * the accessible name switches the SVG between decorative and labelled.
 */
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { BotAvatar } from '../src/client/BotAvatar.tsx'
import { avatarDef } from '../src/client/avatars.ts'

describe('BotAvatar', () => {
  it('draws the catalog shape and color decoratively by default', () => {
    const { container } = render(<BotAvatar avatar="spark" size={40} />)
    const svg = container.querySelector('svg') as SVGSVGElement
    const def = avatarDef('spark')
    expect(svg.getAttribute('data-avatar-shape')).toBe(String(def.shape))
    expect(svg.getAttribute('data-avatar-color')).toBe(def.color)
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('role')).toBeNull()
  })

  it('labels the mark when an accessible name is given', () => {
    const { container } = render(<BotAvatar avatar="spark" size={40} label="火花" />)
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.getAttribute('aria-label')).toBe('火花')
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.getAttribute('aria-hidden')).toBeNull()
  })
})
