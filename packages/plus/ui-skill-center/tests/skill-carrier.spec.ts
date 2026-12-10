/**
 * The bundled skill-authoring carrier: the package registers the meta-skill as
 * a bundled provider, catalog metadata agrees with the skill's own frontmatter,
 * the body is served with frontmatter removed, the resource set the workflow
 * loads ships complete (references, icon, i18n), and the publish whitelist
 * covers the skill directory so the tarball cannot drop the icon.
 */
import { readFile, readdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BUNDLED_SKILL_RANK, type SkillCandidate, type SkillProvider } from '@deepseek-ai/dsh-skill'
import { apply } from '../src/index.ts'
import { createSkillProviders, skillFile } from '../src/skills.ts'

const SKILL_DIR = fileURLToPath(new URL('../skills/skill-authoring/', import.meta.url))
const PACKAGE_JSON = fileURLToPath(new URL('../package.json', import.meta.url))

/** Read one simple frontmatter field from a SKILL.md source. */
function frontmatterField(source: string, key: string): string | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(source)
  if (match === null) return undefined
  const line = new RegExp('^\\s*' + key + '\\s*:\\s*(.+?)\\s*$', 'mu').exec(match[1] ?? '')
  return line?.[1]?.replace(/^['"]|['"]$/gu, '')
}

/** A Host double capturing provider registrations and route effects. */
function hostDouble() {
  const providers: SkillProvider[] = []
  const routes: unknown[] = []
  const ctx = {
    skills: {
      registerProvider: (create: () => SkillProvider) => {
        providers.push(create())
        return () => undefined
      },
      snapshot: async () => ({ skills: [], complete: true }),
      get: async () => undefined,
    },
    sessions: { list: () => [] },
    credentials: { resolve: async () => undefined },
    webServer: { register: (route: unknown) => { routes.push(route); return () => undefined } },
    effect: (run: () => () => void) => run(),
    logger: { warn: () => { /* the double records nothing */ } },
  }
  return { ctx, providers, routes }
}

/** The candidates one provider lists, narrowing the observation shorthand. */
async function candidatesOf(provider: SkillProvider): Promise<readonly SkillCandidate[]> {
  const listed = await provider.list({})
  return 'candidates' in listed ? listed.candidates : listed
}

describe('skill-authoring carrier', () => {
  it('registers one bundled provider through apply', () => {
    const { ctx, providers } = hostDouble()
    apply(ctx as never, { dshHome: join(tmpdir(), 'skill-carrier-home'), agentsHome: join(tmpdir(), 'skill-carrier-agents') })
    expect(providers.map(p => p.name)).toEqual(['skill-authoring'])
  })

  it('catalog metadata agrees with the skill frontmatter and points into the package', async () => {
    const source = await readFile(skillFile(), 'utf8')
    const [provider] = createSkillProviders()
    const [candidate] = await candidatesOf(provider!)
    expect(candidate).toMatchObject({
      name: 'skill-authoring',
      description: frontmatterField(source, 'description'),
      summary: frontmatterField(source, 'summary'),
      source: 'bundled',
      provider: 'skill-authoring',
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
    expect(definition!.content).not.toContain('name: skill-authoring')
  })

  it('ships every reference the entry links, the icon, and the card translation', async () => {
    const source = await readFile(skillFile(), 'utf8')
    const linked = [...source.matchAll(/\]\((references\/[^)#]+\.md)\)/gu)].map(match => match[1]!)
    expect(linked.length).toBeGreaterThanOrEqual(5)
    for (const ref of linked) {
      const info = await stat(join(SKILL_DIR, ref))
      expect(info.isFile()).toBe(true)
    }
    const references = await readdir(join(SKILL_DIR, 'references'))
    expect(references.sort()).toEqual(['authoring.md', 'collaboration.md', 'structure.md', 'templates.md', 'workflow.md'])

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
