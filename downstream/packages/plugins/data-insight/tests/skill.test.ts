/**
 * The skill carrier must register the analysis skill with the catalog metadata the
 * skill center renders, keep the cooperation and form-routing sections in the body,
 * and ship the complete reference set the routing table loads.
 */

import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.ts'

const SKILL_ROOT = fileURLToPath(new URL('../skills/data-insight-analysis/', import.meta.url))
const SKILL_FILE = join(SKILL_ROOT, 'SKILL.md')

/** One registered provider as the fake catalog received it. */
interface RegisteredProvider {
  name: string
  list: () => Promise<readonly Record<string, unknown>[]>
  get: () => Promise<Record<string, unknown> & { content: string }>
}

/** A Host double with the skill registry and no prompt assembly. */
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

/** Every file below the skill directory, relative to it. */
async function skillFiles(directory: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const path = prefix === '' ? entry.name : prefix + '/' + entry.name
    if (entry.isDirectory()) files.push(...await skillFiles(join(directory, entry.name), path))
    else files.push(path)
  }
  return files
}

describe('data-insight skill registration', () => {
  it('registers exactly the analysis skill as a bundled provider', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    expect(registered.map(provider => provider.name)).toEqual(['data-insight-analysis'])
    const [candidate] = await registered[0]!.list()
    expect(candidate).toMatchObject({
      name: 'data-insight-analysis',
      summary: '数据深度分析、归因诊断与业务洞察',
      provider: 'data-insight-analysis',
      source: 'bundled',
      rank: 600,
      invocation: { modelInvocable: true, userInvocable: true },
      resourceBase: { kind: 'directory', path: SKILL_ROOT },
    })
    expect(String(candidate!.locator)).toContain('skills/data-insight-analysis/SKILL.md')
    // The skill center opens a provider skill's detail from this absolute path.
    expect(candidate!.path).toBe(SKILL_FILE)
    expect(String(candidate!.description)).toContain('归因诊断')
  })

  it('serves the skill document byte-for-byte from the package', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    const loaded = await registered[0]!.get()
    expect(loaded.content).toBe(await readFile(SKILL_FILE, 'utf8'))
  })

  it('keeps the frontmatter and the catalog description in agreement', async () => {
    const text = await readFile(SKILL_FILE, 'utf8')
    const frontmatter = /^---\n([\s\S]*?)\n---/u.exec(text)?.[1] ?? ''
    expect(frontmatter).toContain('name: data-insight-analysis')
    expect(frontmatter).toContain('summary: 数据深度分析、归因诊断与业务洞察')
    const { context, registered } = catalogContext()
    apply(context as never)
    const [candidate] = await registered[0]!.list()
    // The catalog description is the routing trigger; the body frontmatter carries the
    // same subject so a reader of either sees one skill.
    expect(frontmatter).toContain('深度分析')
    expect(String(candidate!.description)).toContain('dataops-query')
  })

  it('keeps catalog description, frontmatter and i18n identical', async () => {
    // The catalog description is the routing text; the three carriers must not drift.
    const text = await readFile(SKILL_FILE, 'utf8')
    const frontmatter = /^---\n([\s\S]*?)\n---/u.exec(text)?.[1] ?? ''
    const description = /^description:\s*(.+?)\s*$/mu.exec(frontmatter)?.[1] ?? ''
    const { context, registered } = catalogContext()
    apply(context as never)
    const [candidate] = await registered[0]!.list()
    expect(String(candidate!.description)).toBe(description)
    const i18n = JSON.parse(await readFile(join(SKILL_ROOT, 'i18n/zh.json'), 'utf8')) as { description?: unknown }
    expect(i18n.description).toBe(description)
  })
})

describe('skill body sections', () => {
  it('keeps the cooperation section with its three multi-round rules', async () => {
    const text = await readFile(SKILL_FILE, 'utf8')
    expect(text).toContain('## 与 dataops-query 技能的协同规则')
    expect(text).toContain('前置打包确认')
    expect(text).toContain('清单内免重复确认')
    expect(text).toContain('超范围才重新确认')
    expect(text).toContain('严禁绕过其问数边界')
    expect(text).toContain('选表策略')
  })

  it('routes the team form to query delegation with unchanged boundaries', async () => {
    const text = await readFile(SKILL_FILE, 'utf8')
    expect(text).toContain('## 取数形态路由')
    expect(text).toContain('团队/受管（问数在场）')
    expect(text).toContain('委托 `dataops-query` 取数')
    expect(text).toContain('问数边界与选表策略不变')
  })

  it('routes the personal form to user-provided data with an explicit unavailable notice', async () => {
    const text = await readFile(SKILL_FILE, 'utf8')
    expect(text).toContain('个人版（问数不在场）')
    expect(text).toContain('问数不可用')
    expect(text).toContain('用户提供/上传的数据')
    expect(text).toContain('严禁**尝试调用问数工具')
    expect(text).toContain('严禁**以外部搜索或 SQL 工作台替代取数')
    expect(text).toContain('不得编造数据')
  })
})

describe('reference set completeness', () => {
  it('ships all 43 migrated files', async () => {
    const files = await skillFiles(SKILL_ROOT)
    expect(files).toHaveLength(43)
    expect(files).toContain('SKILL.md')
    expect(files).toContain('i18n/zh.json')
    expect(files).toContain('icon.svg')
    expect(files).toContain('references/_template.md')
    expect(files).toContain('references/functions/_index.md')
    expect(files).toContain('references/industries/_index.md')
    expect(files.filter(file => file.startsWith('references/functions/'))).toHaveLength(11)
    expect(files.filter(file => file.startsWith('references/industries/'))).toHaveLength(28)
  })

  it('keeps the Chinese translation beside the skill with title and description', async () => {
    const record = JSON.parse(await readFile(join(SKILL_ROOT, 'i18n/zh.json'), 'utf8')) as {
      title?: unknown
      description?: unknown
    }
    expect(record.title).toBe('数据洞察分析')
    expect(String(record.description)).toContain('深度分析')
  })
})
