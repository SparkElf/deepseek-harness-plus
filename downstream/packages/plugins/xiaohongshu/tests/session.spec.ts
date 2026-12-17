/** Durable session storage: 0600 writes, load validation, clear, and default path. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultSessionPath, XhsSessionStore, type XiaohongshuSession } from '../src/session.ts'

const cleanup: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
  vi.unstubAllEnvs()
})

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'xhs-session-'))
  cleanup.push(() => rm(dir, { recursive: true, force: true }))
  return dir
}

const SESSION: XiaohongshuSession = {
  cookies: { a1: 'a1-value', webId: 'webid-value', web_session: 'session-value', web_session_sec: 'sec-value' },
  userId: 'user-1',
  nickname: '小红',
  redId: 'red-1',
  savedAt: '2026-12-18T00:00:00.000Z',
}

describe('XhsSessionStore', () => {
  it('saves atomically with mode 0600 and loads the same session', async () => {
    const dir = await tempDir()
    const path = join(dir, 'nested', 'session.json')
    const store = new XhsSessionStore({ path: () => path })

    expect(await store.load()).toBeUndefined()
    await store.save(SESSION)

    expect(store.path()).toBe(path)
    const info = await stat(path)
    expect(info.mode & 0o777).toBe(0o600)
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(SESSION)
    expect(await store.load()).toEqual(SESSION)
  })

  it('clears the session and tolerates a missing file', async () => {
    const dir = await tempDir()
    const store = new XhsSessionStore({ path: () => join(dir, 'session.json') })
    await store.save(SESSION)
    await store.clear()
    expect(await store.load()).toBeUndefined()
    await expect(store.clear()).resolves.toBeUndefined()
  })

  it('treats corrupt or incomplete session files as absent', async () => {
    const dir = await tempDir()
    const path = join(dir, 'session.json')
    const store = new XhsSessionStore({ path: () => path })

    await writeFile(path, '{not json', 'utf8')
    expect(await store.load()).toBeUndefined()

    await writeFile(path, JSON.stringify({ cookies: { a1: 'only-a1' }, userId: 'u1' }), 'utf8')
    expect(await store.load()).toBeUndefined()

    await writeFile(path, JSON.stringify({ cookies: { web_session: 'live' }, userId: 'u1' }), 'utf8')
    expect(await store.load()).toEqual({ cookies: { web_session: 'live' }, userId: 'u1', nickname: '', redId: '', savedAt: '' })
  })

  it('defaults to $DSH_HOME/data/xiaohongshu/session.json', () => {
    vi.stubEnv('DSH_HOME', '/tmp/xhs-test-home')
    expect(defaultSessionPath()).toBe('/tmp/xhs-test-home/data/xiaohongshu/session.json')
  })
})