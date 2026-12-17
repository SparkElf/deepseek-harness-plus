/** The HTTP client against a mock fetch: auth, error classification, long-poll grace. */
import { describe, expect, it, vi } from 'vitest'
import { ServiceError, WeChatServiceClient } from '../src/service-client.ts'

function clientWith(fetchImpl: ConstructorParameters<typeof WeChatServiceClient>[0]['fetch'], token = 'tok'): WeChatServiceClient {
  return new WeChatServiceClient({ baseUrl: () => 'http://127.0.0.1:8765/', token: () => token, fetch: fetchImpl, timeoutMs: 50 })
}

const jsonResponse = (value: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => value,
  text: async () => JSON.stringify(value),
})

describe('request construction', () => {
  it('sends the bearer token and joins the base without a double slash', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ service: 'wechat-bridge' }))
    const client = clientWith(fetchMock)
    await client.status()
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }]
    expect(url).toBe('http://127.0.0.1:8765/status')
    expect(init.headers.authorization).toBe('Bearer tok')
  })
  it('omits authorization when no token is configured', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}))
    await clientWith(fetchMock, '').status()
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }]
    expect(init.headers.authorization).toBeUndefined()
  })
  it('refuses an unconfigured endpoint as a service error', async () => {
    const client = new WeChatServiceClient({ baseUrl: () => '', token: () => '' })
    await expect(client.status()).rejects.toMatchObject({ code: 'service' })
  })
})

describe('error classification (T4 client side)', () => {
  it('classifies an HTTP refusal with its status', async () => {
    const client = clientWith(async () => jsonResponse({ error: 'unauthorized' }, 401))
    await expect(client.status()).rejects.toMatchObject({ code: 'http', status: 401 })
  })
  it('classifies a network failure', async () => {
    const client = clientWith(async () => { throw new Error('ECONNREFUSED') })
    await expect(client.status()).rejects.toMatchObject({ code: 'network' })
  })
  it('classifies a deadline as timeout', async () => {
    const client = clientWith((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => { reject(new Error('aborted')) })
    }))
    await expect(client.status()).rejects.toMatchObject({ code: 'timeout' })
  })
  it('gives the long-poll its own grace beyond the hold time', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ events: [], nextCursor: '7' }))
    const client = clientWith(fetchMock)
    const page = await client.pollEvents('3', 20)
    expect(page.nextCursor).toBe('7')
    const [url] = fetchMock.mock.calls[0] as unknown as [string]
    expect(url).toContain('cursor=3')
    expect(url).toContain('timeout=20')
  })
  it('posts sends and kills as JSON', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, msgId: 'x' }))
    const client = clientWith(fetchMock)
    await client.send({ roomId: 'r@chatroom', text: 'hi', atWxids: ['a'], quote: { svrid: '42', text: '原文' } })
    await client.kill(true)
    const [sendUrl, sendInit] = fetchMock.mock.calls[0] as unknown as [string, { method: string; body: string }]
    expect(sendUrl).toBe('http://127.0.0.1:8765/send')
    expect(sendInit.method).toBe('POST')
    expect(JSON.parse(sendInit.body)).toEqual({
      roomId: 'r@chatroom', text: 'hi', atWxids: ['a'], quote: { svrid: '42', text: '原文' },
    })
    const [killUrl, killInit] = fetchMock.mock.calls[1] as unknown as [string, { body: string }]
    expect(killUrl).toBe('http://127.0.0.1:8765/kill')
    expect(JSON.parse(killInit.body)).toEqual({ enabled: true })
  })
  it('lists personal contacts from the wrapped bridge response', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ contacts: [{ wxid: 'wxid_a', name: '张三' }] }))
    const client = clientWith(fetchMock)
    await expect(client.contacts()).resolves.toEqual([{ wxid: 'wxid_a', name: '张三' }])
    const [url] = fetchMock.mock.calls[0] as unknown as [string]
    expect(url).toBe('http://127.0.0.1:8765/contacts')
  })
  it('rejects a malformed contacts response', async () => {
    const client = clientWith(async () => jsonResponse({ contacts: 'nope' }))
    await expect(client.contacts()).rejects.toMatchObject({ code: 'service' })
  })
  it('ServiceError carries its code', () => {
    const error = new ServiceError('x', 'http', 500)
    expect(error.name).toBe('ServiceError')
    expect(error.status).toBe(500)
  })
})
