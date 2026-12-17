/**
 * Skill contract: the bundled proactive-agent skill serves its document
 * byte-for-byte, the catalog metadata agrees with the frontmatter, all 25 task
 * references ship, and every relative Markdown link resolves inside the skill.
 */
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.ts'
import { parseFrontmatter } from '../src/directory.ts'

const SKILL_DIR = fileURLToPath(new URL('../skills/proactive-agent/', import.meta.url))
const SKILL_FILE = join(SKILL_DIR, 'SKILL.md')

interface RegisteredProvider {
  name: string
  list: () => Promise<Array<Record<string, unknown>>>
  get: () => Promise<Record<string, unknown> & { content: string }>
}

function catalogContext() {
  const registered: RegisteredProvider[] = []
  const context = {
    skills: { registerProvider: (create: () => RegisteredProvider) => { registered.push(create()); return () => undefined } },
    tools: { register: () => () => undefined },
    get: () => undefined,
    on: () => () => undefined,
    effect: () => undefined,
    provide: () => undefined,
    logger: { info: () => {}, warn: () => {} },
  }
  return { context, registered }
}

async function filesUnder(directory: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) files.push(...await filesUnder(join(directory, entry.name), path))
    else files.push(path)
  }
  return files
}

describe('skill document', () => {
  it('has kebab-case frontmatter with a non-empty description and summary', async () => {
    const { fields } = parseFrontmatter(await readFile(SKILL_FILE, 'utf8'))
    expect(fields.name).toBe('proactive-agent')
    expect(fields.description.length).toBeGreaterThan(0)
    expect(fields.summary.length).toBeGreaterThan(0)
  })

  it('ships all 25 task references across the 8 category folders (06 memory-evolution belongs to the guardian)', async () => {
    const files = await filesUnder(join(SKILL_DIR, 'references', 'tasks'))
    expect(files.filter(file => file.endsWith('.md'))).toHaveLength(25)
    const categories = new Set(files.map(file => file.split('/')[0]))
    expect(categories.size).toBe(8)
  })

  it('every relative Markdown link in SKILL.md resolves inside the skill', async () => {
    const source = await readFile(SKILL_FILE, 'utf8')
    const links = [...source.matchAll(/\]\(([^)]+)\)/g)].map(match => match[1]).filter(href => !href.startsWith('http'))
    expect(links.length).toBeGreaterThanOrEqual(25)
    for (const href of links) {
      const target = join(SKILL_DIR, href.split('#')[0])
      expect(await readFile(target, 'utf8').then(() => true, () => false), `broken link ${href}`).toBe(true)
    }
  })

  it('task files carry no relative links out of the skill (design pointers are plain text)', async () => {
    const files = await filesUnder(join(SKILL_DIR, 'references', 'tasks'))
    for (const file of files) {
      const source = await readFile(join(SKILL_DIR, 'references', 'tasks', file), 'utf8')
      expect(source, file).not.toMatch(/\]\(\.\.\//)
    }
  })
})

describe('catalog registration', () => {
  it('catalog description and summary repeat the frontmatter', async () => {
    const { context, registered } = catalogContext()
    apply(context as never, { enabled: true, usersRoot: '/tmp/unused', userId: 'local', cwd: '/tmp', enabledTasks: [], archiveDays: 90 })
    expect(registered).toHaveLength(1)
    const entry = (await registered[0].list())[0]
    const { fields } = parseFrontmatter(await readFile(SKILL_FILE, 'utf8'))
    expect(entry.description).toBe(fields.description)
    expect(entry.summary).toBe(fields.summary)
    expect(entry.source).toBe('bundled')
    expect(entry.metadata).toEqual({ sections: [{ ref: 'references/tools.md', tools: ['proactive'] }] })
  })

  it('serves the document byte-for-byte', async () => {
    const { context, registered } = catalogContext()
    apply(context as never, { enabled: true, usersRoot: '/tmp/unused', userId: 'local', cwd: '/tmp', enabledTasks: [], archiveDays: 90 })
    const served = await registered[0].get()
    expect(served.content).toBe(await readFile(SKILL_FILE, 'utf8'))
    expect(served.metadata).toEqual({ sections: [{ ref: 'references/tools.md', tools: ['proactive'] }] })
  })
})
