import assert from 'node:assert/strict'
import test from 'node:test'
import { parseSkillSections, sqlWorkbenchSkillProvider } from '../src/skill.ts'
import { registerSqlTools } from '../src/tools.ts'

test('every sql tool declares the hidden sql group unlocked by the skill', () => {
  const tools = new Map<string, { group?: string; disclosure?: unknown }>()
  registerSqlTools({
    tools: { register: (tool: { name: string }) => { tools.set(tool.name, tool); return () => {} } },
    approval: { request: async () => 'allowed-once' },
    credentials: { resolve: async () => undefined },
    logger: { info: () => {}, error: () => {} },
  } as never, {} as never)
  assert.ok(tools.size > 0)
  for (const tool of tools.values()) {
    assert.equal(tool.group, 'sql')
    assert.deepEqual(tool.disclosure, { default: 'hidden', unlockBy: ['skill:sql-workbench'] })
  }
})

test('the bundled skill exposes its sections metadata and reference binding', async () => {
  const provider = sqlWorkbenchSkillProvider()
  const [candidate] = await provider.list()
  assert.equal(candidate?.name, 'sql-workbench')
  assert.deepEqual(candidate?.metadata?.sections, [{ ref: 'references/tools.md', tools: ['sql'] }])
  const definition = await provider.get()
  assert.match(definition.content, /references\/tools\.md/)
  assert.deepEqual(definition.metadata?.sections, candidate?.metadata?.sections)
})

test('malformed sections declarations are dropped instead of unlocking a group', () => {
  assert.equal(parseSkillSections('name: x\nsections: "bad"'), undefined)
  assert.equal(parseSkillSections('name: x\nsections:\n  - ref: ../escape.md\n    tools: [sql]'), undefined)
  assert.equal(parseSkillSections('name: x\nsections: []')?.length, 0)
})