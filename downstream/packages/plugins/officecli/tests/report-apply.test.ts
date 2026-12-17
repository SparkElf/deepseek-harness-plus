import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.js'

/**
 * The 0.3.0 regression: the cordis Context proxy throws on ANY property read of
 * a service the plugin has not declared in its static inject list, so even an
 * `=== undefined` guard on ctx.systemPrompt took the whole plugin down and the
 * four carrier skills vanished from the catalog. The fix reaches optional
 * neighbours through ctx.inject; this test reproduces the hostile proxy to prove
 * apply() survives a Host where neither neighbour is declared or available.
 */

interface RegisteredTool { name: string; group?: string; disclosure?: unknown }
interface RegisteredProvider { name: string }

/** A Host double whose service property reads throw exactly like cordis. */
function hostileContext(available: Record<string, unknown> = {}) {
  const tools: RegisteredTool[] = []
  const providers: RegisteredProvider[] = []
  const injections: string[][] = []
  const base = {
    tools: { register: (tool: RegisteredTool) => { tools.push(tool) } },
    skills: { registerProvider: (factory: () => RegisteredProvider) => { providers.push(factory()) } },
    inject: (deps: readonly string[], run: (scoped: { effect: (r: () => () => void) => void }) => void) => {
      injections.push([...deps])
      if (!deps.every(dep => available[dep] !== undefined)) return
      run({ effect: () => {}, ...available } as never)
    },
  }
  const ctx = new Proxy(base, {
    get(target, prop, receiver) {
      if (prop === 'systemPrompt' || prop === 'webServer') {
        throw new Error(`cannot get property "${String(prop)}" without inject`)
      }
      return Reflect.get(target, prop, receiver)
    },
  })
  return { ctx, tools, providers, injections }
}

describe('apply survives the cordis proxy for undeclared services', () => {
  it('registers tools and all four carrier skills when no neighbour is available', () => {
    const { ctx, tools, providers, injections } = hostileContext()
    expect(() => apply(ctx as never)).not.toThrow()
    expect(tools.map(tool => tool.name)).toEqual(['officecli', 'officecli-create'])
    for (const tool of tools) {
      expect(tool.group).toBe('officecli')
      expect(tool.disclosure).toEqual({
        default: 'hidden',
        unlockBy: ['skill:word', 'skill:excel', 'skill:pptx', 'skill:officecli'],
      })
    }
    expect(providers.map(provider => provider.name)).toEqual([
      'officecli-word', 'officecli-excel', 'officecli-pptx', 'officecli-data-dashboard',
    ])
    expect(injections).toEqual([['systemPrompt'], ['webServer']])
  })

  it('never reads ctx.systemPrompt or ctx.webServer as properties', () => {
    const { ctx } = hostileContext()
    // The proxy itself is the assertion: any direct property read throws, and
    // apply() completing without throwing proves the reads go through inject.
    expect(() => apply(ctx as never)).not.toThrow()
  })
})
