// @ts-nocheck
/**
 * Visibility declaration surface (design B' §5.2 + R2).
 *
 * The base-layer coordinator is not merged yet, so the projection tests run
 * against a fixture host that implements the agreed contract: hidden groups
 * start denied, a loaded skill unlocks its whole-skill groups, a read
 * reference unlocks the groups its `sections` entry binds, guardian sessions
 * skip the mask, and an undeclared definition stays visible. When the base
 * patch lands, the same declarations are exercised against the real host.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import {
  DECLARED_TOOL_NAMES,
  TOOL_VISIBILITY,
  VISIBILITY_GROUPS,
  createDisclosureExemptions,
  declareToolVisibility,
} from '../src/toolVisibility.ts'
import { KB_TOOL_ACCESS, createToolDisclosure, type ToolRegistryLike } from '../src/toolDisclosure.ts'
import { createKnowledgeFileTools } from '../src/knowledgeTools.ts'
import { createKnowledgeGraphTools } from '../src/graphTools.ts'
import { createMemoryTools, createMemoryContextAlias } from '../src/memoryTools.ts'
import { createMemoryGuardianTools } from '../src/memoryGuardianTool.ts'
import { createMemoryRecordTools } from '../src/memoryRecordTool.ts'
import { createMemoryGovernanceTools } from '../src/memoryGovernanceTool.ts'
import {
  DEFAULT_DSH_PERMISSIONS,
  createManagementTools,
  type ManagementContext,
} from '../src/managementTools.ts'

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

/** Read a skill's `sections` frontmatter entries. */
const skillSections = (relativePath: string) => {
  const text = readFileSync(join(packageRoot, relativePath), 'utf8')
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(text)
  expect(match, `${relativePath} has frontmatter`).not.toBeNull()
  const frontmatter = parseYaml(match[1])
  return frontmatter.sections as Array<{ ref: string, tools: string[] }>
}

const kbSections = skillSections('SKILL.md')
const memorySections = skillSections('skills/memory/SKILL.md')
const sectionsBySkill = { 'knowledge-base': kbSections, memory: memorySections }

/**
 * Fixture host: project the visible tool names for one session state under
 * the agreed disclosure contract. `readRefs` entries pair a skill with the
 * skill-relative reference path the model read.
 */
const projectVisible = (
  definitions: Array<{ name: string, group?: string, disclosure?: { default: string, unlockBy?: string[] } }>,
  state: { loadedSkills?: string[], readRefs?: Array<{ skill: string, ref: string }>, guardian?: boolean } = {},
): string[] => {
  if (state.guardian === true) return definitions.map(definition => definition.name)
  const unlocked = new Set<string>()
  for (const skill of state.loadedSkills ?? []) {
    const skillId = `skill:${skill}`
    const sections = sectionsBySkill[skill] ?? []
    const refBound = new Set(sections.flatMap(section => section.tools))
    for (const definition of definitions) {
      const rule = definition.disclosure
      if (rule === undefined || definition.group === undefined) continue
      // Whole-skill groups: in unlockBy, absent from every sections entry.
      if ((rule.unlockBy ?? []).includes(skillId) && !refBound.has(definition.group)) {
        unlocked.add(definition.group)
      }
    }
    for (const section of sections) {
      if ((state.readRefs ?? []).some(read => read.skill === skill && read.ref === section.ref)) {
        for (const group of section.tools) unlocked.add(group)
      }
    }
  }
  return definitions
    .filter(definition => {
      const rule = definition.disclosure
      if (rule === undefined) return true // undeclared → conservative visible
      if (rule.default === 'visible') return true
      return definition.group !== undefined && unlocked.has(definition.group)
    })
    .map(definition => definition.name)
}

const ALL_PERMISSIONS = [...new Set(Object.values(DEFAULT_DSH_PERMISSIONS).flat())]

/** A global admin holding every key, so the permission pass registers all. */
const adminContext = (): ManagementContext => ({
  userId: 'u1',
  roleCodes: ['SUPER_ADMIN'],
  permissions: [...ALL_PERMISSIONS],
  dataScope: { all: true, self: true, departmentCodes: [] },
  review: { canReview: true, canReviewGlobal: true, canManagePermissions: true, departments: [] },
})

