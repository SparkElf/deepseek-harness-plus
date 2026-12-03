// @vitest-environment jsdom
/**
 * The per-skill avatar seed: stable per name, spread over the shape set and
 * the palette, and rendered as a dark tile with the colored shape and eyes.
 */
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { AVATAR_PALETTE, AVATAR_SHAPES, skillAvatarSeed } from '../src/client/skillAvatar.ts'
import { SkillAvatar } from '../src/client/SkillAvatar.tsx'

const NAMES = [
  'skill-creator', 'self-improvement', 'coding-agent', 'python-pro', 'find-skills',
  'brainstorming', 'cloudflare-workers', 'cloudflare-workflows', 'cloudflare-queues',
  'cloudflare-kv', 'word', 'excel', 'pptx', 'genui', 'knowledge-base', 'memory',
]

describe('skillAvatarSeed', () => {
  it('resolves the same mark for the same name', () => {
    expect(skillAvatarSeed('word')).toEqual(skillAvatarSeed('word'))
  })

  it('stays inside the shape set and the palette', () => {
    for (const name of NAMES) {
      const seed = skillAvatarSeed(name)
      expect(seed.shape).toBeGreaterThanOrEqual(0)
      expect(seed.shape).toBeLessThan(AVATAR_SHAPES.length)
      expect(seed.color).toBeGreaterThanOrEqual(0)
      expect(seed.color).toBeLessThan(AVATAR_PALETTE.length)
    }
  })

  it('spreads a real skill list over most shapes and colors', () => {
    const seeds = NAMES.map(name => skillAvatarSeed(name))
    expect(new Set(seeds.map(seed => seed.shape)).size).toBeGreaterThanOrEqual(6)
    expect(new Set(seeds.map(seed => seed.color)).size).toBeGreaterThanOrEqual(6)
  })
})

describe('SkillAvatar', () => {
  it('draws the seeded shape and color on a dark tile with an eye pair', () => {
    const { container } = render(<SkillAvatar seed="word" size={40} />)
    const svg = container.querySelector('svg') as SVGSVGElement
    const seed = skillAvatarSeed('word')
    expect(svg.getAttribute('data-avatar-shape')).toBe(String(seed.shape))
    expect(svg.getAttribute('data-avatar-color')).toBe(AVATAR_PALETTE[seed.color])
    expect(svg.querySelectorAll('circle').length).toBe(4)
    expect(svg.querySelector('rect')?.getAttribute('rx')).toBe('6')
  })

  it('labels the mark when an accessible name is given', () => {
    const { container } = render(<SkillAvatar seed="word" size={40} label="Word" />)
    expect(container.querySelector('svg')?.getAttribute('aria-label')).toBe('Word')
  })
})
