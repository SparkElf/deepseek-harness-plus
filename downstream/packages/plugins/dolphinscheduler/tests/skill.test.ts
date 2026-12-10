/**
 * Skill gate: the carrier registers the skill with the catalog metadata the
 * skill center renders, the main file stays thin (≤150 lines, trigger/safety/
 * probe/routing only), every routed reference exists and is linked, templates
 * keep the credential discipline, and the published file set is complete.
 */

import { readFile, readdir } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.ts'

const PKG_ROOT = fileURLToPath(new URL('..', import.meta.url))
const SKILL_DIR = join(PKG_ROOT, 'skills', 'dolphinscheduler-ops')
const REFERENCES = [
  'api-v33.md',
  'api-v2-fallback.md',
  'auth-token.md',
  'workflow-ops.md',
  'instance-ops.md',
  'troubleshooting.md',
  'safety-approval.md',
] as const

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

describe('dolphinscheduler skill registration', () => {
  it('registers exactly one bundled provider with catalog metadata', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    expect(registered.map(provider => provider.name)).toEqual(['dolphinscheduler-ops'])
    const [candidate] = await registered[0]!.list()
    expect(candidate).toMatchObject({
      name: 'dolphinscheduler-ops',
      provider: 'dolphinscheduler-ops',
      source: 'bundled',
      rank: 600,
      invocation: { modelInvocable: true, userInvocable: true },
      resourceBase: { kind: 'directory', path: SKILL_DIR + sep },
    })
    expect(candidate!.path).toBe(join(SKILL_DIR, 'SKILL.md'))
    expect(String(candidate!.description).length).toBeGreaterThan(80)
    expect(String(candidate!.summary).length).toBeGreaterThan(20)
  })

  it('serves the skill document byte-for-byte', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    const loaded = await registered[0]!.get()
    expect(loaded.content).toBe(await readFile(join(SKILL_DIR, 'SKILL.md'), 'utf8'))
  })

  it('keeps frontmatter name, description and summary in agreement with the catalog', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    const text = await readFile(join(SKILL_DIR, 'SKILL.md'), 'utf8')
    const frontmatter = /^---\n([\s\S]*?)\n---/u.exec(text)?.[1] ?? ''
    expect(frontmatter).toContain('name: dolphinscheduler-ops')
    const [candidate] = await registered[0]!.list()
    const description = /^description: (.+)$/mu.exec(frontmatter)?.[1]
    expect(description).toBe(candidate!.description)
    const summary = /^summary: (.+)$/mu.exec(frontmatter)?.[1]
    expect(summary).toBe(candidate!.summary)
    const zh = JSON.parse(await readFile(join(SKILL_DIR, 'i18n', 'zh.json'), 'utf8')) as { summary?: unknown, title?: unknown, description?: unknown }
    expect(zh.summary).toBe(summary)
    expect(typeof zh.title).toBe('string')
    expect(String(zh.description).length).toBeGreaterThan(40)
  })
})

describe('thin main file gate', () => {
  it('keeps SKILL.md at or below 150 lines', async () => {
    const text = await readFile(join(SKILL_DIR, 'SKILL.md'), 'utf8')
    expect(text.split('\n').length).toBeLessThanOrEqual(150)
  })

  it('holds trigger, safety rules, version probe and routing table only', async () => {
    const text = await readFile(join(SKILL_DIR, 'SKILL.md'), 'utf8')
    expect(text).toContain('## 触发')
    expect(text).toContain('## 安全铁律')
    expect(text).toContain('## 第 1 步：版本探测')
    expect(text).toContain('## 路由表')
    // Operational templates live in references, not in the main file.
    expect(text).not.toContain('start-workflow-instance')
    expect(text).not.toContain('executors/execute')
    expect(text).not.toContain('access-tokens')
    expect(text).not.toContain('taskDefinitionJson')
    // The probe is the only curl surface in the main file.
    expect(text).toContain('workflow-instances')
    expect(text).toContain('process-instances')
  })

  it('states the safety iron rules verbatim', async () => {
    const text = await readFile(join(SKILL_DIR, 'SKILL.md'), 'utf8')
    for (const phrase of ['逐次', 'gitignored', '禁打印', '禁截图', '只读先行', 'code == 0', '${DS_TOKEN}']) {
      expect(text, phrase).toContain(phrase)
    }
  })

  it('routes to every reference and every relative link resolves', async () => {
    const text = await readFile(join(SKILL_DIR, 'SKILL.md'), 'utf8')
    for (const reference of REFERENCES) {
      expect(text, reference).toContain(`references/${reference}`)
    }
    for (const match of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/gu)) {
      const target = match[1]!
      if (/^(?:[a-z]+:|#)/iu.test(target)) continue
      const path = target.split('#')[0]!
      if (path === '' || !path.endsWith('.md')) continue
      await expect(readFile(join(SKILL_DIR, path), 'utf8'), target).resolves.toBeTruthy()
    }
    const files = await readdir(join(SKILL_DIR, 'references'))
    expect(files.sort()).toEqual([...REFERENCES].sort())
  })
})

describe('reference credential discipline', () => {
  it('keeps templates on the ${DS_TOKEN} placeholder without inline secrets', async () => {
    for (const reference of REFERENCES) {
      const text = await readFile(join(SKILL_DIR, 'references', reference), 'utf8')
      // A literal 32-hex token value would be a leaked credential shape.
      expect(/token:\s*[0-9a-f]{32}/iu.test(text), reference).toBe(false)
    }
    const api = await readFile(join(SKILL_DIR, 'references', 'api-v33.md'), 'utf8')
    expect(api).toContain('token: ${DS_TOKEN}')
    expect(api).toContain('code==0')
    const auth = await readFile(join(SKILL_DIR, 'references', 'auth-token.md'), 'utf8')
    expect(auth).toContain('git check-ignore')
    expect(auth).toContain('Authorization')
  })

  it('documents the approval matrix and the version routing contract', async () => {
    const safety = await readFile(join(SKILL_DIR, 'references', 'safety-approval.md'), 'utf8')
    for (const phrase of ['逐次批准', '补数', '重跑', '停止', '删除', '生产']) {
      expect(safety, phrase).toContain(phrase)
    }
    const fallback = await readFile(join(SKILL_DIR, 'references', 'api-v2-fallback.md'), 'utf8')
    expect(fallback).toContain('process-definition')
    expect(fallback).toContain('process-instances')
    expect(fallback).toContain('start-process-instance')
    expect(fallback).toContain('processDefinitionCode')
  })
})

describe('published file set', () => {
  it('ships the skill, i18n and every reference in package.json files', async () => {
    const manifest = JSON.parse(await readFile(join(PKG_ROOT, 'package.json'), 'utf8')) as { files: string[], name: string, version: string }
    expect(manifest.name).toBe('@sparkelf/dsh-dolphinscheduler')
    expect(manifest.version).toBe('0.1.0')
    for (const pattern of [
      'skills/dolphinscheduler-ops/SKILL.md',
      'skills/dolphinscheduler-ops/i18n/*.json',
      'skills/dolphinscheduler-ops/references/*.md',
      'cordis.patch.yml',
      'lib/index.js',
    ]) {
      expect(manifest.files, pattern).toContain(pattern)
    }
  })
})