/**
 * The skill carrier must register the four frontend skills with the catalog
 * metadata the skill center renders, serve each document byte-for-byte, keep the
 * catalog descriptions in agreement with the frontmatter, and ship the complete
 * resource set each skill's workflow loads (guides, references, script, example,
 * icon).
 */

import { readFile, readdir } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.ts'

const SKILLS_ROOT = fileURLToPath(new URL('../skills/', import.meta.url))
const SKILL_NAMES = ['modern-web-guidance', 'extract-design-md', 'design-md-spec', 'dsh-official-plugin-artwork'] as const

/** One registered provider as the fake catalog received it. */
interface RegisteredProvider {
  name: string
  list: () => Promise<readonly Record<string, unknown>[]>
  get: () => Promise<Record<string, unknown> & { content: string }>
}

/** A Host double with the skill registry. */
function catalogContext() {
  const registered: RegisteredProvider[] = []
  const context = {
    skills: {
      registerProvider: (create: () => RegisteredProvider) => {
        registered.push(create())
        return () => undefined
      },
      list: async () => [],
    },
    inject: () => undefined,
    on: () => () => undefined,
  }
  return { context, registered }
}

/** Every file below a directory, relative to it. */
async function filesUnder(directory: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const path = prefix === '' ? entry.name : prefix + '/' + entry.name
    if (entry.isDirectory()) files.push(...await filesUnder(join(directory, entry.name), path))
    else files.push(path)
  }
  return files
}

describe('frontend-dev skill registration', () => {
  it('registers exactly the four skills as bundled providers', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    expect(registered.map(provider => provider.name)).toEqual([...SKILL_NAMES])
    for (const [index, name] of SKILL_NAMES.entries()) {
      const [candidate] = await registered[index]!.list()
      expect(candidate).toMatchObject({
        name,
        provider: name,
        source: 'bundled',
        rank: 600,
        invocation: { modelInvocable: true, userInvocable: true },
        resourceBase: { kind: 'directory', path: join(SKILLS_ROOT, name) + sep },
      })
      expect(String(candidate!.locator)).toContain(`skills/${name}/SKILL.md`)
      // The skill center opens a provider skill's detail from this absolute path.
      expect(candidate!.path).toBe(join(SKILLS_ROOT, name, 'SKILL.md'))
      expect(String(candidate!.description).length).toBeGreaterThan(80)
      expect(String(candidate!.summary).length).toBeGreaterThan(20)
    }
  })

  it('serves each skill document byte-for-byte from the package', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    for (const [index, name] of SKILL_NAMES.entries()) {
      const loaded = await registered[index]!.get()
      expect(loaded.content).toBe(await readFile(join(SKILLS_ROOT, name, 'SKILL.md'), 'utf8'))
    }
  })

  it('keeps each frontmatter name and summary in agreement with the catalog', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    for (const [index, name] of SKILL_NAMES.entries()) {
      const text = await readFile(join(SKILLS_ROOT, name, 'SKILL.md'), 'utf8')
      const frontmatter = /^---\n([\s\S]*?)\n---/u.exec(text)?.[1] ?? ''
      expect(frontmatter).toContain(`name: ${name}`)
      const [candidate] = await registered[index]!.list()
      const summaryLine = /^summary: (.+)$/mu.exec(frontmatter)?.[1]
      expect(summaryLine).toBe(candidate!.summary)
    }
  })

  it('serves the concise Chinese card summary the skill center renders', async () => {
    // The card's second line reads the catalog summary (single source: the frontmatter),
    // never the i18n record; a Chinese introduction must therefore live in the summary itself.
    const expected: Record<string, string> = {
      'modern-web-guidance': '检索现代 Web 平台最佳实践指南（214 条，离线可用）',
      'extract-design-md': '从前端源码或线上页面提取设计系统生成 DESIGN.md',
      'design-md-spec': '编写/校验/对比/导出设计系统规范文档（视觉 identity 与 design tokens）',
      'dsh-official-plugin-artwork': '绘制与评审 DSH 官方插件图标及功能预览图（含实验插件）',
    }
    const { context, registered } = catalogContext()
    apply(context as never)
    for (const [index, name] of SKILL_NAMES.entries()) {
      const [candidate] = await registered[index]!.list()
      expect(candidate!.summary).toBe(expected[name])
      expect(/[\u4e00-\u9fff]/u.test(String(candidate!.summary))).toBe(true)
      const zh = JSON.parse(await readFile(join(SKILLS_ROOT, name, 'i18n', 'zh.json'), 'utf8')) as { summary?: unknown }
      expect(zh.summary).toBe(expected[name])
    }
  })

  it('keeps the catalog trigger phrases in the frontmatter descriptions', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    const phrases: Record<string, string[]> = {
      'modern-web-guidance': ['MANDATORY', 'DO NOT trigger for'],
      'extract-design-md': ['reverse-engineer a design system', 'live website URL'],
      'design-md-spec': ['DESIGN.md', 'extract-design-md'],
      'dsh-official-plugin-artwork': ['official DeepSeek Harness plugin icons', 'Not for toolbar or action icons'],
    }
    for (const [index, name] of SKILL_NAMES.entries()) {
      const text = await readFile(join(SKILLS_ROOT, name, 'SKILL.md'), 'utf8')
      const [candidate] = await registered[index]!.list()
      for (const phrase of phrases[name]!) {
        expect(text).toContain(phrase)
        expect(String(candidate!.description)).toContain(phrase)
      }
    }
  })
})

