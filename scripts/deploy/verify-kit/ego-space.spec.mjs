/** Regression: task-space resolution reuses an existing space by name, retries ego's transient registry failures to convergence, and still fails a persistent failure. */
import { describe, expect, it, vi } from 'vitest'
import { resolveTaskSpace } from './ego-space.mjs'

const SPACE_ERROR = 'Task space does not exist. Create a new task space, or list the task spaces to reuse an existing one.'

function makeApi(overrides = {}) {
  return {
    taskSpace: vi.fn(async nameOrId => ({ spaceId: typeof nameOrId === 'number' ? nameOrId : 101, name: String(nameOrId) })),
    listTaskSpaces: vi.fn(async () => []),
    claimTaskSpace: vi.fn(async id => ({ spaceId: id, claimed: true })),
    takeOverTaskSpace: vi.fn(async id => ({ spaceId: id, takenOver: true })),
    ...overrides,
  }
}

const instant = { sleep: async () => {} }

describe('resolveTaskSpace creation and reuse', () => {
  it('creates the space when no existing space carries the name', async () => {
    const api = makeApi()
    const resolved = await resolveTaskSpace('verify-x', { api, ...instant })
    expect(resolved).toMatchObject({ via: 'create', attempts: 1, spaceId: 101 })
    expect(api.taskSpace).toHaveBeenCalledWith('verify-x')
  })

  it('reuses an agent-owned space by numeric id instead of creating a duplicate name', async () => {
    const api = makeApi({ listTaskSpaces: vi.fn(async () => [{ id: 7, name: 'verify-x', ownership: 'agent' }]) })
    const resolved = await resolveTaskSpace('verify-x', { api, ...instant })
    expect(resolved).toMatchObject({ via: 'reuse', attempts: 1, spaceId: 7 })
    expect(api.taskSpace).toHaveBeenCalledWith(7)
    expect(api.taskSpace).not.toHaveBeenCalledWith('verify-x')
  })

  it('claims a user-owned space left finished with kept pages', async () => {
    const api = makeApi({ listTaskSpaces: vi.fn(async () => [{ id: 8, name: 'verify-x', ownership: 'user' }]) })
    const resolved = await resolveTaskSpace('verify-x', { api, ...instant })
    expect(resolved).toMatchObject({ via: 'reuse', spaceId: 8 })
    expect(api.claimTaskSpace).toHaveBeenCalledWith(8)
    expect(api.taskSpace).not.toHaveBeenCalled()
  })

  it('takes over a space delegated to the user', async () => {
    const api = makeApi({ listTaskSpaces: vi.fn(async () => [{ id: 9, name: 'verify-x', ownership: 'agentDelegatedToUser' }]) })
    const resolved = await resolveTaskSpace('verify-x', { api, ...instant })
    expect(resolved).toMatchObject({ via: 'reuse', spaceId: 9 })
    expect(api.takeOverTaskSpace).toHaveBeenCalledWith(9)
  })

  it('ignores spaces carrying other names', async () => {
    const api = makeApi({ listTaskSpaces: vi.fn(async () => [{ id: 7, name: 'other-run', ownership: 'agent' }]) })
    const resolved = await resolveTaskSpace('verify-x', { api, ...instant })
    expect(resolved.via).toBe('create')
    expect(api.taskSpace).toHaveBeenCalledWith('verify-x')
  })

  it('claims an ended space still listed as agent-owned, as ego\'s hard-stop error prescribes', async () => {
    const api = makeApi({
      listTaskSpaces: vi.fn(async () => [{ id: 7, name: 'verify-x', ownership: 'agent' }]),
      taskSpace: vi.fn(async id => {
        if (typeof id === 'number') throw new Error('This task space is no longer assigned to the agent: its task has ended, either through task.finish() or by the user, so browser commands are paused.')
        return { spaceId: 101 }
      }),
    })
    const resolved = await resolveTaskSpace('verify-x', { api, ...instant })
    expect(resolved).toMatchObject({ via: 'reuse', attempts: 1, spaceId: 7 })
    expect(api.claimTaskSpace).toHaveBeenCalledWith(7)
  })

  it('does not claim on unrelated resume failures', async () => {
    const api = makeApi({
      listTaskSpaces: vi.fn(async () => [{ id: 7, name: 'verify-x', ownership: 'agent' }]),
      taskSpace: vi.fn(async () => { throw new Error('CDP connection lost') }),
    })
    await expect(resolveTaskSpace('verify-x', { api, ...instant })).rejects.toThrow(/unresolved after 3 attempt\(s\): CDP connection lost/u)
    expect(api.claimTaskSpace).not.toHaveBeenCalled()
  })
})