describe('tool visibility declarations', () => {
  it('declares every registered tool exactly once, with no drift against the permission map', () => {
    const definitions = toolDefinitions()
    const declared = declareToolVisibility(definitions)
    expect(declared).toHaveLength(definitions.length)
    expect(new Set(DECLARED_TOOL_NAMES)).toEqual(new Set(Object.keys(KB_TOOL_ACCESS)))
    for (const definition of declared) {
      const declaration = TOOL_VISIBILITY[definition.name]
      expect(definition.group).toBe(declaration.group)
      expect(definition.disclosure).toEqual(declaration.disclosure)
      expect(VISIBILITY_GROUPS).toContain(definition.group)
    }
  })

  it('keeps only retrieval entry points visible; every other group hides behind its skill', () => {
    const visible = DECLARED_TOOL_NAMES.filter(name => TOOL_VISIBILITY[name].disclosure.default === 'visible')
    expect(visible.sort()).toEqual([
      'kb_chunk_get', 'kb_outline', 'kb_search', 'memory_context', 'memory_search',
    ])
    for (const name of DECLARED_TOOL_NAMES) {
      const { group, disclosure } = TOOL_VISIBILITY[name]
      if (disclosure.default === 'visible') {
        expect(disclosure.unlockBy).toBeUndefined()
        continue
      }
      const expectedSkill = group === 'mem-write' ? 'skill:memory' : 'skill:knowledge-base'
      expect(disclosure.unlockBy).toEqual([expectedSkill])
    }
  })

  it('groups the graph, file, admin and guardian-write surfaces as designed', () => {
    const namesIn = (group: string) => DECLARED_TOOL_NAMES.filter(name => TOOL_VISIBILITY[name].group === group).sort()
    expect(namesIn('kg')).toEqual(['kg_add', 'kg_del', 'kg_get', 'kg_set'])
    expect(namesIn('kb-files')).toEqual([
      'kb_file_delete', 'kb_file_extract', 'kb_file_mkdir', 'kb_file_move', 'kb_file_write',
      'kb_outline_rewrite', 'kb_outline_save',
    ])
    expect(namesIn('mem-write')).toEqual([
      'memory_agents_md', 'memory_guardian_run', 'memory_guardian_send', 'memory_migrate',
      'memory_promote_sop', 'memory_record', 'memory_rule_governance', 'memory_scenes',
    ])
    expect(namesIn('kb-admin')).toContain('kb_vectorize')
    expect(namesIn('kb-admin')).not.toContain('workflow_publish')
    expect(namesIn('kb-admin')).toHaveLength(10)
    expect(namesIn('workflow')).toEqual([
      'workflow_list', 'workflow_publish', 'workflow_review_decide', 'workflow_review_list',
      'workflow_review_scan', 'workflow_unpublish', 'workflow_update',
    ])
  })

  it('refuses drift in either direction at assembly time', () => {
    expect(() => declareToolVisibility([{ name: 'not_a_kb_tool' } as never])).toThrow(/no declaration for not_a_kb_tool/u)
    expect(() => declareToolVisibility(toolDefinitions().slice(1))).toThrow(/declaration without a tool/u)
    const duplicate = [...toolDefinitions(), { name: 'kb_search' } as never]
    expect(() => declareToolVisibility(duplicate)).toThrow(/duplicate definition for kb_search/u)
  })

  it('carries the declarations through the permission coordinator into the registry', async () => {
    const registered = new Map<string, { group?: string, disclosure?: unknown }>()
    const registry: ToolRegistryLike = {
      register: definition => {
        registered.set(definition.name, definition)
        return () => registered.delete(definition.name)
      },
    }
    const coordinator = createToolDisclosure({
      tools: declareToolVisibility(toolDefinitions()),
      registry,
      resolveContext: async () => adminContext(),
    })
    await coordinator.syncToolDisclosure()
    expect(registered.size).toBe(DECLARED_TOOL_NAMES.length)
    for (const [name, definition] of registered) {
      expect(definition.group).toBe(TOOL_VISIBILITY[name].group)
      expect(definition.disclosure).toEqual(TOOL_VISIBILITY[name].disclosure)
    }
    coordinator.dispose()
  })
})

describe('SKILL.md sections frontmatter', () => {
  it('binds only declared groups to existing references, matching each group\'s unlock skill', () => {
    for (const [skill, sections] of Object.entries(sectionsBySkill)) {
      expect(sections.length).toBeGreaterThan(0)
      const refs = sections.map(section => section.ref)
      expect(new Set(refs).size).toBe(refs.length)
      for (const section of sections) {
        expect(section.ref).toMatch(/^references\/[\w-]+\.md$/u)
        expect(() => readFileSync(join(packageRoot, skill === 'memory' ? 'skills/memory' : '.', section.ref), 'utf8')).not.toThrow()
        expect(section.tools.length).toBeGreaterThan(0)
        for (const group of section.tools) {
          expect(VISIBILITY_GROUPS).toContain(group)
          const members = DECLARED_TOOL_NAMES.filter(name => TOOL_VISIBILITY[name].group === group)
          expect(members.length).toBeGreaterThan(0)
          for (const name of members) {
            expect(TOOL_VISIBILITY[name].disclosure.unlockBy).toContain(`skill:${skill}`)
          }
        }
      }
    }
  })

  it('binds the graph group to graph.md, the file group to the file refs, and the guardian write group to the memory refs', () => {
    expect(kbSections).toEqual([
      { ref: 'references/organize.md', tools: ['kb-files'] },
      { ref: 'references/summarize.md', tools: ['kb-files'] },
      { ref: 'references/graph.md', tools: ['kg'] },
      { ref: 'references/workflow-plaza.md', tools: ['workflow'] },
    ])
    expect(memorySections).toEqual([
      { ref: 'references/guardian.md', tools: ['mem-write'] },
      { ref: 'references/reorg.md', tools: ['mem-write'] },
    ])
    // kb-admin stays a whole-skill group: unlocked by loading the skill itself.
    expect(kbSections.flatMap(section => section.tools)).not.toContain('kb-admin')
  })
})

