/**
 * Activation smoke: the entry must come up through a real cordis Context.
 * The fake-host wiring tests bypass the cordis proxy, so an undeclared
 * service read ("cannot get property ... without inject") only surfaces
 * here and at boot.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import * as proactive from '../src/index.ts'

/** Real cordis composition: the service seams are stubbed, the runtime is real. */
describe('proactive-agent composition', () => {
  it('declares every directly-read service in static inject', () => {
    expect(proactive.inject).toEqual(['skills', 'tools'])
  })

  it('activates through a real cordis Context and registers both tools', async () => {
    const root = await mkdtemp(join(tmpdir(), 'proactive-composition-'))
    try {
      const tools: Array<{ name: string; group?: string; disclosure?: unknown }> = []
      const providers: string[] = []
      const ctx = new Context()
      ctx.provide('skills', {
        registerProvider(create: () => { name: string }) {
          providers.push(create().name)
          return () => {
            const index = providers.indexOf('proactive-agent')
            if (index >= 0) providers.splice(index, 1)
          }
        },
      } as never)
      ctx.provide('tools', {
        register(tool: { name: string }) {
          tools.push(tool)
          return () => {
            const index = tools.indexOf(tool)
            if (index >= 0) tools.splice(index, 1)
          }
        },
      } as never)
      const fiber = ctx.plugin(proactive, { enabled: false, usersRoot: root, userId: 'local', cwd: root, enabledTasks: [], archiveDays: 90 })
      await fiber.await()
      expect(tools.map(tool => tool.name).sort()).toEqual(['proactive_deliver', 'proactive_ledger'])
      for (const tool of tools) {
        expect(tool.group).toBe('proactive')
        expect(tool.disclosure).toEqual({ default: 'hidden', unlockBy: ['skill:proactive-agent'] })
      }
      expect(providers).toEqual(['proactive-agent'])
      expect(ctx.get('proactiveAgent')).toBeDefined()
      await fiber.dispose()
      // The provided service is fiber-owned and revoked on dispose; tool and
      // provider registrations are cleaned up by the host services' traceable
      // seams, not by this plugin, so the stubs do not model that cleanup.
      expect(ctx.get('proactiveAgent')).toBeUndefined()
      await ctx.fiber.dispose()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
