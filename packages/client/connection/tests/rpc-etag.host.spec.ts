import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { HostConnectionService } from '../src/rpc-host.ts'
import { ConnectionAuthentication } from '../src/authentication.ts'

async function mounted() {
  const ctx = new Context()
  const fiber = ctx.plugin((pluginCtx) => {
    new ConnectionAuthentication(pluginCtx); new HostConnectionService(pluginCtx, [])
  })
  await fiber.await()
  return {
    connection: ctx.get('connection') as HostConnectionService,
    dispose: () => fiber.dispose(),
  }
}

const envelope = (rpcId: string) => ({
  type: 'client-request',
  rpcId,
  method: 'fixture/list',
  payload: {},
})

describe('Connection RPC ETag revalidation', () => {
  it('answers 304 for an unchanged opt-in read and keeps the rpcId out of the ETag', async () => {
    const { connection, dispose: disposeFiber } = await mounted()
    let value = { items: [1, 2] }
    let fail = false
    const dispose = connection.rpc.intercept('/api', endpoint => endpoint === 'fixture/list', async () => (
      fail ? { ok: false as const, error: { code: 'fixture/failed', message: 'nope', details: {} } } : { ok: true as const, value }
    ))
    const shared = connection.createSharedFetchHandler('/api')
    const call = (rpcId: string, headers: Record<string, string> = {}) => shared.fetch(new Request('http://host/api/fixture/list', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(envelope(rpcId)),
    }), connection.browserPeer)

    const ordinary = await call('rpc-plain')
    expect(ordinary.status).toBe(200)
    expect(ordinary.headers.get('etag')).toBeNull()

    const first = await call('rpc-one', { 'x-dsh-rpc-etag': '1' })
    expect(first.status).toBe(200)
    const etag = first.headers.get('etag')
    expect(etag).toMatch(/^"[A-Za-z0-9_-]+"$/)
    expect((await first.json() as { rpcId: string }).rpcId).toBe('rpc-one')

    const cached = await call('rpc-two', { 'x-dsh-rpc-etag': '1', 'if-none-match': etag! })
    expect(cached.status).toBe(304)
    expect(cached.headers.get('etag')).toBe(etag)
    expect(await cached.text()).toBe('')

    const stale = await call('rpc-three', { 'x-dsh-rpc-etag': '1', 'if-none-match': '"other"' })
    expect(stale.status).toBe(200)
    expect(stale.headers.get('etag')).toBe(etag)

    value = { items: [1, 2, 3] }
    const changed = await call('rpc-four', { 'x-dsh-rpc-etag': '1', 'if-none-match': etag! })
    expect(changed.status).toBe(200)
    expect(changed.headers.get('etag')).not.toBe(etag)

    fail = true
    const failed = await call('rpc-five', { 'x-dsh-rpc-etag': '1' })
    expect(failed.status).toBe(200)
    expect(failed.headers.get('etag')).toBeNull()
    expect((await failed.json() as { result: { ok: boolean } }).result.ok).toBe(false)

    await dispose()
    await disposeFiber()
  })
})
