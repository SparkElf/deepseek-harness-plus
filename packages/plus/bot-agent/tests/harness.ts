/**
 * Bot-agent host tests boot a real composition: memory-backed storage-domain,
 * the preset registry with a base declaration, and the plugin under test. The
 * web server is a capture stub so route handlers run without a bound port.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Group from '@deepseek-ai/cordis-plugin-group'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import AgentPresets from '@deepseek-ai/dsh-agent-preset-registry'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import Storage from '@deepseek-ai/dsh-storage'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import * as BotAgent from '../src/index.ts'

/** The base persona prefix the bot composition copies and replaces. */
export const BASE_PREFIX = 'BASE PERSONA {{model}}'

/** A preset row fixture that contributes one tool and one prompt section. */
export const contributePlugin = new URL('../../../preset/agent-preset-registry/tests/fixtures/plugins/contribute.js', import.meta.url).href

/** A preset row fixture registering a path-accepting `kb_file_write` for scope-guard tests. */
export const kbFilePlugin = new URL('./fixtures/kb-file-tool.js', import.meta.url).href

/**
 * Boot the real composition with the bot plugin mounted.
 * @param prepare - optional hook run after storage mounts and before the bot
 *   plugin activates, for tests that seed durable rows the boot must read.
 */
export async function harness(
  prepare?: (ctx: Context) => Promise<void>,
  config?: BotAgent.Config,
): Promise<{ ctx: Context; routes: WebRoute[]; pool: MemoryMediaPool }> {
  const ctx = new Context()
  // The preset mount resolves bare composition rows (e.g. @deepseek-ai/dsh-persona)
  // from the host base. The web-app bundle links the shipped preset rows, matching
  // how the standard preset resolves them in production.
  ctx.baseUrl = new URL('../../../bundle/web-app/', import.meta.url).href
  await ctx.plugin(Loader)
  ctx.loader.builtins.group = Group
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SessionStore)
  // AgentLoop injects `sessionData`; without a provider the loop fiber never
  // activates and no agent factory is registered for ctx.agents.create.
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt, { personaPrefix: '' })
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(SkillRegistry)
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(Storage)
  const pool = new MemoryMediaPool()
  const backend = new MemoryStorageBackend(pool)
  ctx.effect(() => ctx.storage.backend.register('fixture', backend))
  ctx.effect(() => async () => { await backend.close() })
  const facility = new DomainFacility(ctx, { backend: 'fixture' })
  ctx.effect(() => {
    const unmount = ctx.storage.mount('domain', facility)
    ctx.provide('storageDomain', facility)
    return async () => { await facility.closeAll(); unmount() }
  })
  await ctx.plugin(AgentPresets, { default: 'base' })
  await ctx.plugin({
    inject: ['agentPresets'],
    async* apply(child: Context) {
      yield await child.agentPresets.register({
        id: 'base',
        name: 'Base',
        plugins: [
          { name: '@deepseek-ai/dsh-persona', config: { prefix: BASE_PREFIX } },
          { name: contributePlugin, config: { tool: 'base-tool' } },
          { name: contributePlugin, config: { tool: 'extra-tool' } },
          { name: kbFilePlugin },
        ],
      })
    },
  })
  if (prepare !== undefined) await prepare(ctx)
  const routes: WebRoute[] = []
  ctx.provide('webServer', { register: (route: WebRoute) => { routes.push(route); return () => {} } } as never)
  await ctx.plugin(BotAgent, config)
  // The plugin registers its prefix route inside an async effect that first seeds
  // the built-in bots; wait for the route so callers never race the boot ordering.
  for (let i = 0; i < 200 && !routes.some(route => route.kind === 'prefix'); i += 1) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  return { ctx, routes, pool }
}

/** A request carrying a JSON body and a route URL. */
export function mockReq(url: string, body?: unknown): IncomingMessage {
  const json = body === undefined ? '' : JSON.stringify(body)
  return {
    url,
    [Symbol.asyncIterator]: async function* () { if (json !== '') yield Buffer.from(json) },
  } as unknown as IncomingMessage
}

/** A response capture exposing the written status and parsed JSON body. */
export function mockRes(): { res: ServerResponse; status: () => number; json: () => Record<string, unknown> } {
  let status = 0
  let text = ''
  const res = {
    writeHead: (code: number) => { status = code },
    end: (chunk?: string) => { text = chunk ?? '' },
  } as unknown as ServerResponse
  return { res, status: () => status, json: () => JSON.parse(text) as Record<string, unknown> }
}

/** Invoke the captured prefix route for one method. */
export async function callRoute(
  routes: WebRoute[],
  method: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const route = routes.find(item => item.kind === 'prefix')
  if (route === undefined) throw new Error('no prefix route registered')
  const { res, status, json } = mockRes()
  await route.handler(mockReq(`/bot-agent/api/${method}`, body), res)
  return { status: status(), json: json() }
}
