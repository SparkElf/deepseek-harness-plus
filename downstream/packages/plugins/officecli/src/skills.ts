import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  BUNDLED_SKILL_RANK,
  type SkillCandidate,
  type SkillDefinition,
  type SkillProvider,
} from '@deepseek-ai/dsh-skill'

/**
 * The four exposed OfficeCLI carrier skills, using the names the official CLI
 * accepts for `officecli load_skill <name>`. They all ship in this package
 * because the OfficeCLI binary is already the plugin's dependency: a separate
 * skill package would pin the same binary twice and still need this tool to do
 * any work. Genre guides (academic-paper, word-form, financial-model,
 * pitch-deck, morph-ppt) are references inside the carriers rather than
 * independent catalog entries; `load_skill` still answers with their text.
 */
export const BUNDLED_SKILLS = [
  'word',
  'excel',
  'pptx',
  'data-dashboard',
] as const

export type BundledSkillName = (typeof BUNDLED_SKILLS)[number]

/**
 * Genre guides retired from independent exposure, mapped to the carrier
 * reference that preserves their full rules. `officecli load_skill <genre>`
 * resolves through this map so existing CLI entry points keep working.
 */
export const GENRE_REFERENCES = {
  'academic-paper': 'word/references/academic-paper.md',
  'word-form': 'word/references/word-form.md',
  'financial-model': 'excel/references/financial-model.md',
  'pitch-deck': 'pptx/references/pitch-deck.md',
  'morph-ppt': 'pptx/references/morph-ppt.md',
} as const

export type GenreReferenceName = keyof typeof GENRE_REFERENCES

const INVOCATION = { modelInvocable: true, userInvocable: true } as const

/** Absolute path of one bundled SKILL.md; `import.meta.url` is `lib/index.js` at runtime. */
export function skillFile(name: BundledSkillName): string {
  return fileURLToPath(new URL(`../skills/${name}/SKILL.md`, import.meta.url))
}

/** Absolute path of one retired genre's carrier reference. */
export function genreReferenceFile(name: GenreReferenceName): string {
  return fileURLToPath(new URL(`../skills/${GENRE_REFERENCES[name]}`, import.meta.url))
}

/** Absolute directory of one bundled skill, used as the base for `references/...` paths. */
function skillDirectory(name: BundledSkillName): string {
  return fileURLToPath(new URL(`../skills/${name}/`, import.meta.url))
}

/** Split a skill file into its frontmatter block and body. */
function splitFrontmatter(raw: string): { front: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  if (match === null) return { front: '', body: raw }
  return { front: match[1] ?? '', body: raw.slice(match[0].length) }
}