describe('resource set completeness', () => {
  it('ships the 214-guide offline corpus beside modern-web-guidance', async () => {
    const files = await filesUnder(join(SKILLS_ROOT, 'modern-web-guidance'))
    expect(files).toContain('SKILL.md')
    expect(files).toContain('i18n/zh.json')
    const guides = files.filter(file => file.startsWith('guides/') && file.endsWith('.md'))
    expect(guides).toHaveLength(214)
    expect(guides).toContain('guides/ui-components/dialog.md')
    expect(guides).toContain('guides/css/css.md')
    // The offline fallback the SKILL.md adds must point at a corpus that exists.
    const text = await readFile(join(SKILLS_ROOT, 'modern-web-guidance', 'SKILL.md'), 'utf8')
    expect(text).toContain('## Offline fallback: bundled guides')
  })

  it('ships the extraction script, framework references, and example', async () => {
    const files = await filesUnder(join(SKILLS_ROOT, 'extract-design-md'))
    expect(files).toContain('SKILL.md')
    expect(files).toContain('i18n/zh.json')
    expect(files).toContain('scripts/extract-live-url.mjs')
    expect(files).toContain('examples/DESIGN.md')
    for (const reference of ['react-tailwind', 'vue', 'svelte', 'angular', 'plain-css']) {
      expect(files).toContain(`references/${reference}.md`)
    }
  })

  it('ships the upstream spec and the complete atmospheric-glass example', async () => {
    const files = await filesUnder(join(SKILLS_ROOT, 'design-md-spec'))
    expect(files).toContain('SKILL.md')
    expect(files).toContain('i18n/zh.json')
    expect(files).toContain('references/spec.md')
    for (const file of ['DESIGN.md', 'design_tokens.json', 'tailwind.config.js', 'README.md']) {
      expect(files).toContain(`references/examples/atmospheric-glass/${file}`)
    }
  })

  it('ships the artwork icon and card beside the official-plugin-artwork skill', async () => {
    const files = await filesUnder(join(SKILLS_ROOT, 'dsh-official-plugin-artwork'))
    expect(files).toContain('SKILL.md')
    expect(files).toContain('icon.svg')
    expect(files).toContain('i18n/zh.json')
    // The skill defers drawing rules to the dsh-doc owner instead of restating them.
    const text = await readFile(join(SKILLS_ROOT, 'dsh-official-plugin-artwork', 'SKILL.md'), 'utf8')
    expect(text).toContain('`dsh-doc` skill')
    expect(text).toContain('references/artwork.md')
    expect(text).toContain('## Review and verify')
  })

  it('discloses the puppeteer dependency and the script audit facts', async () => {
    const text = await readFile(join(SKILLS_ROOT, 'extract-design-md', 'SKILL.md'), 'utf8')
    expect(text).toContain('## Script and dependency disclosure')
    expect(text).toContain('puppeteer')
    expect(text).toContain('never installed into the user\'s project')
    expect(text).toContain('only `http:`/`https:` URLs')
    expect(text).toContain('no third-party service')
  })

  it('keeps the Chinese translation beside each skill with title and description', async () => {
    for (const name of SKILL_NAMES) {
      const record = JSON.parse(await readFile(join(SKILLS_ROOT, name, 'i18n', 'zh.json'), 'utf8')) as {
        title?: unknown
        description?: unknown
      }
      expect(typeof record.title).toBe('string')
      expect(String(record.title).length).toBeGreaterThan(2)
      expect(String(record.description).length).toBeGreaterThan(40)
    }
  })
})