describe('fixture host projection (base-layer contract)', () => {
  const foreign = { name: 'other_plugin_tool' }
  const definitions = () => [...declareToolVisibility(toolDefinitions()), foreign]
  const entryPoints = ['kb_search', 'kb_chunk_get', 'kb_outline', 'memory_search', 'memory_context']
  const workflowNames = [
    'workflow_list', 'workflow_publish', 'workflow_update', 'workflow_unpublish',
    'workflow_review_list', 'workflow_review_scan', 'workflow_review_decide',
  ]
  const alwaysVisible = [...entryPoints]

  it('default session: only the entry points and undeclared tools are visible', () => {
    const visible = projectVisible(definitions())
    expect(visible.sort()).toEqual([...alwaysVisible, 'other_plugin_tool'].sort())
  })

  it('loading the knowledge-base skill unlocks the whole-skill admin group, not the ref-bound groups', () => {
    const visible = projectVisible(definitions(), { loadedSkills: ['knowledge-base'] })
    expect(visible).toContain('kb_sync')
    expect(visible).not.toContain('kb_file_write')
    expect(visible).not.toContain('kg_add')
    expect(visible).not.toContain('workflow_publish')
    expect(visible).toHaveLength(alwaysVisible.length + 10 + 1)
  })

  it('reading workflow-plaza.md unlocks the workflow plaza group', () => {
    const visible = projectVisible(definitions(), {
      loadedSkills: ['knowledge-base'],
      readRefs: [{ skill: 'knowledge-base', ref: 'references/workflow-plaza.md' }],
    })
    expect(visible).toContain('workflow_publish')
    expect(visible).toContain('workflow_review_decide')
    expect(visible).toHaveLength(alwaysVisible.length + 10 + workflowNames.length + 1)
  })

  it('reading graph.md unlocks only the kg group; reading a file ref unlocks kb-files', () => {
    const graphOnly = projectVisible(definitions(), {
      loadedSkills: ['knowledge-base'],
      readRefs: [{ skill: 'knowledge-base', ref: 'references/graph.md' }],
    })
    expect(graphOnly).toContain('kg_add')
    expect(graphOnly).not.toContain('kb_file_write')
    const filesToo = projectVisible(definitions(), {
      loadedSkills: ['knowledge-base'],
      readRefs: [
        { skill: 'knowledge-base', ref: 'references/graph.md' },
        { skill: 'knowledge-base', ref: 'references/organize.md' },
      ],
    })
    expect(filesToo).toContain('kb_file_write')
    expect(filesToo).toContain('kb_outline_save')
    expect(filesToo).toHaveLength(alwaysVisible.length + 10 + 4 + 7 + 1)
  })

  it('mem-write stays hidden until a memory reference is read, even with the skill loaded', () => {
    const skillOnly = projectVisible(definitions(), { loadedSkills: ['memory'] })
    expect(skillOnly).not.toContain('memory_record')
    const withGuardianRef = projectVisible(definitions(), {
      loadedSkills: ['memory'],
      readRefs: [{ skill: 'memory', ref: 'references/guardian.md' }],
    })
    expect(withGuardianRef).toContain('memory_record')
    expect(withGuardianRef).toContain('memory_scenes')
    expect(withGuardianRef).toHaveLength(alwaysVisible.length + 8 + 1)
  })

  it('a guardian session keeps the full surface; undeclared tools are never masked', () => {
    const all = projectVisible(definitions(), { guardian: true })
    expect(all).toHaveLength(DECLARED_TOOL_NAMES.length + 1)
    expect(all).toContain('memory_record')
    expect(all).toContain('kg_del')
    expect(projectVisible([foreign])).toEqual(['other_plugin_tool'])
  })
})

describe('guardian exemption seam', () => {
  it('exempts exactly the durable guardian session ids', async () => {
    const exemptions = createDisclosureExemptions(async () => ['guardian-1', 'guardian-2'])
    expect(await exemptions.isExempt('guardian-1')).toBe(true)
    expect(await exemptions.isExempt('guardian-2')).toBe(true)
    expect(await exemptions.isExempt('ordinary-session')).toBe(false)
    const none = createDisclosureExemptions(async () => [])
    expect(await none.isExempt('guardian-1')).toBe(false)
  })
})
