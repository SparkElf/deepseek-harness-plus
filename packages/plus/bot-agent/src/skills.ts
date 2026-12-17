/**
 * Bundled skill carrier: the agent-authoring and memory-task skills ship inside
 * this package so every DSH user who installs bot-agent gets agent configuration
 * and memory-task management guidance without depending on a repository
 * checkout.
 *
 * Catalog metadata is read from each skill's own frontmatter, keeping one
 * source of truth; the validated top-level `sections` declaration is exposed as
 * `metadata.sections` on both the catalog candidate and the loaded definition,
 * which is the shape the tool-disclosure coordinator reads to unlock the
 * `memory-task` tool group only after one of its bound references is read.
 *
 * @module @sparkelf/dsh-bot-agent/skills
 */
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  BUNDLED_SKILL_RANK,
  type SkillCandidate,
  type SkillDefinition,
  type SkillProvider,
  type SkillSection,
} from '@deepseek-ai/dsh-skill'

/** The bundled skills this carrier contributes; each directory name equals the skill name. */
export const SKILL_NAMES = ['agent-authoring', 'memory-task'] as const

/** One bundled skill name. */
export type BundledSkillName = typeof SKILL_NAMES[number]

/**
 * Absolute path of one bundled SKILL.md; `import.meta.url` is `lib/index.js` at runtime.
 * @param name - bundled skill whose instruction file to resolve.
 * @returns the skill file's absolute path.
 */
export function skillFile(name: BundledSkillName = 'agent-authoring'): string {
  return fileURLToPath(new URL(`../skills/${name}/SKILL.md`, import.meta.url))
}

/** Absolute directory of one bundled skill, the base for its `references/...` paths. */
function skillDirectory(name: BundledSkillName): string {
  return fileURLToPath(new URL(`../skills/${name}/`, import.meta.url))
}

/** Split a skill file into its frontmatter block and body. */
function splitFrontmatter(raw: string): { front: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  if (match === null) return { front: '', body: raw }
  return { front: match[1] ?? '', body: raw.slice(match[0].length) }
}

/** Read one simple frontmatter field such as `description` or `summary`. */
function frontmatterField(front: string, key: string): string | undefined {
  const line = new RegExp('^\\s*' + key + '\\s*:\\s*(.+?)\\s*$', 'mu').exec(front)
  return line?.[1]?.replace(/^['"]|['"]$/gu, '')
}

/** Whether a sections reference path stays inside the skill directory. */
function isSkillRelativeRefPath(ref: string): boolean {
  if (ref.length === 0 || ref.startsWith('/') || ref.startsWith('\\') || /^[a-zA-Z]:/u.test(ref) || ref.includes('\0')) return false
  return ref.split(/[\\/]/u).every(segment => segment.length > 0 && segment !== '.' && segment !== '..')
}

/**
 * Parse the frontmatter `sections` declaration from a skill's frontmatter.
 * Supports the subset the bundled skills use: a block list of `ref:` and
 * inline `tools: [group, ...]` entries. Malformed declarations are dropped, the
 * same conservative fallback the filesystem provider applies.
 */
function parseSections(front: string): SkillSection[] | undefined {
  const lines = front.split(/\r?\n/u)
  const start = lines.findIndex(line => /^sections\s*:/u.test(line))
  if (start === -1) return undefined
  const inline = lines[start]!.slice('sections:'.length).trim()
  if (inline === '[]') return []
  if (inline !== '') return undefined
  const sections: SkillSection[] = []
  let current: { ref?: string; tools?: string[] } | undefined
  const flush = (): boolean => {
    if (current === undefined) return true
    if (current.ref === undefined || current.tools === undefined) return false
    if (!isSkillRelativeRefPath(current.ref) || current.tools.length === 0) return false
    sections.push({ ref: current.ref, tools: current.tools })
    return true
  }
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    if (!/^\s/u.test(line)) break
    const refMatch = /^\s*-\s*ref\s*:\s*(.+?)\s*$/u.exec(line)
    if (refMatch !== null) {
      if (!flush()) return undefined
      current = { ref: refMatch[1]!.replace(/^['"]|['"]$/gu, '') }
      continue
    }
    const toolsMatch = /^\s*tools\s*:\s*\[(.*)\]\s*$/u.exec(line)
    if (toolsMatch !== null && current !== undefined) {
      const tools = toolsMatch[1]!.split(',').map(tool => tool.trim().replace(/^['"]|['"]$/gu, '')).filter(tool => tool !== '')
      if (tools.length === 0) return undefined
      current.tools = tools
      continue
    }
    return undefined
  }
  if (!flush()) return undefined
  return sections
}

/** Frontmatter metadata spread: validated `sections` exposed as `metadata.sections`. */
function metadataOf(front: string): { metadata?: Readonly<Record<string, unknown>> } {
  const sections = parseSections(front)
  return sections === undefined ? {} : { metadata: { sections } }
}

/**
 * The catalog entry, with metadata read from the skill's own frontmatter.
 * @param name - bundled skill name.
 * @returns one bundled candidate the skill center lists and opens.
 */
function candidateOf(name: BundledSkillName): SkillCandidate {
  const { front } = splitFrontmatter(readFileSync(skillFile(name), 'utf8'))
  const description = frontmatterField(front, 'description')
  if (description === undefined) throw new Error(`${name} SKILL.md frontmatter has no description`)
  const summary = frontmatterField(front, 'summary')
  return {
    name,
    path: skillFile(name),
    description,
    ...summary === undefined ? {} : { summary },
    ...metadataOf(front),
    invocation: { modelInvocable: true, userInvocable: true },
    provider: name,
    source: 'bundled',
    resourceBase: { kind: 'directory', path: skillDirectory(name) },
    rank: BUNDLED_SKILL_RANK,
    locator: skillFile(name),
  }
}

/**
 * Build the carrier's providers: one per skill so a bad file fails only that
 * skill's catalog entry.
 * @returns providers the skill registry lists and reads.
 */
export function createSkillProviders(): SkillProvider[] {
  return SKILL_NAMES.map((name): SkillProvider => {
    const candidate = candidateOf(name)
    return {
      name,
      list: () => Promise.resolve([candidate]),
      async get(): Promise<SkillDefinition> {
        const raw = await readFile(skillFile(name), 'utf8')
        const { front, body } = splitFrontmatter(raw)
        return {
          name: candidate.name,
          description: candidate.description,
          ...candidate.summary === undefined ? {} : { summary: candidate.summary },
          ...metadataOf(front),
          invocation: candidate.invocation,
          provider: candidate.provider,
          source: candidate.source,
          path: skillFile(name),
          resourceBase: { kind: 'directory', path: skillDirectory(name) },
          content: body.trim(),
        }
      },
    }
  })
}