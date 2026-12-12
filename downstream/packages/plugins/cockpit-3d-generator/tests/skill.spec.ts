/**
 * The cockpit skill carrier must register one bundled skill with the catalog
 * metadata the skill center renders, serve SKILL.md byte-for-byte, and keep the
 * catalog description/summary in agreement with the frontmatter and i18n.
 *
 * This suite imports the Host carrier entry, which resolves @deepseek-ai/dsh-skill
 * through node_modules; like the frontend-dev carrier suite it needs the built
 * workspace libs (CI builds them). Resource-set integrity is covered separately by
 * resources.spec.ts, which reads package files only and runs on a clean checkout.
 */

import { readFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.ts'

const SKILLS_ROOT = fileURLToPath(new URL('../skills/', import.meta.url))
const SKILL = 'cockpit-3d-generator'
const SKILL_DIR = join(SKILLS_ROOT, SKILL)

interface RegisteredProvider {
  name: string
  list: () => Promise<readonly Record<string, unknown>[]>
  get: () => Promise<Record<string, unknown> & { content: string }>
}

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

describe('cockpit-3d-generator skill registration', () => {
  it('registers exactly one bundled provider with the catalog metadata', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    expect(registered.map(p => p.name)).toEqual([SKILL])
    const [candidate] = await registered[0]!.list()
    expect(candidate).toMatchObject({
      name: SKILL,
      provider: SKILL,
      source: 'bundled',
      rank: 600,
      invocation: { modelInvocable: true, userInvocable: true },
      resourceBase: { kind: 'directory', path: SKILL_DIR + sep },
    })
    expect(String(candidate!.locator)).toContain(`skills/${SKILL}/SKILL.md`)
    expect(candidate!.path).toBe(join(SKILL_DIR, 'SKILL.md'))
    expect(String(candidate!.description).length).toBeGreaterThan(80)
    expect(String(candidate!.summary).length).toBeGreaterThan(10)
  })

  it('serves SKILL.md byte-for-byte from the package', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    const loaded = await registered[0]!.get()
    expect(loaded.content).toBe(await readFile(join(SKILL_DIR, 'SKILL.md'), 'utf8'))
  })

  it('keeps frontmatter name/summary/description in agreement with the catalog and i18n', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    const text = await readFile(join(SKILL_DIR, 'SKILL.md'), 'utf8')
    const frontmatter = /^---\n([\s\S]*?)\n---/u.exec(text)?.[1] ?? ''
    expect(frontmatter).toContain(`name: ${SKILL}`)
    const [candidate] = await registered[0]!.list()
    const summary = /^summary: (.+)$/mu.exec(frontmatter)?.[1]
    expect(summary).toBe(candidate!.summary)
    const description = /^description: (.+)$/mu.exec(frontmatter)?.[1]
    expect(description).toBe(candidate!.description)
    const zh = JSON.parse(await readFile(join(SKILL_DIR, 'i18n', 'zh.json'), 'utf8')) as { title?: unknown, description?: unknown, summary?: unknown }
    expect(zh.summary).toBe(summary)
    expect(typeof zh.title).toBe('string')
    expect(String(zh.title).length).toBeGreaterThan(2)
    expect(String(zh.description).length).toBeGreaterThan(40)
    expect(/[\u4e00-\u9fff]/u.test(String(candidate!.summary))).toBe(true)
  })

  it('writes the trigger boundary and team-mode routing into the description', async () => {
    const { context, registered } = catalogContext()
    apply(context as never)
    const [candidate] = await registered[0]!.list()
    for (const phrase of ['数字孪生大屏', '驾驶舱', 'intranet-local-profile.md', 'artifact-app-authoring', 'data-dashboard']) {
      expect(String(candidate!.description)).toContain(phrase)
    }
  })
})