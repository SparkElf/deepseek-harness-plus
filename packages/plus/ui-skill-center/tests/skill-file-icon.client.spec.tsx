// @vitest-environment jsdom
/**
 * Skill semantic icon: name tokens and category resolve the file kind, document
 * kinds delegate to the shared file artwork, and functional kinds stroke a white
 * glyph over the dark hairline tile instead of a creature avatar.
 */
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { SkillFileIcon, skillFileKind } from '../src/client/SkillFileIcon.tsx'

describe('skillFileKind', () => {
  it('maps name tokens to document kinds before the category', () => {
    expect(skillFileKind('excel', 'general')).toBe('excel')
    expect(skillFileKind('officecli-xlsx', 'ai')).toBe('excel')
    expect(skillFileKind('pdf', 'writing')).toBe('pdf')
    expect(skillFileKind('data-dashboard', 'data')).toBe('chart')
    expect(skillFileKind('pptx', 'design')).toBe('ppt')
    expect(skillFileKind('morph-ppt', 'design')).toBe('ppt')
    expect(skillFileKind('cloudflare-workers', 'devops')).toBe('cloud')
  })

  it('falls back to the category and then to the Markdown document', () => {
    expect(skillFileKind('academic-paper', 'writing')).toBe('markdown')
    expect(skillFileKind('code-review', 'coding')).toBe('code')
    expect(skillFileKind('wsl-disk-reclaim', 'devops')).toBe('cloud')
    expect(skillFileKind('knowledge-base', 'search')).toBe('search')
    expect(skillFileKind('credential-guard', 'security')).toBe('shield')
    expect(skillFileKind('design-taste-frontend', 'design')).toBe('design')
    expect(skillFileKind('browser-cdp-automation', 'browser')).toBe('html')
    expect(skillFileKind('stacked-prs', 'git')).toBe('git')
    expect(skillFileKind('memory', 'ai')).toBe('markdown')
    expect(skillFileKind('unknown-skill', 'general')).toBe('markdown')
  })
})

describe('SkillFileIcon', () => {
  it('draws functional kinds as a white glyph over the dark hairline tile, no creature', () => {
    const { container } = render(<SkillFileIcon name="knowledge-base" category="search" size={40} />)
    const svg = container.querySelector('[data-skill-file-icon="search"]') as SVGSVGElement
    expect(svg).not.toBeNull()
    expect(svg.querySelector('rect')).not.toBeNull()
    expect(svg.querySelector('path')?.getAttribute('stroke')).toContain('neutral-00')
    expect(svg.querySelector('circle')).toBeNull()
  })

  it('delegates document kinds to the shared file artwork', () => {
    const { container } = render(<SkillFileIcon name="excel" category="data" size={40} />)
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.getAttribute('viewBox')).toBe('0 0 28 28')
    expect(svg.querySelector('[data-file-type-mark]')).not.toBeNull()
    expect(container.querySelector('[data-skill-file-icon]')).toBeNull()
  })

  it('labels the icon when an accessible name is given', () => {
    const { container } = render(<SkillFileIcon name="knowledge-base" category="search" size={40} label="知识库" />)
    expect(container.querySelector('svg')?.getAttribute('aria-label')).toBe('知识库')
  })
})
