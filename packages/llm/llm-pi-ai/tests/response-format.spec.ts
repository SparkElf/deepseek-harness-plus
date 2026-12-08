/** JSON-mode response format: OpenAI-compatible wire passthrough and protocol degrade. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { createUserMessage } from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '@deepseek-ai/dsh-llm-pi-ai'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import { resolveProfiles } from '../src/config.ts'
import { memoryAuth } from './auth-double.ts'
import { assemble } from './assemble.ts'
import { anthropicTextEvents, closeMockServers, mockServer, textEvents } from './mock-server.ts'

afterEach(async () => {
  vi.unstubAllEnvs()
  await closeMockServers()
})

const user = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] })

async function harness(baseURL: string, overrides: Record<string, unknown> = {}): Promise<Context> {
  vi.stubEnv('PI_TEST_KEY', 'test-key')
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(LlmPiAi, {
    providers: { deepseek: { apiKeyEnv: 'PI_TEST_KEY', baseURL, ...overrides } },
  })
  return ctx
}

describe('GenerateOptions.responseFormat', () => {
  it('sends response_format json_object on an openai-completions route', async () => {
    const server = await mockServer([{ events: textEvents }])
    const ctx = await harness(server.url)
    await assemble(ctx, { model: 'deepseek-flash', messages: [user], responseFormat: 'json_object' })
    expect(server.requests[0]).toMatchObject({ response_format: { type: 'json_object' } })
  })

  it.each([undefined, 'text'] as const)('leaves the request body untouched for responseFormat %s', async (responseFormat) => {
    const server = await mockServer([{ events: textEvents }])
    const ctx = await harness(server.url)
    await assemble(ctx, { model: 'deepseek-flash', messages: [user], ...responseFormat === undefined ? {} : { responseFormat } })
    expect(server.requests[0]).not.toHaveProperty('response_format')
  })

  it('drops JSON mode on an anthropic-messages route, keeps the request, and warns', async () => {
    vi.stubEnv('PI_TEST_KEY', 'test-key')
    const server = await mockServer([{ events: anthropicTextEvents }])
    const ctx = new Context()
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(LlmPiAi, {
      providers: { gateway: { apiKeyEnv: 'PI_TEST_KEY', api: 'anthropic-messages', baseURL: server.url, models: [{ id: 'gateway-model' }] } },
    })
    const warn = vi.spyOn(ctx.logger, 'warn')
    const result = await assemble(ctx, { provider: 'gateway', model: 'gateway-model', messages: [user], responseFormat: 'json_object' })
    expect(result.finish).toEqual({ kind: 'stop' })
    expect(server.requests[0]).not.toHaveProperty('response_format')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('dropped JSON-mode response format'))
  })

  it('reports the ignored protocol through the adapter hook', async () => {
    vi.stubEnv('PI_TEST_KEY', 'test-key')
    const server = await mockServer([{ events: anthropicTextEvents }])
    const ignored: unknown[] = []
    const adapter = new PiAiAdapter({
      profiles: () => resolveProfiles({
        gateway: { apiKeyEnv: 'PI_TEST_KEY', api: 'anthropic-messages', baseURL: server.url, models: [{ id: 'gateway-model' }] },
      }),
      resolveApiKey: () => Promise.resolve('test-key'),
      auth: memoryAuth(),
      onResponseFormatIgnored: detail => ignored.push(detail),
    })
    const chunks: unknown[] = []
    for await (const chunk of adapter.stream({ provider: 'gateway', model: 'gateway-model', messages: [user], responseFormat: 'json_object' })) chunks.push(chunk)
    expect(chunks.length).toBeGreaterThan(0)
    expect(ignored).toEqual([{ provider: 'gateway', model: 'gateway-model', api: 'anthropic-messages' }])
  })
})
