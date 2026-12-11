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
  return {
    name,
    path: skillFile(name),
    description: descriptionOf(name),
    ...summary === undefined ? {} : { summary },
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