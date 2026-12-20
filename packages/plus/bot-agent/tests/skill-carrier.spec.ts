/**
 * The bundled agent-authoring and memory-task carriers: the package registers
 * both as bundled providers, catalog metadata agrees with the skill's own
 * frontmatter, the body is served with frontmatter removed, the resource set
 * ships complete (references, icon, i18n), frontmatter `sections` reaches
 * `metadata.sections` on both candidates and loaded definitions, and the
 * publish whitelist covers every skill directory so the tarball cannot drop
 * the icon.
 */
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BUNDLED_SKILL_RANK, type SkillCandidate, type SkillProvider } from '@deepseek-ai/dsh-skill'
import { createSkillProviders, skillFile, SKILL_NAMES } from '../src/skills.ts'
import { harness } from './harness.ts'

const PACKAGE_JSON = fileURLToPath(new URL('../package.json', import.meta.url))
const SKILL_DIRS = Object.fromEntries(SKILL_NAMES.map(name => [name, fileURLToPath(new URL(`../skills/${name}/`, import.meta.url))])) as Record<typeof SKILL_NAMES[number], string>
const EXPECTED_REFERENCES: Record<typeof SKILL_NAMES[number], string[]> = {
  'agent-authoring': ['create.md', 'fields.md', 'memory.md', 'tools.md'],
  'memory-task': ['binding.md', 'install.md', 'tasks.md'],
}

/** Read one simple frontmatter field from a SKILL.md source. */
function frontmatterField(source: string, key: string): string | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(source)
  if (match === null) return undefined
  const line = new RegExp('^\\s*' + key + '\\s*:\\s*(.+?)\\s*$', 'mu').exec(match[1] ?? '')
  return line?.[1]?.replace(/^['"]|['"]$/gu, '')
}

/** The candidates one provider lists, narrowing the observation shorthand. */
async function candidatesOf(provider: SkillProvider): Promise<readonly SkillCandidate[]> {
  const listed = await provider.list({})
  return 'candidates' in listed ? listed.candidates : listed
}

describe('bundled skill carriers', () => {
  it('registers both bundled providers through apply', async () => {
    const { ctx } = await harness()
    try {
      const snapshot = await ctx.skills.snapshot({})
      for (const name of SKILL_NAMES) {
        const entry = snapshot.skills.find(skill => skill.name === name)
        expect(entry).toMatchObject({
          name,
          source: 'bundled',
          provider: name,
          invocation: { modelInvocable: true, userInvocable: true },
        })
        const definition = await ctx.skills.get(name, {})
        expect(definition?.content).toContain(name === 'agent-authoring' ? '# 智能体生成' : '# 记忆任务')
      }
      const memoryTask = await ctx.skills.get('memory-task', {})
      expect(memoryTask?.metadata?.sections).toEqual([
        { ref: 'references/tasks.md', tools: ['memory-task'] },
        { ref: 'references/install.md', tools: ['memory-task'] },
        { ref: 'references/binding.md', tools: ['memory-task'] },
      ])
      expect((await ctx.skills.get('agent-authoring', {}))?.metadata).toEqual({
        sections: [{ ref: 'references/tools.md', tools: ['bot-admin'] }],
      })
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('catalog metadata agrees with each skill frontmatter and points into the package', async () => {
    const providers = new Map(createSkillProviders().map(provider => [provider.name, provider]))
    expect([...providers.keys()].sort()).toEqual([...SKILL_NAMES].sort())
    for (const name of SKILL_NAMES) {
      const source = await readFile(skillFile(name), 'utf8')
      const [candidate] = await candidatesOf(providers.get(name)!)
      expect(candidate).toMatchObject({
        name,
        description: frontmatterField(source, 'description'),
        summary: frontmatterField(source, 'summary'),
        source: 'bundled',
        provider: name,
        rank: BUNDLED_SKILL_RANK,
        invocation: { modelInvocable: true, userInvocable: true },
        path: skillFile(name),
      })
      expect(candidate!.resourceBase).toEqual({ kind: 'directory', path: SKILL_DIRS[name] })
    }
  })

  it('serves the instruction body with frontmatter removed', async () => {
    for (const provider of createSkillProviders()) {
      const [candidate] = await candidatesOf(provider)
      const source = await readFile(skillFile(provider.name as typeof SKILL_NAMES[number]), 'utf8')
      const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '').trim()
      const definition = await provider.get(candidate!, {})
      expect(definition!.content).toBe(body)
      expect(definition!.content).not.toContain(`name: ${provider.name}`)
    }
  })

  it('exposes memory-task frontmatter sections on both list() and get()', async () => {
    const [provider] = createSkillProviders().filter(item => item.name === 'memory-task')
    const [candidate] = await candidatesOf(provider!)
    expect(candidate!.metadata).toEqual({
      sections: [
        { ref: 'references/tasks.md', tools: ['memory-task'] },
        { ref: 'references/install.md', tools: ['memory-task'] },
        { ref: 'references/binding.md', tools: ['memory-task'] },
      ],
    })
    const definition = await provider!.get(candidate!, {})
    expect(definition!.metadata).toEqual(candidate!.metadata)
  })

  it('exposes agent-authoring frontmatter sections on both list() and get()', async () => {
    const [provider] = createSkillProviders().filter(item => item.name === 'agent-authoring')
    const [candidate] = await candidatesOf(provider!)
    expect(candidate!.metadata).toEqual({
      sections: [{ ref: 'references/tools.md', tools: ['bot-admin'] }],
    })
    const definition = await provider!.get(candidate!, {})
    expect(definition!.metadata).toEqual(candidate!.metadata)
  })

  it('ships every reference the entry links, the icon, and the card translation', async () => {
    for (const name of SKILL_NAMES) {
      const dir = SKILL_DIRS[name]
      const source = await readFile(skillFile(name), 'utf8')
      const linked = [...source.matchAll(/\]\((references\/[^)#]+\.md)\)/gu)].map(match => match[1]!)
      expect(linked.length).toBeGreaterThanOrEqual(3)
      for (const ref of linked) {
        const info = await stat(join(dir, ref))
        expect(info.isFile()).toBe(true)
      }
      const references = await readdir(join(dir, 'references'))
      expect(references.sort()).toEqual(EXPECTED_REFERENCES[name])

      const icon = await stat(join(dir, 'icon.svg'))
      expect(icon.isFile()).toBe(true)
      expect(icon.size).toBeLessThanOrEqual(256 * 1024)
      const svg = await readFile(join(dir, 'icon.svg'), 'utf8')
      expect(svg).toContain('viewBox="0 0 36 36"')
      expect(svg).not.toMatch(/<(script|style|image|foreignObject|text)\b/u)

      const translation = JSON.parse(await readFile(join(dir, 'i18n', 'zh.json'), 'utf8')) as Record<string, unknown>
      expect(typeof translation.title).toBe('string')
      expect(typeof translation.description).toBe('string')
      expect(translation).not.toHaveProperty('summary')
    }
  })

  it('publish whitelist covers the skill directories including their icons', async () => {
    const manifest = JSON.parse(await readFile(PACKAGE_JSON, 'utf8')) as { files: string[] }
    expect(manifest.files).toContain('skills/**')
  })
})
