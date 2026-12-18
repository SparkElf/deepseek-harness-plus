/** Durable session storage: 0600 writes, load validation, clear, and default path. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BilibiliSessionStore, defaultSessionPath, hasLoginCookie, type BilibiliSession } from '../src/session.ts'

const cleanup: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
  vi.unstubAllEnvs()
})

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'bilibili-session-'))
  cleanup.push(() => rm(dir, { recursive: true, force: true }))
  return dir
}

const SESSION: BilibiliSession = {
  cookies: { SESSDATA: 'sess-data', bili_jct: 'csrf-token', DedeUserID: '123456', DedeUserID__ckMd5: 'ckmd5', buvid3: 'b3' },
  mid: '123456',
  nickname: '测试账号',
  avatar: 'https://i0.hdslb.com/bfs/face/me.jpg',
  savedAt: '2026-12-18T00:00:00.000Z',
}

describe('BilibiliSessionStore', () => {
  it('saves atomically with mode 0600 and loads the same session', async () => {
    const dir = await tempDir()
    const path = join(dir, 'nested', 'session.json')
    const store = new BilibiliSessionStore({ path: () => path })

    expect(await store.load()).toBeUndefined()
    await store.save(SESSION)

    expect(store.path()).toBe(path)
    const info = await stat(path)
    expect(info.mode & 0o777).toBe(0o600)
    const dirInfo = await stat(join(dir, 'nested'))
    expect(dirInfo.mode & 0o777).toBe(0o700)
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(SESSION)
    expect(await store.load()).toEqual(SESSION)
  })

  it('clears the session and tolerates a missing file', async () => {
    const dir = await tempDir()
    const store = new BilibiliSessionStore({ path: () => join(dir, 'session.json') })
    await store.save(SESSION)
    await store.clear()
    expect(await store.load()).toBeUndefined()
    await expect(store.clear()).resolves.toBeUndefined()
  })

  it('treats corrupt or incomplete session files as absent and falls back to DedeUserID', async () => {
    const dir = await tempDir()
    const path = join(dir, 'session.json')
    const store = new BilibiliSessionStore({ path: () => path })

    await writeFile(path, '{not json', 'utf8')
    expect(await store.load()).toBeUndefined()

    await writeFile(path, JSON.stringify({ cookies: { bili_jct: 'no-session' }, mid: '1' }), 'utf8')
    expect(await store.load()).toBeUndefined()

    await writeFile(path, JSON.stringify({ cookies: { SESSDATA: 'live', DedeUserID: '777' }, nickname: 'n' }), 'utf8')
    expect(await store.load()).toEqual({
      cookies: { SESSDATA: 'live', DedeUserID: '777' },
      mid: '777',
      nickname: 'n',
      avatar: '',
      savedAt: '',
    })
  })

  it('detects login cookies and defaults to $DSH_HOME/data/bilibili/session.json', () => {
    expect(hasLoginCookie({ SESSDATA: 'live' })).toBe(true)
    expect(hasLoginCookie({ bili_jct: 'only-csrf' })).toBe(false)
    vi.stubEnv('DSH_HOME', '/tmp/bilibili-test-home')
    expect(defaultSessionPath()).toBe('/tmp/bilibili-test-home/data/bilibili/session.json')
  })
})
