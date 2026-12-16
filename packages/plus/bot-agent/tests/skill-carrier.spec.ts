/**
 * The bundled agent-authoring carrier: the package registers the skill as a
 * bundled provider, catalog metadata agrees with the skill's own frontmatter,
 * the body is served with frontmatter removed, the resource set ships
 * complete (references, icon, i18n), and the publish whitelist covers the
 * skill directory so the tarball cannot drop the icon.
 */
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BUNDLED_SKILL_RANK, type SkillCandidate, type SkillProvider } from '@deepseek-ai/dsh-skill'
import { createSkillProviders, skillFile } from '../src/skills.ts'
import { harness } from './harness.ts'

const SKILL_DIR = fileURLToPath(new URL('../skills/agent-authoring/', import.meta.url))
const PACKAGE_JSON = fileURLToPath(new URL('../package.json', import.meta.url))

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

describe('agent-authoring carrier', () => {
  it('registers one bundled provider through apply', async () => {
    const { ctx } = await harness()
    try {
      const snapshot = await ctx.skills.snapshot({})
      const entry = snapshot.skills.find(skill => skill.name === 'agent-authoring')
      expect(entry).toMatchObject({
        name: 'agent-authoring',
        source: 'bundled',
        provider: 'agent-authoring',
        invocation: { modelInvocable: true, userInvocable: true },
      })
      const definition = await ctx.skills.get('agent-authoring', {})
      expect(definition?.content).toContain('# 智能体生成')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('catalog metadata agrees with the skill frontmatter and points into the package', async () => {
    const source = await readFile(skillFile(), 'utf8')
    const [provider] = createSkillProviders()
    const [candidate] = await candidatesOf(provider!)
    expect(candidate).toMatchObject({
      name: 'agent-authoring',
      description: frontmatterField(source, 'description'),
      summary: frontmatterField(source, 'summary'),
      source: 'bundled',
      provider: 'agent-authoring',
      rank: BUNDLED_SKILL_RANK,
      invocation: { modelInvocable: true, userInvocable: true },
      path: skillFile(),
    })
    expect(candidate!.resourceBase).toEqual({ kind: 'directory', path: SKILL_DIR })
  })

  it('serves the instruction body with frontmatter removed', async () => {
    const source = await readFile(skillFile(), 'utf8')
    const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '').trim()
    const [provider] = createSkillProviders()
    const [candidate] = await candidatesOf(provider!)
    const definition = await provider!.get(candidate!, {})
    expect(definition!.content).toBe(body)
    expect(definition!.content).not.toContain('name: agent-authoring')
  })

  it('ships every reference the entry links, the icon, and the card translation', async () => {
    const source = await readFile(skillFile(), 'utf8')
    const linked = [...source.matchAll(/\]\((references\/[^)#]+\.md)\)/gu)].map(match => match[1]!)
    expect(linked.length).toBeGreaterThanOrEqual(3)
    for (const ref of linked) {
      const info = await stat(join(SKILL_DIR, ref))
      expect(info.isFile()).toBe(true)
    }
    const references = await readdir(join(SKILL_DIR, 'references'))
    expect(references.sort()).toEqual(['create.md', 'fields.md', 'memory.md'])

    const icon = await stat(join(SKILL_DIR, 'icon.svg'))
    expect(icon.isFile()).toBe(true)
    expect(icon.size).toBeLessThanOrEqual(256 * 1024)
    const svg = await readFile(join(SKILL_DIR, 'icon.svg'), 'utf8')
    expect(svg).toContain('viewBox="0 0 36 36"')
    expect(svg).not.toMatch(/<(script|style|image|foreignObject|text)\b/u)

    const translation = JSON.parse(await readFile(join(SKILL_DIR, 'i18n', 'zh.json'), 'utf8')) as Record<string, unknown>
    expect(typeof translation.title).toBe('string')
    expect(typeof translation.description).toBe('string')
    expect(translation).not.toHaveProperty('summary')
  })

  it('publish whitelist covers the skill directory including the icon', async () => {
    const manifest = JSON.parse(await readFile(PACKAGE_JSON, 'utf8')) as { files: string[] }
    expect(manifest.files).toContain('skills/**')
  })
})
