import { describe, expect, it } from 'vitest'
import { parseSkillSections, sshManagerSkillProvider } from '../src/skill.ts'
import { apply } from '../src/index.ts'

describe('ssh-manager skill disclosure', () => {
  it('registers every model-facing ssh tool as hidden behind the ssh-manager skill group', () => {
    const tools = new Map<string, { group?: string; disclosure?: unknown }>()
    const providers: unknown[] = []
    const ctx = {
      webServer: { register: () => () => undefined, registerUpgrade: () => () => undefined },
      tools: { register: (tool: { name: string }) => { tools.set(tool.name, tool); return () => undefined } },
      approval: { request: async () => 'allowed-once' },
      credentials: { resolve: async () => undefined },
      logger: { error: () => {} },
      effect: (run: () => (() => void) | undefined) => run() ?? (() => undefined),
      inject: (deps: string[], run: (scope: { skills: { registerProvider: (provider: () => unknown) => unknown } }) => void) => {
        expect(deps).toEqual(['skills'])
        run({ skills: { registerProvider: (provider: () => unknown) => { providers.push(provider()); return () => undefined } } })
      },
    }
    apply(ctx as never)
    expect(tools.size).toBe(8)
    for (const tool of tools.values()) {
      expect(tool.group).toBe('ssh')
      expect(tool.disclosure).toEqual({ default: 'hidden', unlockBy: ['skill:ssh-manager'] })
    }
    expect(providers).toHaveLength(1)
  })

  it('exposes the skill sections binding and drops malformed declarations', async () => {
    const provider = sshManagerSkillProvider()
    const [candidate] = await provider.list()
    expect(candidate?.name).toBe('ssh-manager')
    expect(candidate?.metadata?.sections).toEqual([{ ref: 'references/tools.md', tools: ['ssh'] }])
    const definition = await provider.get()
    expect(definition.content).toContain('references/tools.md')
    expect(parseSkillSections('name: x\nsections:\n  - ref: references/tools.md\n    tools: [""]')).toBeUndefined()
  })
})