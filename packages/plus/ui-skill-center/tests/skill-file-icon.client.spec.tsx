// @vitest-environment jsdom
/**
 * Skill semantic icon: name tokens and category resolve the file kind, document
 * kinds delegate to the shared file artwork, and every mark renders as the
 * colored logo body itself — no outer tile fill, hairline, or background block.
 */
import { describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { SkillFileIcon, skillFileKind } from '../src/client/SkillFileIcon.tsx'

/** The file-document glyph's visible width at edge 40: x 1.60913–26.3909 of the 28-unit viewBox. */
const BASE_WIDTH = 40 * (26.3909 - 1.60913) / 28

describe('skillFileKind', () => {
  it('maps each skill family to its own mark, first match wins', () => {
    expect(skillFileKind('excel', 'general')).toBe('excel')
    expect(skillFileKind('financial-model', 'data')).toBe('excel')
    expect(skillFileKind('officecli-xlsx', 'ai')).toBe('excel')
    expect(skillFileKind('pdf', 'writing')).toBe('pdf')
    expect(skillFileKind('word', 'writing')).toBe('word')
    expect(skillFileKind('word-form', 'writing')).toBe('form')
    expect(skillFileKind('office', 'writing')).toBe('office')
    expect(skillFileKind('pptx', 'design')).toBe('ppt')
    expect(skillFileKind('morph-ppt', 'design')).toBe('ppt')
    expect(skillFileKind('pitch-deck', 'design')).toBe('ppt')
    expect(skillFileKind('data-dashboard', 'data')).toBe('chart')
    expect(skillFileKind('academic-paper', 'writing')).toBe('markdown')
    expect(skillFileKind('memory', 'ai')).toBe('memory')
    expect(skillFileKind('记忆', 'ai')).toBe('memory')
    expect(skillFileKind('GenUI 组件规范', 'design')).toBe('component')
    expect(skillFileKind('personalized-pages', 'design')).toBe('layout')
    expect(skillFileKind('知识库', 'search')).toBe('book')
    expect(skillFileKind('official-plugins', 'general')).toBe('plugin')
    expect(skillFileKind('stacked-prs', 'git')).toBe('git')
    expect(skillFileKind('knowledge-base', 'search')).toBe('book')
    expect(skillFileKind('credential-guard', 'security')).toBe('shield')
    expect(skillFileKind('cloudflare-workers', 'devops')).toBe('cloud')
    expect(skillFileKind('wsl-disk-reclaim', 'devops')).toBe('docker')
    expect(skillFileKind('python-pro', 'coding')).toBe('python')
  })

  it('reads the description when the name is neutral, then the category', () => {
    expect(skillFileKind('some-tool', 'general', 'Create fillable Word forms')).toBe('form')
    expect(skillFileKind('code-review', 'coding')).toBe('code')
    expect(skillFileKind('design-taste-frontend', 'design')).toBe('design')
    expect(skillFileKind('browser-cdp-automation', 'browser')).toBe('html')
    expect(skillFileKind('unknown-skill', 'general')).toBe('markdown')
  })
})

describe('SkillFileIcon', () => {
  it('draws functional kinds as multi-tone logo bodies at the requested edge', () => {
    const { container } = render(<SkillFileIcon name="knowledge-base" category="search" size={40} />)
    const ground = container.querySelector('[data-skill-file-icon="book"]') as HTMLElement
    expect(ground).not.toBeNull()
    expect(ground.style.width).toBe('40px')
    const svg = ground.querySelector('svg') as SVGSVGElement
    expect(Number(svg.getAttribute('width'))).toBeCloseTo(BASE_WIDTH, 6)
    expect(svg.getAttribute('height')).toBe('40')
    const fills = [...svg.querySelectorAll('[fill]')].map(el => el.getAttribute('fill'))
    expect(new Set(fills).size).toBeGreaterThan(1)
    expect(svg.querySelector('linearGradient')).not.toBeNull()
    expect(svg.querySelector('path[stroke="#fff"]')).toBeNull()
  })

  it('renders the docker whale body without the pale tile rect', () => {
    const { container } = render(<SkillFileIcon name="wsl-disk-reclaim" category="devops" size={40} />)
    const svg = container.querySelector('[data-skill-file-icon="docker"] svg') as SVGSVGElement
    expect(svg.querySelector('rect')).toBeNull()
    expect(svg.querySelector('path[fill="#2496ED"]')).not.toBeNull()
  })

  it('delegates document kinds to the shared file artwork', () => {
    const { container } = render(<SkillFileIcon name="excel" category="data" size={40} />)
    const svg = container.querySelector('[data-skill-file-icon="excel"] svg') as SVGSVGElement
    expect(svg.getAttribute('viewBox')).toBe('0 0 28 28')
    expect(svg.querySelector('[data-file-type-mark]')).not.toBeNull()
  })

  it('labels the icon when an accessible name is given', () => {
    const { container } = render(<SkillFileIcon name="knowledge-base" category="search" size={40} label="知识库" />)
    expect(container.querySelector('[data-skill-file-icon]')?.getAttribute('aria-label')).toBe('知识库')
  })
})

describe('SkillFileIcon package artwork', () => {
  const artwork = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4='

  it('renders the served package image at the requested edge in place of the semantic mark', () => {
    const { container } = render(<SkillFileIcon name="knowledge-base" category="search" size={40} artwork={artwork} />)
    const ground = container.querySelector('[data-skill-artwork="package"]') as HTMLElement
    expect(ground).not.toBeNull()
    expect(ground.style.width).toBe('40px')
    const img = ground.querySelector('img') as HTMLImageElement
    expect(img.getAttribute('src')).toBe(artwork)
    expect(Number(img.getAttribute('width'))).toBeCloseTo(BASE_WIDTH, 6)
    expect(img.getAttribute('height')).toBe('40')
    expect(ground.querySelector('svg')).toBeNull()
  })

  it('keeps the semantic mark when no artwork is served', () => {
    const { container } = render(<SkillFileIcon name="knowledge-base" category="search" size={40} />)
    expect(container.querySelector('[data-skill-artwork]')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('[data-skill-file-icon="book"] svg')).not.toBeNull()
  })

  it('treats an empty artwork value as absent', () => {
    const { container } = render(<SkillFileIcon name="knowledge-base" category="search" size={40} artwork="" />)
    expect(container.querySelector('[data-skill-artwork]')).toBeNull()
    expect(container.querySelector('[data-skill-file-icon="book"] svg')).not.toBeNull()
  })

  it('returns the position to the semantic mark when the package image fails to load', () => {
    const { container } = render(<SkillFileIcon name="knowledge-base" category="search" size={40} artwork={artwork} />)
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    expect(container.querySelector('[data-skill-artwork]')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('[data-skill-file-icon="book"] svg')).not.toBeNull()
  })

  it('tries a different artwork URL again after an earlier image failed', () => {
    const { container, rerender } = render(<SkillFileIcon name="knowledge-base" category="search" size={40} artwork={artwork} />)
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    const next = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxIi8+'
    rerender(<SkillFileIcon name="knowledge-base" category="search" size={40} artwork={next} />)
    expect((container.querySelector('img') as HTMLImageElement).getAttribute('src')).toBe(next)
    expect(container.querySelector('[data-skill-artwork="package"]')).not.toBeNull()
  })
})

describe('skillFileKind git-workflow override', () => {
  it('keeps git workflow skills on the git mark despite a code or prose description', () => {
    // Without the override the shared resolver reads 「代码」 in the description as code,
    // and a release/PR description with no git token falls through to the markdown badge.
    expect(skillFileKind('dataops-push', 'coding', '推送 dataops 代码，提交所有代码，合并到主分支')).toBe('git')
    expect(skillFileKind('dsh-repo-release-pr', 'general', '发布 npm、开 PR、合并到 master')).toBe('git')
    expect(skillFileKind('dsh-merging-stacked-prs', 'git')).toBe('git')
    expect(skillFileKind('dsh-pre-push-checks', 'coding')).toBe('git')
  })

  it('leaves non-git skills to the shared resolver', () => {
    expect(skillFileKind('code-review', 'coding')).toBe('code')
    expect(skillFileKind('excel', 'data')).toBe('excel')
    expect(skillFileKind('knowledge-base', 'search')).toBe('book')
    expect(skillFileKind('unknown-skill', 'general')).toBe('markdown')
  })

  it('draws the git gradient logo, not a file badge, for a git-workflow skill', () => {
    const { container } = render(<SkillFileIcon name="dataops-push" category="coding" description="推送代码" size={40} />)
    const ground = container.querySelector('[data-skill-file-icon="git"]') as HTMLElement
    expect(ground).not.toBeNull()
    expect(ground.querySelector('linearGradient')).not.toBeNull()
    expect(ground.querySelector('[data-file-type-mark]')).toBeNull()
  })
})

describe('SkillFileIcon baseline contain box', () => {
  it('contain-fits a brand logo into the file-document baseline box', () => {
    const { container } = render(<SkillFileIcon name="dingtalk" category="general" size={40} />)
    const ground = container.querySelector('[data-skill-brand="dingtalk"]') as HTMLElement
    expect(ground).not.toBeNull()
    const img = ground.querySelector('img') as HTMLImageElement
    expect(Number(img.getAttribute('width'))).toBeCloseTo(BASE_WIDTH, 6)
    expect(img.getAttribute('height')).toBe('40')
  })

  it('keeps the file artwork at the requested edge, which already fills the baseline box', () => {
    const { container } = render(<SkillFileIcon name="excel" category="data" size={40} />)
    const svg = container.querySelector('[data-skill-file-icon="excel"] svg') as SVGSVGElement
    expect(svg.getAttribute('width')).toBe('40')
    expect(svg.getAttribute('height')).toBe('40')
    expect(svg.getAttribute('viewBox')).toBe('0 0 28 28')
  })

  it('scales the baseline box with the requested edge', () => {
    const { container } = render(<SkillFileIcon name="knowledge-base" category="search" size={56} />)
    const svg = container.querySelector('[data-skill-file-icon="book"] svg') as SVGSVGElement
    expect(Number(svg.getAttribute('width'))).toBeCloseTo(56 * (26.3909 - 1.60913) / 28, 6)
    expect(svg.getAttribute('height')).toBe('56')
  })
})
