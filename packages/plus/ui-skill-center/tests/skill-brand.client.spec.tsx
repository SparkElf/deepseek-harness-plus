// @vitest-environment jsdom
/**
 * Brand-logo resolution: a brand name token resolves the brand before any
 * description needle, so a connector skill whose routing description mentions
 * documents or sheets keeps its brand logo instead of a file badge. The served
 * skill/package artwork still wins over the brand mark.
 */
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { SkillFileIcon } from '../src/client/SkillFileIcon.tsx'
import { skillBrand, BRAND_ASSETS } from '../src/client/skill-brand.ts'

describe('skillBrand', () => {
  it('maps brand name tokens, including Chinese product names', () => {
    expect(skillBrand('dingtalk')).toBe('dingtalk')
    expect(skillBrand('feishu')).toBe('feishu')
    expect(skillBrand('lark-suite')).toBe('feishu')
    expect(skillBrand('wecom')).toBe('wecom')
    expect(skillBrand('tencent-meeting')).toBe('tencent-meeting')
    expect(skillBrand('tencent-docs')).toBe('tencent-docs')
    expect(skillBrand('ego-browser')).toBe('ego-lite')
    expect(skillBrand('notion-sync')).toBe('notion')
    expect(skillBrand('linear-tasks')).toBe('linear')
    expect(skillBrand('github-actions')).toBe('github')
    expect(skillBrand('docker-compose')).toBe('docker')
    expect(skillBrand('python-pro')).toBe('python')
    expect(skillBrand('obsidian-vault')).toBe('obsidian')
    expect(skillBrand('wechat-bot')).toBe('wechat')
    expect(skillBrand('deepseek-chat')).toBe('deepseek')
    expect(skillBrand('钉钉助手')).toBe('dingtalk')
    expect(skillBrand('飞书')).toBe('feishu')
    expect(skillBrand('企业微信')).toBe('wecom')
    expect(skillBrand('腾讯会议')).toBe('tencent-meeting')
  })

  it('returns undefined for a name with no brand token', () => {
    expect(skillBrand('excel')).toBeUndefined()
    expect(skillBrand('knowledge-base')).toBeUndefined()
    expect(skillBrand('dataops-push')).toBeUndefined()
    expect(skillBrand('unknown-skill')).toBeUndefined()
  })

  it('exposes a served asset URL for every brand', () => {
    for (const url of Object.values(BRAND_ASSETS)) {
      expect(typeof url).toBe('string')
      expect(url.length).toBeGreaterThan(0)
    }
  })
})

describe('SkillFileIcon brand priority over description needles', () => {
  it('keeps DingTalk on its brand logo despite a document/sheet description', () => {
    const { container } = render(<SkillFileIcon name="dingtalk" category="general" description="创建文档和表格，管理日程" size={40} />)
    const ground = container.querySelector('[data-skill-brand="dingtalk"]') as HTMLElement
    expect(ground).not.toBeNull()
    expect(ground.getAttribute('data-skill-file-icon')).toBe('dingtalk')
    expect(ground.querySelector('img')).not.toBeNull()
    expect(ground.querySelector('[data-file-type-mark]')).toBeNull()
  })

  it('keeps Feishu on its brand logo despite a slides description', () => {
    const { container } = render(<SkillFileIcon name="feishu" category="general" description="制作幻灯和演示文稿" size={40} />)
    expect(container.querySelector('[data-skill-brand="feishu"]')).not.toBeNull()
    expect(container.querySelector('[data-file-type-mark]')).toBeNull()
  })

  it('keeps WeCom on its brand logo despite a spreadsheet description', () => {
    const { container } = render(<SkillFileIcon name="wecom" category="general" description="处理表格和财务数据" size={40} />)
    expect(container.querySelector('[data-skill-brand="wecom"]')).not.toBeNull()
    expect(container.querySelector('[data-file-type-mark]')).toBeNull()
  })

  it('draws the ego lite brand logo for ego-browser', () => {
    const { container } = render(<SkillFileIcon name="ego-browser" category="browser" description="浏览器自动化，填写表单，截图" size={40} />)
    expect(container.querySelector('[data-skill-brand="ego-lite"]')).not.toBeNull()
  })

  it('leaves a non-brand skill to the semantic mark', () => {
    const { container } = render(<SkillFileIcon name="knowledge-base" category="search" size={40} />)
    expect(container.querySelector('[data-skill-brand]')).toBeNull()
    expect(container.querySelector('[data-skill-file-icon="book"] svg')).not.toBeNull()
  })

  it('lets the served artwork win over the brand mark', () => {
    const artwork = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4='
    const { container } = render(<SkillFileIcon name="dingtalk" category="general" size={40} artwork={artwork} />)
    expect(container.querySelector('[data-skill-artwork="package"]')).not.toBeNull()
    expect(container.querySelector('[data-skill-brand]')).toBeNull()
    expect((container.querySelector('img') as HTMLImageElement).getAttribute('src')).toBe(artwork)
  })
})