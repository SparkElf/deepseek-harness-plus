// @ts-nocheck
/**
 * Provider metadata.sections surface (design B' ref-gating).
 *
 * The base disclosure coordinator reads `skills.get(...).metadata.sections`;
 * a provider definition without metadata falls back to whole-skill unlock
 * (the 0.6.76 regression: loading the skill jumped 12 → 33 visible tools and
 * the staged 22 / 26 checkpoints became unreachable). These tests drive the
 * real provider and project visibility through a fixture host implementing
 * the base contract: tool-level unlock keys, sections read from the provider
 * definition's metadata, ref-bound groups withheld until their reference is
 * read, and whole-skill groups unlocked by the skill load itself.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import {
  KNOWLEDGE_SKILL_DESCRIPTION,
  KNOWLEDGE_SKILL_INVOCATION,
  KNOWLEDGE_SKILL_NAME,
  KNOWLEDGE_SKILL_SUMMARY,
  MEMORY_SKILL_DESCRIPTION,
  MEMORY_SKILL_NAME,
  MEMORY_SKILL_SUMMARY,
  knowledgeBaseSkillProvider,
  skillFrontmatterMetadata,
} from '../src/index.ts'
import { DECLARED_TOOL_NAMES, TOOL_VISIBILITY, declareToolVisibility } from '../src/toolVisibility.ts'
import { createKnowledgeFileTools } from '../src/knowledgeTools.ts'
import { createKnowledgeGraphTools } from '../src/graphTools.ts'
import { createMemoryTools, createMemoryContextAlias } from '../src/memoryTools.ts'
import { createMemoryGuardianTools } from '../src/memoryGuardianTool.ts'
import { createMemoryRecordTools } from '../src/memoryRecordTool.ts'
import { createMemoryGovernanceTools } from '../src/memoryGovernanceTool.ts'
import { createManagementTools } from '../src/managementTools.ts'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The real tool set, built through the same factories `apply` uses. */
const toolDefinitions = () => [
  // `workflow_publish` is defined inline in index.ts; the declaration map is
  // keyed by name, so the definition only needs the name for this test.
  { name: 'workflow_publish' } as never,
  ...createKnowledgeFileTools({} as never),
  ...createManagementTools({} as never),
  ...createKnowledgeGraphTools({} as never),
  ...createMemoryTools({} as never),
  createMemoryContextAlias({} as never),
  ...createMemoryGuardianTools({} as never),
  ...createMemoryRecordTools({} as never),
  ...createMemoryGovernanceTools({} as never),
]

/** Read a skill's `sections` frontmatter entries straight from disk. */
const diskSections = (relativePath: string) => {
  const text = readFileSync(join(packageRoot, relativePath), 'utf8')
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(text)
  expect(match, `${relativePath} has frontmatter`).not.toBeNull()
  return parseYaml(match[1]).sections as Array<{ ref: string, tools: string[] }>
}

/**
 * Narrow one definition's metadata to its sections declaration, exactly as
 * the base coordinator's `readSections` does: malformed entries are skipped.
 */
const readSections = (metadata: Record<string, unknown> | undefined) => {
  const value = metadata?.sections
  if (!Array.isArray(value)) return []
  const sections: Array<{ ref: string, tools: string[] }> = []
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue
    const { ref, tools } = entry
    if (typeof ref !== 'string' || ref.length === 0 || !Array.isArray(tools)) continue
    if (!tools.every(tool => typeof tool === 'string' && tool.length > 0)) continue
    sections.push({ ref, tools })
  }
  return sections
}

/**
 * Fixture host: project the visible tool names for one session state under
 * the base disclosure contract. `keys` are canonical unlock keys
 * (`skill:<name>` / `ref:<skill>:<refPath>`); sections come from the supplied
 * provider's `get()` metadata, the same seam the base coordinator reads.
 */
