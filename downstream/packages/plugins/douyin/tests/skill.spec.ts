import { describe, expect, it } from 'vitest'
import { douyinSkillProvider, parseSkillSections } from '../src/skill.ts'

describe('douyin skill disclosure', () => {
  it('exposes the skill sections binding and reference metadata', async () => {
    const provider = douyinSkillProvider()
    const [candidate] = await provider.list()
    expect(candidate?.name).toBe('douyin')
    expect(candidate?.provider).toBe('dsh-douyin')
    expect(candidate?.description).toContain('Douyin')
    expect(candidate?.metadata?.sections).toEqual([{ ref: 'references/tools.md', tools: ['douyin'] }])
    const definition = await provider.get()
    expect(definition.content).toContain('references/tools.md')
    expect(definition.metadata?.sections).toEqual(candidate?.metadata?.sections)
  })

  it('drops malformed sections declarations', () => {
    expect(parseSkillSections('name: x\nsections:\n  - ref: references/tools.md\n    tools: [douyin]')?.length).toBe(1)
    expect(parseSkillSections('name: x\nsections:\n  - ref: /abs.md\n    tools: [douyin]')).toBeUndefined()
  })
})