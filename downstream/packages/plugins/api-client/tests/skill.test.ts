import { describe, expect, it } from 'vitest'
import { apiClientSkillProvider, parseSkillSections } from '../src/skill.ts'
import { apply } from '../src/index.ts'

describe('api-client skill disclosure', () => {
  it('registers every model-facing api tool as hidden behind the api-client skill group', () => {
    const tools = new Map<string, { group?: string; disclosure?: unknown }>()
    const registeredProviders: unknown[] = []
    const ctx = {
      webServer: { register: () => () => undefined },
      tools: {
        register: (tool: { name: string }) => {
          tools.set(tool.name, tool)
          return () => undefined
        },
      },
      approval: { request: async () => 'allowed-once' },
      credentials: { resolve: async () => undefined },
      logger: { info: () => {}, error: () => {} },
      effect: (run: () => (() => void) | undefined) => run() ?? (() => undefined),
      inject: (deps: string[], run: (scope: { skills: { registerProvider: (provider: () => unknown) => unknown } }) => void) => {
        expect(deps).toEqual(['skills'])
        run({ skills: { registerProvider: (provider: () => unknown) => { registeredProviders.push(provider()); return () => undefined } } })
      },
    }
    apply(ctx as never)
    expect([...tools.keys()].sort()).toEqual([
      'api_delete_request', 'api_get_request', 'api_list_requests',
      'api_prepare_request', 'api_save_environment', 'api_save_request',
    ])
    for (const tool of tools.values()) {
      expect(tool.group).toBe('api')
      expect(tool.disclosure).toEqual({ default: 'hidden', unlockBy: ['skill:api-client'] })
    }
    expect(registeredProviders).toHaveLength(1)
  })

  it('exposes the skill sections binding and drops malformed declarations', async () => {
    const provider = apiClientSkillProvider()
    const [candidate] = await provider.list()
    expect(candidate?.name).toBe('api-client')
    expect(candidate?.metadata?.sections).toEqual([{ ref: 'references/tools.md', tools: ['api'] }])
    const definition = await provider.get()
    expect(definition.content).toContain('references/tools.md')
    expect(parseSkillSections('name: x\nsections:\n  - ref: ../escape.md\n    tools: [api]')).toBeUndefined()
  })
})