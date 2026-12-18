import { describe, expect, it } from 'vitest'
import { bilibiliSkillProvider, parseSkillSections } from '../src/skill.ts'

describe('bilibili skill disclosure', () => {
  it('exposes the skill sections binding and reference metadata', async () => {
    const provider = bilibiliSkillProvider()
    const [candidate] = await provider.list()
    expect(candidate?.name).toBe('bilibili')
    expect(candidate?.provider).toBe('dsh-bilibili')
    expect(candidate?.description).toContain('Bilibili')
    expect(candidate?.metadata?.sections).toEqual([{ ref: 'references/tools.md', tools: ['bilibili'] }])
    const definition = await provider.get()
    expect(definition.content).toContain('references/tools.md')
    expect(definition.content).toContain('bb_search_videos')
    expect(definition.metadata?.sections).toEqual(candidate?.metadata?.sections)
  })

  it('drops malformed sections declarations', () => {
    expect(parseSkillSections('name: x\nsections:\n  - ref: references/tools.md\n    tools: [bilibili]')?.length).toBe(1)
    expect(parseSkillSections('name: x\nsections:\n  - ref: /abs.md\n    tools: [bilibili]')).toBeUndefined()
  })
})
