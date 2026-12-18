/**
 * Bundled `xiaohongshu` skill carrier.
 *
 * The skill teaches the model the Xiaohongshu connector tool workflow when a
 * user asks to search or read notes, execute explicit write actions, publish an
 * image note, or manage their own notes; its `references/tools.md` read unlocks
 * the hidden `xiaohongshu` tool group through the base-layer disclosure
 * coordinator. The provider restates the registry shapes structurally because
 * the skill registry is an optional neighbour.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Skill name shown in the catalog and used by disclosure unlock keys. */
export const XIAOHONGSHU_SKILL_NAME = 'xiaohongshu'

/** Provider id owned by this package. */
export const XIAOHONGSHU_SKILL_PROVIDER = 'dsh-xiaohongshu'

/** Rank shared with the repository's other bundled skills. */
const BUNDLED_SKILL_RANK = 600

const SKILL_DIR = fileURLToPath(new URL('../skills/xiaohongshu/', import.meta.url))
const SKILL_FILE = join(SKILL_DIR, 'SKILL.md')

/** One reference-bound tool group from the skill's frontmatter `sections`. */
export interface SkillSection {
  /** Skill-relative reference path, such as `references/tools.md`. */
  readonly ref: string
  /** Tool groups unlocked when that reference is read. */
  readonly tools: readonly string[]
}

/** Catalog entry shaped like the skill registry's candidate. */
export interface SkillCandidateLike {
  readonly name: string
  readonly description: string
  readonly summary?: string
  readonly invocation: { readonly modelInvocable: boolean; readonly userInvocable: boolean }
  readonly source: 'bundled'
  readonly provider: string
  readonly path: string
  readonly resourceBase: { readonly kind: 'directory'; readonly path: string }
  readonly rank: number
  readonly locator: string
  readonly metadata?: Readonly<Record<string, unknown>>
}

/** Loaded skill shaped like the skill registry's definition. */
export interface SkillDefinitionLike extends SkillCandidateLike {
  readonly content: string
}

/** Unquote one simple YAML scalar used by our frontmatter fields. */
function unquote(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

/** Whether a sections reference stays inside its skill directory. */
function isSkillRelativeRef(ref: string): boolean {
  if (ref.length === 0 || ref.startsWith('/') || ref.startsWith('\\') || /^[a-zA-Z]:/.test(ref) || ref.includes('\0')) return false
  return ref.split(/[\\/]/).every(segment => segment.length > 0 && segment !== '.' && segment !== '..')
}

/** Split a skill file into its leading frontmatter block and body. */
export function splitSkillFrontmatter(raw: string): { readonly front: string; readonly body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  if (match === null) return { front: '', body: raw }
  return { front: match[1] ?? '', body: raw.slice(match[0].length) }
}

/** Read one simple single-line frontmatter field. */
export function skillFrontmatterField(front: string, key: string): string | undefined {
  const line = new RegExp('^\\s*' + key + '\\s*:\\s*(.+?)\\s*$', 'mu').exec(front)
  return line?.[1] === undefined ? undefined : unquote(line[1])
}

/**
 * Parse the top-level `sections` declaration from skill frontmatter.
 * Malformed declarations drop the whole declaration, leaving the group
 * whole-skill: more visible, never less.
 * @param front - frontmatter text without the `---` fences.
 * @returns validated sections, or undefined when absent or malformed.
 */
export function parseSkillSections(front: string): readonly SkillSection[] | undefined {
  const lines = front.split(/\r?\n/u)
  const start = lines.findIndex(line => /^sections\s*:/u.test(line))
  if (start < 0) return undefined
  const header = lines[start] ?? ''
  if (/^sections\s*:\s*\[\s*\]\s*$/u.test(header)) return []
  if (!/^sections\s*:\s*$/u.test(header)) return undefined
  const entries: Array<{ ref?: string; tools?: string[] }> = []
  let current: { ref?: string; tools?: string[] } | undefined
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    if (!/^\s/u.test(line)) break
    const item = /^\s*-\s+ref:\s*(.+?)\s*$/u.exec(line)
    if (item !== null) {
      if (current !== undefined) entries.push(current)
      current = { ref: unquote(item[1] ?? '') }
      continue
    }
    const tools = /^\s+tools:\s*\[(.*)\]\s*$/u.exec(line)
    if (tools !== null && current !== undefined) {
      const raw = tools[1] ?? ''
      const parts = raw.split(',')
      const values = parts.map(part => unquote(part)).filter(part => part !== '')
      if (raw.trim() !== '' && values.length !== parts.length) return undefined
      if (parts.some(part => part.trim() === '') && raw.trim() !== '') return undefined
      current.tools = values
      continue
    }
    return undefined
  }
  if (current !== undefined) entries.push(current)
  const sections: SkillSection[] = []
  for (const entry of entries) {
    if (entry.ref === undefined || !isSkillRelativeRef(entry.ref) || entry.tools === undefined) return undefined
    if (!entry.tools.every(tool => tool.length > 0)) return undefined
    sections.push({ ref: entry.ref, tools: entry.tools })
  }
  return sections
}

/**
 * Provider for the bundled Xiaohongshu skill.
 * @returns a skill provider with parsed `metadata.sections` on its catalog entry and definition.
 */
export function xiaohongshuSkillProvider(): {
  readonly name: string
  readonly list: () => Promise<readonly SkillCandidateLike[]>
  readonly get: () => Promise<SkillDefinitionLike>
} {
  const load = async (): Promise<{ candidate: SkillCandidateLike; content: string }> => {
    const raw = await readFile(SKILL_FILE, 'utf8')
    const { front, body } = splitSkillFrontmatter(raw)
    const sections = parseSkillSections(front)
    const description = skillFrontmatterField(front, 'description') ?? ''
    const summary = skillFrontmatterField(front, 'summary')
    return {
      candidate: {
        name: XIAOHONGSHU_SKILL_NAME,
        description,
        ...summary === undefined ? {} : { summary },
        invocation: { modelInvocable: true, userInvocable: true },
        source: 'bundled',
        provider: XIAOHONGSHU_SKILL_PROVIDER,
        path: SKILL_FILE,
        resourceBase: { kind: 'directory', path: SKILL_DIR },
        rank: BUNDLED_SKILL_RANK,
        locator: SKILL_FILE,
        ...sections === undefined ? {} : { metadata: { sections } },
      },
      content: body.trim(),
    }
  }
  return {
    name: XIAOHONGSHU_SKILL_PROVIDER,
    list: async () => [(await load()).candidate],
    get: async () => {
      const { candidate, content } = await load()
      return { ...candidate, content }
    },
  }
}