const projectVisible = async (
  definitions: Array<{ name: string, group?: string, disclosure?: { default: string, unlockBy?: string[] } }>,
  keys: readonly string[],
  provider: { list: (options: object) => Promise<any[]>, get: (candidate: any, options: object) => Promise<any> },
): Promise<string[]> => {
  const unlocked = new Set(keys)
  const candidates = await provider.list({})
  const sections = new Map<string, Array<{ ref: string, tools: string[] }>>()
  for (const key of unlocked) {
    const skill = key.startsWith('skill:') ? key.slice('skill:'.length) : key.split(':')[1]
    if (sections.has(skill)) continue
    const candidate = candidates.find(entry => entry.name === skill)
    const definition = candidate === undefined ? undefined : await provider.get(candidate, {})
    sections.set(skill, readSections(definition?.metadata))
  }
  const isUnlocked = (tool: { name: string, group?: string, disclosure?: { unlockBy?: string[] } }) => {
    const group = tool.group
    const unlocks = (tool.disclosure?.unlockBy ?? []).map(entry => {
      if (entry.startsWith('skill:')) return { kind: 'skill', skill: entry.slice('skill:'.length) }
      const rest = entry.slice('ref:'.length)
      const separator = rest.indexOf(':')
      return { kind: 'ref', skill: rest.slice(0, separator), ref: rest.slice(separator + 1) }
    })
    for (const unlock of unlocks) {
      if (unlock.kind === 'ref') {
        if (unlocked.has(`ref:${unlock.skill}:${unlock.ref}`)) return true
        continue
      }
      if (!unlocked.has(`skill:${unlock.skill}`)) continue
      const bound = sections.get(unlock.skill) ?? []
      if (group !== undefined && bound.some(section => section.tools.includes(group))) continue
      return true
    }
    if (group !== undefined) {
      for (const [skill, bound] of sections) {
        for (const section of bound) {
          if (section.tools.includes(group) && unlocked.has(`ref:${skill}:${section.ref}`)) return true
        }
      }
    }
    return false
  }
  return definitions
    .filter(definition => {
      const rule = definition.disclosure
      if (rule === undefined || rule.default === 'visible') return true
      return isUnlocked(definition)
    })
    .map(definition => definition.name)
}

/** The 0.6.76 provider shape: catalog and body intact, no metadata anywhere. */
const metadatalessProvider = () => {
  const real = knowledgeBaseSkillProvider()
  return {
    list: async (options: object) => (await real.list(options)).map(({ metadata, ...rest }) => rest),
    get: async (candidate: any, options: object) => {
      const definition = await real.get(candidate, options)
      if (definition === undefined) return undefined
      const { metadata, ...rest } = definition
      return rest
    },
  }
}

const foreign = { name: 'other_plugin_tool' }
const definitions = () => [...declareToolVisibility(toolDefinitions()), foreign]
const ALWAYS_VISIBLE_COUNT = 5 // 5 retrieval entry points
const WORKFLOW_COUNT = 7
const KB_ADMIN_COUNT = 10
const KG_COUNT = 4
const KB_FILES_COUNT = 7
const MEM_WRITE_COUNT = 8

describe('provider exposes frontmatter sections as metadata', () => {
  it('list() candidates carry metadata.sections matching each SKILL.md frontmatter', async () => {
    const provider = knowledgeBaseSkillProvider()
    const candidates = await provider.list({})
    const byName = new Map(candidates.map(candidate => [candidate.name, candidate]))
    expect(byName.get(KNOWLEDGE_SKILL_NAME)?.metadata?.sections).toEqual(diskSections('SKILL.md'))
    expect(byName.get(MEMORY_SKILL_NAME)?.metadata?.sections).toEqual(diskSections('skills/memory/SKILL.md'))
  })

  it('get() definitions carry the same sections with content, summary, description and invocation unchanged', async () => {
    const provider = knowledgeBaseSkillProvider()
    const candidates = await provider.list({})
    const general = await provider.get(candidates.find(candidate => candidate.name === KNOWLEDGE_SKILL_NAME)!, {})
    expect(general?.metadata?.sections).toEqual(diskSections('SKILL.md'))
    expect(general?.content).toBe(readFileSync(join(packageRoot, 'SKILL.md'), 'utf8'))
    expect(general?.description).toBe(KNOWLEDGE_SKILL_DESCRIPTION)
    expect(general?.summary).toBe(KNOWLEDGE_SKILL_SUMMARY)
    expect(general?.invocation).toEqual(KNOWLEDGE_SKILL_INVOCATION)
    const memory = await provider.get(candidates.find(candidate => candidate.name === MEMORY_SKILL_NAME)!, {})
    expect(memory?.metadata?.sections).toEqual(diskSections('skills/memory/SKILL.md'))
    expect(memory?.content).toBe(readFileSync(join(packageRoot, 'skills/memory/SKILL.md'), 'utf8'))
    expect(memory?.description).toBe(MEMORY_SKILL_DESCRIPTION)
    expect(memory?.summary).toBe(MEMORY_SKILL_SUMMARY)
    expect(memory?.invocation).toEqual(KNOWLEDGE_SKILL_INVOCATION)
  })
})

