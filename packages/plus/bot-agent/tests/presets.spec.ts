import { describe, expect, it } from 'vitest'
import { stringifyEntryYaml } from '@deepseek-ai/cordis-plugin-include'
import { brandString } from '@deepseek-ai/dsh-brand'
import { botPersonaPrefix, buildBotPreset } from '../src/presets.ts'
import { botSchema, type Bot, type BotId } from '../src/storage.ts'

const bot = (preset: Partial<Bot['preset']> = {}, over: Partial<Bot> = {}): Bot => botSchema.parse({
  id: 'bot-x', name: 'X', avatar: 'a', createdAt: 0,
  preset: { identity: '', duties: '', workStyle: '', replyStyle: '', ...preset },
  ...over,
})

const doc = (plugins: unknown[]) => ({ agentPreset: 'base', content: stringifyEntryYaml(plugins, { lineWidth: -1 }) })

describe('botPersonaPrefix', () => {
  it('keeps the base prefix when the identity is empty', () => {
    expect(botPersonaPrefix(bot(), 'BASE {{model}}')).toBe('BASE {{model}}')
  })

  it('composes identity and the non-empty prose fields as labelled sections', () => {
    const prefix = botPersonaPrefix(bot({ identity: 'I am X', duties: 'D', replyStyle: 'R' }), 'BASE')
    expect(prefix).toBe('I am X\n\nDuties:\nD\n\nReply style:\nR')
  })

  it('omits empty sections', () => {
    expect(botPersonaPrefix(bot({ identity: 'I am X', workStyle: 'W' }), 'BASE')).toBe('I am X\n\nWork style:\nW')
  })
})

describe('buildBotPreset', () => {
  it('replaces the persona prefix and keeps the other rows', () => {
    const definition = buildBotPreset(doc([
      { name: '@deepseek-ai/dsh-persona', config: { prefix: 'BASE {{model}}' } },
      { name: 'tool-row', config: { keep: 1 } },
    ]), bot({ identity: 'I am X' }))
    expect(definition.id).toBe('bot-x')
    expect(definition.name).toBe('X')
    expect(definition.plugins[0]).toMatchObject({ name: '@deepseek-ai/dsh-persona', config: { prefix: 'I am X' } })
    expect(definition.plugins[1]).toMatchObject({ name: 'tool-row', config: { keep: 1 } })
  })

  it('round-trips !!js expressions and groups losslessly', () => {
    const definition = buildBotPreset(doc([
      { name: '@deepseek-ai/dsh-persona', config: { prefix: 'BASE' } },
      { name: 'conditional', disabled: { __jsExpr: 'process.platform === "win32"' } },
      { name: 'grp', group: true, config: [{ name: 'child', config: { n: 2 } }] },
    ]), bot({ identity: 'X' }))
    expect(definition.plugins[1]).toMatchObject({ name: 'conditional', disabled: { __jsExpr: 'process.platform === "win32"' } })
    expect(definition.plugins[2]).toMatchObject({ name: 'grp', group: true, config: [{ name: 'child', config: { n: 2 } }] })
  })

  it('finds a persona nested in a group', () => {
    const definition = buildBotPreset(doc([
      { name: 'grp', group: true, config: [{ name: '@deepseek-ai/dsh-persona', config: { prefix: 'NESTED' } }] },
    ]), bot({ identity: 'X' }))
    const group = definition.plugins[0] as { config: { config: { prefix: string } }[] }
    expect(group.config[0]!.config.prefix).toBe('X')
  })

  it('inserts a persona row when the base declares none', () => {
    const definition = buildBotPreset(doc([{ name: 'tool-row' }]), bot({ identity: 'X' }))
    expect(definition.plugins[0]).toMatchObject({ name: '@deepseek-ai/dsh-persona', config: { prefix: 'X' } })
    expect(definition.plugins[1]).toMatchObject({ name: 'tool-row' })
  })

  it('describes the preset with the retrieval summary, then duties, then name', () => {
    expect(buildBotPreset(doc([]), bot({}, { retrievalSummary: 'S' })).description).toBe('S')
    expect(buildBotPreset(doc([]), bot({ duties: 'D' })).description).toBe('D')
    expect(buildBotPreset(doc([]), bot()).description).toBe('X')
  })

  it('carries the branded bot id as the preset id', () => {
    const definition = buildBotPreset(doc([]), bot({}, { id: brandString<BotId>('bot-abc') }))
    expect(definition.id).toBe('bot-abc')
  })
})

describe('buildBotPreset skill policy', () => {
  const personaRow = { name: '@deepseek-ai/dsh-persona', config: { prefix: 'BASE' } }
  const toolSkillRow = { name: '@deepseek-ai/dsh-tool-skill', config: { catalogDescriptionMaxLength: 500 } }

  it('deny sets excludedSkills on the tool-skill row, keeping its other config', () => {
    const definition = buildBotPreset(doc([personaRow, toolSkillRow]), bot({}, { skillPolicy: { mode: 'deny', list: ['excel', 'pptx'] } }))
    expect(definition.plugins[1]).toMatchObject({
      name: '@deepseek-ai/dsh-tool-skill',
      config: { catalogDescriptionMaxLength: 500, excludedSkills: ['excel', 'pptx'] },
    })
  })

  it('allow sets includedSkills on the tool-skill row', () => {
    const definition = buildBotPreset(doc([personaRow, toolSkillRow]), bot({}, { skillPolicy: { mode: 'allow', list: ['word'] } }))
    expect(definition.plugins[1]).toMatchObject({
      name: '@deepseek-ai/dsh-tool-skill', config: { includedSkills: ['word'] },
    })
  })

  it('all leaves the tool-skill row unchanged', () => {
    const definition = buildBotPreset(doc([personaRow, toolSkillRow]), bot())
    expect(definition.plugins[1]).toMatchObject({ name: '@deepseek-ai/dsh-tool-skill', config: { catalogDescriptionMaxLength: 500 } })
  })

  it('finds the tool-skill row nested in a group', () => {
    const definition = buildBotPreset(
      doc([personaRow, { name: 'grp', group: true, config: [toolSkillRow] }]),
      bot({}, { skillPolicy: { mode: 'deny', list: ['excel'] } }),
    )
    const group = definition.plugins[1] as { config: { config: { excludedSkills: string[] } }[] }
    expect(group.config[0]!.config.excludedSkills).toEqual(['excel'])
  })

  it('a composition without a tool-skill row is left alone', () => {
    const definition = buildBotPreset(doc([personaRow, { name: 'tool-row' }]), bot({}, { skillPolicy: { mode: 'deny', list: ['excel'] } }))
    expect(definition.plugins).toHaveLength(2)
    expect(definition.plugins[1]).toMatchObject({ name: 'tool-row' })
  })
})
