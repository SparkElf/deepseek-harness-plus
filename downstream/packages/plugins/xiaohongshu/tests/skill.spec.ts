import { describe, expect, it } from 'vitest'
import { parseSkillSections, xiaohongshuSkillProvider } from '../src/skill.ts'

describe('xiaohongshu skill disclosure', () => {
  it('exposes the skill sections binding and reference metadata', async () => {
    const provider = xiaohongshuSkillProvider()
    const [candidate] = await provider.list()
    expect(candidate?.name).toBe('xiaohongshu')
    expect(candidate?.provider).toBe('dsh-xiaohongshu')
    expect(candidate?.description).toContain('Xiaohongshu')
    expect(candidate?.metadata?.sections).toEqual([{ ref: 'references/tools.md', tools: ['xiaohongshu'] }])
    const definition = await provider.get()
    expect(definition.content).toContain('references/tools.md')
    expect(definition.content).toContain('xhs_captcha_solve')
    expect(definition.metadata?.sections).toEqual(candidate?.metadata?.sections)
  })

  it('drops malformed sections declarations', () => {
    expect(parseSkillSections('name: x\nsections:\n  - ref: references/tools.md\n    tools: [xiaohongshu]')?.length).toBe(1)
    expect(parseSkillSections('name: x\nsections:\n  - ref: /abs.md\n    tools: [xiaohongshu]')).toBeUndefined()
  })
})