describe('base ref-gating progression with the real provider metadata', () => {
  it('staged unlock: 5 → 15 on skill load → 19 on graph ref → 26 on a file ref → 33 on the workflow ref', async () => {
    const provider = knowledgeBaseSkillProvider()
    const initial = await projectVisible(definitions(), [], provider)
    expect(initial).toHaveLength(ALWAYS_VISIBLE_COUNT + 1)

    const skillLoaded = await projectVisible(definitions(), ['skill:knowledge-base'], provider)
    expect(skillLoaded).toHaveLength(ALWAYS_VISIBLE_COUNT + KB_ADMIN_COUNT + 1)
    expect(skillLoaded).toContain('kb_sync')
    expect(skillLoaded).not.toContain('kb_file_write')
    expect(skillLoaded).not.toContain('kg_add')
    expect(skillLoaded).not.toContain('workflow_publish')

    const graphRead = await projectVisible(definitions(), [
      'skill:knowledge-base',
      'ref:knowledge-base:references/graph.md',
    ], provider)
    expect(graphRead).toHaveLength(ALWAYS_VISIBLE_COUNT + KB_ADMIN_COUNT + KG_COUNT + 1)
    expect(graphRead).toContain('kg_add')
    expect(graphRead).not.toContain('kb_file_write')

    const fileRefRead = await projectVisible(definitions(), [
      'skill:knowledge-base',
      'ref:knowledge-base:references/graph.md',
      'ref:knowledge-base:references/organize.md',
    ], provider)
    expect(fileRefRead).toHaveLength(ALWAYS_VISIBLE_COUNT + KB_ADMIN_COUNT + KG_COUNT + KB_FILES_COUNT + 1)
    expect(fileRefRead).toContain('kb_file_write')
    expect(fileRefRead).toContain('kb_outline_save')
    expect(fileRefRead).not.toContain('memory_record')
    expect(fileRefRead).not.toContain('workflow_publish')

    const workflowRead = await projectVisible(definitions(), [
      'skill:knowledge-base',
      'ref:knowledge-base:references/workflow-plaza.md',
    ], provider)
    expect(workflowRead).toHaveLength(ALWAYS_VISIBLE_COUNT + KB_ADMIN_COUNT + WORKFLOW_COUNT + 1)
    expect(workflowRead).toContain('workflow_publish')
    expect(workflowRead).toContain('workflow_review_decide')
    expect(workflowRead).not.toContain('kb_file_write')
  })

  it('either file reference unlocks kb-files; summarize works without organize', async () => {
    const provider = knowledgeBaseSkillProvider()
    const summarizeOnly = await projectVisible(definitions(), [
      'skill:knowledge-base',
      'ref:knowledge-base:references/summarize.md',
    ], provider)
    expect(summarizeOnly).toContain('kb_file_write')
    expect(summarizeOnly).not.toContain('kg_add')
    expect(summarizeOnly).toHaveLength(ALWAYS_VISIBLE_COUNT + KB_ADMIN_COUNT + KB_FILES_COUNT + 1)
  })

  it('mem-write stays hidden until a memory reference is read, then the full surface is visible', async () => {
    const provider = knowledgeBaseSkillProvider()
    const memoryLoaded = await projectVisible(definitions(), [
      'skill:knowledge-base',
      'ref:knowledge-base:references/graph.md',
      'ref:knowledge-base:references/organize.md',
      'skill:memory',
    ], provider)
    expect(memoryLoaded).not.toContain('memory_record')
    expect(memoryLoaded).toHaveLength(ALWAYS_VISIBLE_COUNT + KB_ADMIN_COUNT + KG_COUNT + KB_FILES_COUNT + 1)

    const guardianRef = await projectVisible(definitions(), [
      'skill:knowledge-base',
      'ref:knowledge-base:references/graph.md',
      'ref:knowledge-base:references/organize.md',
      'skill:memory',
      'ref:memory:references/guardian.md',
      'ref:knowledge-base:references/workflow-plaza.md',
    ], provider)
    expect(guardianRef).toContain('memory_record')
    expect(guardianRef).toContain('memory_scenes')
    expect(guardianRef).toHaveLength(DECLARED_TOOL_NAMES.length + 1)

    const reorgRef = await projectVisible(definitions(), [
      'skill:memory',
      'ref:memory:references/reorg.md',
    ], provider)
    expect(reorgRef).toContain('memory_record')
  })
})

