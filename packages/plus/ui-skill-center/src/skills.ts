/**
 * Bundled skill carrier: the skill-authoring meta-skill ships inside this
 * package so every DSH user who installs the skill center gets the skill
 * writing standard without depending on a repository checkout.
 *
 * Catalog metadata is read from the skill's own frontmatter, keeping one
 * source of truth; `get()` serves the instruction body with the frontmatter
 * removed, matching the registry's filesystem provider contract.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/skills
 */
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { BUNDLED_SKILL_RANK, type SkillCandidate, type SkillDefinition, type SkillProvider } from '@deepseek-ai/dsh-skill'

/** The one skill this carrier contributes; the directory name equals the skill name. */
const SKILL_NAME = 'skill-authoring'

/** Absolute path of the bundled SKILL.md; `import.meta.url` is `lib/index.js` at runtime. */
export function skillFile(): string {
  return fileURLToPath(new URL(`../skills/${SKILL_NAME}/SKILL.md`, import.meta.url))
}

/** Absolute directory of the bundled skill, the base for its `references/...` paths. */
function skillDirectory(): string {
  return fileURLToPath(new URL(`../skills/${SKILL_NAME}/`, import.meta.url))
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

/**
 * The catalog entry, with metadata read from the skill's own frontmatter.
 * @returns one bundled candidate the skill center lists and opens.
 */
function candidateOf(): SkillCandidate {
  const { front } = splitFrontmatter(readFileSync(skillFile(), 'utf8'))
  const description = frontmatterField(front, 'description')
  if (description === undefined) throw new Error(`${SKILL_NAME} SKILL.md frontmatter has no description`)
  const summary = frontmatterField(front, 'summary')
  return {
    name: SKILL_NAME,
    path: skillFile(),
    description,
    ...summary === undefined ? {} : { summary },
    invocation: { modelInvocable: true, userInvocable: true },
    provider: SKILL_NAME,
    source: 'bundled',
    resourceBase: { kind: 'directory', path: skillDirectory() },
    rank: BUNDLED_SKILL_RANK,
    locator: skillFile(),
  }
}

/**
 * Build the carrier's providers: one per skill so a bad file fails only that
 * skill's catalog entry.
 * @returns providers the skill registry lists and reads.
 */
export function createSkillProviders(): SkillProvider[] {
  const candidate = candidateOf()
  return [{
    name: SKILL_NAME,
    list: () => Promise.resolve([candidate]),
    async get(): Promise<SkillDefinition> {
      const raw = await readFile(skillFile(), 'utf8')
      return {
        name: candidate.name,
        description: candidate.description,
        ...candidate.summary === undefined ? {} : { summary: candidate.summary },
        invocation: candidate.invocation,
        provider: candidate.provider,
        source: candidate.source,
        path: skillFile(),
        resourceBase: { kind: 'directory', path: skillDirectory() },
        content: splitFrontmatter(raw).body.trim(),
      }
    },
  }]
}
