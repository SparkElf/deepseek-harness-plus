import { describe, expect, it } from 'vitest'
import { parseSkillSections, wechatSkillProvider } from '../src/skill.ts'

describe('wechat skill disclosure', () => {
  it('exposes the skill sections binding and reference metadata', async () => {
    const provider = wechatSkillProvider()
    const [candidate] = await provider.list()
    expect(candidate?.name).toBe('wechat')
    expect(candidate?.metadata?.sections).toEqual([{ ref: 'references/tools.md', tools: ['wechat'] }])
    const definition = await provider.get()
    expect(definition.content).toContain('references/tools.md')
    expect(definition.metadata?.sections).toEqual(candidate?.metadata?.sections)
  })

  it('drops malformed sections declarations', () => {
    expect(parseSkillSections('name: x\nsections:\n  - ref: references/tools.md\n    tools: [wechat]').length).toBe(1)
    expect(parseSkillSections('name: x\nsections:\n  - ref: /abs.md\n    tools: [wechat]')).toBeUndefined()
  })
})