describe('whole-skill fallback when sections are absent', () => {
  it('a metadata-less provider (0.6.76 shape) jumps 5 → 33 on skill load', async () => {
    const provider = metadatalessProvider()
    const initial = await projectVisible(definitions(), [], provider)
    expect(initial).toHaveLength(ALWAYS_VISIBLE_COUNT + 1)
    const skillLoaded = await projectVisible(definitions(), ['skill:knowledge-base'], provider)
    expect(skillLoaded).toHaveLength(ALWAYS_VISIBLE_COUNT + KB_ADMIN_COUNT + KG_COUNT + KB_FILES_COUNT + WORKFLOW_COUNT + 1)
    expect(skillLoaded).toContain('kb_file_write')
    expect(skillLoaded).toContain('kg_add')
    expect(skillLoaded).not.toContain('memory_record')
  })

  it('a structurally malformed binding is skipped, leaving its group whole-skill', async () => {
    const provider = knowledgeBaseSkillProvider()
    const real = await provider.list({})
    // The base coordinator's readSections skips entries whose tools are not an
    // array; the skipped organize binding leaves kb-files whole-skill while the
    // well-formed graph binding still gates kg behind its reference.
    const brokenSections = [
      { ref: 'references/organize.md', tools: 'kb-files' },
      { ref: 'references/graph.md', tools: ['kg'] },
    ]
    const broken = {
      list: async () => real.map(candidate => candidate.name === KNOWLEDGE_SKILL_NAME
        ? { ...candidate, metadata: { sections: brokenSections } }
        : candidate),
      get: async (candidate: any) => {
        const definition = await provider.get(candidate, {})
        return candidate.name === KNOWLEDGE_SKILL_NAME
          ? { ...definition, metadata: { sections: brokenSections } }
          : definition
      },
    }
    const skillLoaded = await projectVisible(definitions(), ['skill:knowledge-base'], broken)
    expect(skillLoaded).toContain('kb_file_write')
    expect(skillLoaded).not.toContain('kg_add')
  })
})

describe('skillFrontmatterMetadata validation', () => {
  const withFrontmatter = (yaml: string) => `---\n${yaml}\n---\n\n# body\n`

  it('answers nothing without a frontmatter block', () => {
    expect(skillFrontmatterMetadata('# no frontmatter\n')).toEqual({})
    expect(skillFrontmatterMetadata('---\nname: x\n')).toEqual({})
    expect(skillFrontmatterMetadata('---\n: broken: yaml:\n---\n')).toEqual({})
  })

  it('keeps the author metadata block and composes validated sections into it', () => {
    const content = withFrontmatter([
      'name: demo',
      'metadata:',
      '  author: sparkelf',
      'sections:',
      '  - ref: references/a.md',
      '    tools: [kb-files]',
    ].join('\n'))
    expect(skillFrontmatterMetadata(content)).toEqual({
      metadata: { author: 'sparkelf', sections: [{ ref: 'references/a.md', tools: ['kb-files'] }] },
    })
  })

  it('drops the whole sections declaration when any entry is malformed', () => {
    for (const sections of [
      'sections: "not-an-array"',
      'sections:\n  - ref: references/a.md',
      'sections:\n  - tools: [kb-files]',
      'sections:\n  - ref: /absolute.md\n    tools: [kb-files]',
      'sections:\n  - ref: ../escape.md\n    tools: [kb-files]',
      'sections:\n  - ref: references/a.md\n    tools: [kb-files, 3]',
      'sections:\n  - ref: references/a.md\n    tools: [""]',
    ]) {
      const content = withFrontmatter(`name: demo\n${sections}`)
      expect(skillFrontmatterMetadata(content).metadata?.sections).toBeUndefined()
    }
  })

  it('accepts an empty sections array as a whole-skill declaration', () => {
    const content = withFrontmatter('name: demo\nsections: []')
    expect(skillFrontmatterMetadata(content)).toEqual({ metadata: { sections: [] } })
  })

  it('accepts an entry with an empty tools list, binding no group', () => {
    const content = withFrontmatter('name: demo\nsections:\n  - ref: references/a.md\n    tools: []')
    expect(skillFrontmatterMetadata(content)).toEqual({ metadata: { sections: [{ ref: 'references/a.md', tools: [] }] } })
  })

  it('ignores a non-object author metadata block but still keeps valid sections', () => {
    const content = withFrontmatter('name: demo\nmetadata: scalar\nsections:\n  - ref: references/a.md\n    tools: [kg]')
    expect(skillFrontmatterMetadata(content)).toEqual({ metadata: { sections: [{ ref: 'references/a.md', tools: ['kg'] }] } })
  })
})