describe('resolveTaskSpace transient-failure retry', () => {
  it('converges when the create fails once with the registry error', async () => {
    let calls = 0
    const api = makeApi({
      taskSpace: vi.fn(async name => {
        calls += 1
        if (calls === 1) throw new Error(SPACE_ERROR)
        return { spaceId: 101, name }
      }),
    })
    const resolved = await resolveTaskSpace('verify-x', { api, ...instant })
    expect(resolved).toMatchObject({ via: 'create', attempts: 2, spaceId: 101 })
    expect(api.taskSpace).toHaveBeenCalledTimes(2)
  })

  it('converges to reuse when a racing create made the name exist between list and create', async () => {
    const api = makeApi({
      listTaskSpaces: vi.fn()
        .mockResolvedValueOnce([])
        .mockResolvedValue([{ id: 7, name: 'verify-x', ownership: 'agent' }]),
      taskSpace: vi.fn(async name => {
        if (typeof name === 'string') throw new Error('Task space name already exists')
        return { spaceId: name }
      }),
    })
    const resolved = await resolveTaskSpace('verify-x', { api, ...instant })
    expect(resolved).toMatchObject({ via: 'reuse', attempts: 2, spaceId: 7 })
  })

  it('retries a transient list failure as well', async () => {
    const api = makeApi({
      listTaskSpaces: vi.fn()
        .mockRejectedValueOnce(new Error('CDP send failed'))
        .mockResolvedValue([]),
    })
    const resolved = await resolveTaskSpace('verify-x', { api, ...instant })
    expect(resolved).toMatchObject({ via: 'create', attempts: 2 })
  })

  it('waits retryDelayMs between attempts', async () => {
    const sleep = vi.fn(async () => {})
    const api = makeApi({ taskSpace: vi.fn(async () => { throw new Error(SPACE_ERROR) }) })
    await expect(resolveTaskSpace('verify-x', { api, retryDelayMs: 1234, sleep })).rejects.toThrow()
    expect(sleep).toHaveBeenCalledTimes(2)
    expect(sleep).toHaveBeenCalledWith(1234)
  })
})

describe('resolveTaskSpace persistent failure', () => {
  it('still fails after the bounded attempts and names the last error', async () => {
    const api = makeApi({ taskSpace: vi.fn(async () => { throw new Error('ego carrier down') }) })
    await expect(resolveTaskSpace('verify-x', { api, ...instant })).rejects.toThrow(/unresolved after 3 attempt\(s\): ego carrier down/u)
    expect(api.taskSpace).toHaveBeenCalledTimes(3)
  })

  it('honors a custom attempt budget', async () => {
    const api = makeApi({ taskSpace: vi.fn(async () => { throw new Error(SPACE_ERROR) }) })
    await expect(resolveTaskSpace('verify-x', { api, attempts: 1, ...instant })).rejects.toThrow(/unresolved after 1 attempt\(s\)/u)
    expect(api.taskSpace).toHaveBeenCalledTimes(1)
  })

  it('fails loud outside the ego runtime', async () => {
    await expect(resolveTaskSpace('verify-x', { api: {}, ...instant })).rejects.toThrow(/ego TaskSpace API unavailable/u)
  })

  it('requires a space name', async () => {
    await expect(resolveTaskSpace('', { api: makeApi(), ...instant })).rejects.toThrow(/requires a space name/u)
  })
})
