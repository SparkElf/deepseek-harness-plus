/** JSON-mode response format degrade: the Messages wire carries no JSON-mode field. */
import { afterEach, describe, expect, it } from 'vitest'
import { adapter, chunks, MODEL, options, server } from './helpers.ts'

const cleanup: (() => Promise<unknown>)[] = []
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!()
})

async function endpoint() {
  const instance = await server()
  cleanup.push(() => instance.close())
  return instance
}

describe('GenerateOptions.responseFormat', () => {
  it('proceeds as prose and reports the dropped JSON mode on every call', async () => {
    const http = await endpoint()
    const ignored: { provider: string; model: string }[] = []
    const llm = adapter({ baseURL: http.url }, { onResponseFormatIgnored: detail => ignored.push(detail) })
    await chunks(llm.stream(options({ responseFormat: 'json_object' })))
    await chunks(llm.stream(options({ responseFormat: 'json_object' })))
    expect(http.requests[0]!.body).not.toHaveProperty('response_format')
    expect(http.requests[1]!.body).not.toHaveProperty('response_format')
    expect(ignored).toEqual([{ provider: 'deepseek-official', model: MODEL }, { provider: 'deepseek-official', model: MODEL }])
  })

  it('sends no JSON-mode field and reports nothing without responseFormat', async () => {
    const http = await endpoint()
    const ignored: unknown[] = []
    const llm = adapter({ baseURL: http.url }, { onResponseFormatIgnored: detail => ignored.push(detail) })
    await chunks(llm.stream(options()))
    expect(http.requests[0]!.body).not.toHaveProperty('response_format')
    expect(ignored).toEqual([])
  })
})