/** Read one simple frontmatter field such as `description`. */
function frontmatterField(front: string, key: string): string | undefined {
  const line = new RegExp('^\\s*' + key + '\\s*:\\s*(.+?)\\s*$', 'mu').exec(front)
  return line?.[1]?.replace(/^['"]|['"]$/gu, '')
}

function descriptionOf(name: BundledSkillName): string {
  const raw = readFileSync(skillFile(name), 'utf8')
  const description = frontmatterField(splitFrontmatter(raw).front, 'description')
  if (description === undefined) throw new Error(`${name} SKILL.md frontmatter has no description`)
  return description
}

/** Read the optional one-line `summary` the skill center shows in place of the routing description. */
function summaryOf(name: BundledSkillName): string | undefined {
  const raw = readFileSync(skillFile(name), 'utf8')
  return frontmatterField(splitFrontmatter(raw).front, 'summary')
}

/** One reference-bound tool group from a skill's frontmatter `sections` declaration. */
export interface SkillSectionMetadata {
  /** Skill-relative reference path, such as `references/officecli-tools.md`. */
  readonly ref: string
  /** Tool groups unlocked when that reference is read. */
  readonly tools: readonly string[]
}

/** Whether a sections reference path stays inside its skill directory. */
function isSkillRelativeRef(ref: string): boolean {
  if (ref.length === 0 || ref.startsWith('/') || ref.startsWith('\\') || /^[a-zA-Z]:/.test(ref) || ref.includes('\0')) return false
  return ref.split(/[\\/]/).every(segment => segment.length > 0 && segment !== '.' && segment !== '..')
}

/** Unquote one simple YAML scalar. */
function unquote(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

/**
 * Parse the top-level `sections` declaration from skill frontmatter.
 * Malformed declarations are dropped, leaving the group whole-skill.
 * @param front - frontmatter text without the `---` fences.
 * @returns validated sections, or undefined when absent or malformed.
 */
export function parseSkillSections(front: string): readonly SkillSectionMetadata[] | undefined {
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
      if (raw.trim() !== '' && (values.length !== parts.length || parts.some(part => part.trim() === ''))) return undefined
      current.tools = values
      continue
    }
    return undefined
  }
  if (current !== undefined) entries.push(current)
  const sections: SkillSectionMetadata[] = []
  for (const entry of entries) {
    if (entry.ref === undefined || !isSkillRelativeRef(entry.ref) || entry.tools === undefined) return undefined
    if (!entry.tools.every(tool => tool.length > 0)) return undefined
    sections.push({ ref: entry.ref, tools: entry.tools })
  }
  return sections
}

/** Frontmatter metadata a candidate or definition exposes to the skill registry. */
function metadataOf(raw: string): { readonly metadata?: Readonly<Record<string, unknown>> } {
  const sections = parseSkillSections(splitFrontmatter(raw).front)
  return sections === undefined ? {} : { metadata: { sections } }
}

/**
 * A catalog entry with the optional display summary.
 *
 * The registry carries `summary` newer than this package's peer floor, so the
 * field is declared structurally here: the plugin compiles against both the
 * floor and the current registry, and an older registry ignores the field.
 */
type BundledCandidate = SkillCandidate & { readonly summary?: string }

function candidateOf(name: BundledSkillName): BundledCandidate {
  const summary = summaryOf(name)
  const metadata = metadataOf(readFileSync(skillFile(name), 'utf8'))
  return {
    name,
    path: skillFile(name),
    description: descriptionOf(name),
    ...summary === undefined ? {} : { summary },
    ...metadata,
    invocation: INVOCATION,
    provider: `officecli-${name}`,
    source: 'bundled',
    resourceBase: { kind: 'directory', path: skillDirectory(name) },
    rank: BUNDLED_SKILL_RANK,
    locator: skillFile(name),
  }
}

/** Build one provider per exposed skill so a bad file fails only that skill's catalog entry. */
export function createSkillProviders(): SkillProvider[] {
  return BUNDLED_SKILLS.map((name) => {
    const candidate = candidateOf(name)
    return {
      name: `officecli-${name}`,
      list: () => Promise.resolve([candidate]),
      async get(): Promise<SkillDefinition> {
        const raw = await readFile(skillFile(name), 'utf8')
        return {
          name: candidate.name,
          path: candidate.path,
          description: candidate.description,
          ...candidate.summary !== undefined ? { summary: candidate.summary } : {},
          invocation: candidate.invocation,
          provider: candidate.provider,
          source: candidate.source,
          resourceBase: candidate.resourceBase,
          ...metadataOf(raw),
          content: splitFrontmatter(raw).body.trim(),
        }
      },
    }
  })
}

/**
 * Resolve `officecli load_skill <name>` to this package's customized text.
 *
 * The binary ships the upstream SKILL.md unchanged, so letting that subcommand
 * through would bypass the GB/T 9704 and Wanxiang-brand rules the DSH skill body
 * adds. Returning the bundled file keeps both entry points on the same text.
 * Retired genre names resolve to their carrier reference, so the CLI entry
 * point survives the exposure consolidation.
 *
 * @param command - argv passed to the officecli tool.
 * @returns the bundled SKILL.md or genre reference when the command names one, otherwise undefined.
 */
export function bundledSkillText(command: readonly string[]): string | undefined {
  if (command[0] !== 'load_skill') return undefined
  const requested = command[1]
  if (requested === undefined) return undefined
  if ((BUNDLED_SKILLS as readonly string[]).includes(requested)) {
    return readFileSync(skillFile(requested as BundledSkillName), 'utf8').trim()
  }
  if (Object.hasOwn(GENRE_REFERENCES, requested)) {
    return readFileSync(genreReferenceFile(requested as GenreReferenceName), 'utf8').trim()
  }
  return undefined
}