/** Session storage: validation, permissions, and operator cookie input parsing. */
import { describe, expect, it } from 'vitest'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DouyinSessionStore, hasLoginCookie, parseCookieInput, type DouyinSession } from '../src/session.ts'

describe('cookie input parsing', () => {
  it('accepts browser-extension JSON arrays, plain objects, and cookie header text', () => {
    expect(parseCookieInput('[{"name":"ttwid","value":"t1"},{"name":"sessionid","value":"s1","domain":".douyin.com"}]')).toEqual({ ttwid: 't1', sessionid: 's1' })
    expect(parseCookieInput('{"ttwid":"t1","sessionid":"s1"}')).toEqual({ ttwid: 't1', sessionid: 's1' })
    expect(parseCookieInput('ttwid=t1; sessionid=s1; empty=')).toEqual({ ttwid: 't1', sessionid: 's1' })
    expect(parseCookieInput('')).toEqual({})
    expect(parseCookieInput('not-a-cookie')).toEqual({})
    expect(parseCookieInput('{bad json')).toEqual({})
  })
})

describe('session store', () => {
  it('saves atomically with 0600, loads, and clears', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'douyin-session-'))
    try {
      const store = new DouyinSessionStore({ path: () => join(dir, 'nested', 'session.json') })
      const session: DouyinSession = {
        cookies: { ttwid: 't1', sessionid: 's1' },
        userId: 'u1',
        nickname: '我',
        savedAt: '2026-12-18T00:00:00.000Z',
      }
      await store.save(session)
      const filePath = join(dir, 'nested', 'session.json')
      expect((await stat(filePath)).mode & 0o777).toBe(0o600)
      expect(await store.load()).toEqual(session)
      expect(hasLoginCookie(session.cookies)).toBe(true)
      expect(hasLoginCookie({ ttwid: 't1' })).toBe(false)
      await store.clear()
      expect(await store.load()).toBeUndefined()
      await store.clear()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('treats unusable documents as absent', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'douyin-session-'))
    try {
      const path = join(dir, 'session.json')
      const store = new DouyinSessionStore({ path: () => path })
      const { writeFile } = await import('node:fs/promises')
      await writeFile(path, '{not json')
      expect(await store.load()).toBeUndefined()
      await writeFile(path, JSON.stringify({ cookies: { foo: 'bar' } }))
      expect(await store.load()).toBeUndefined()
      await writeFile(path, JSON.stringify({ cookies: { ttwid: '' } }))
      expect(await store.load()).toBeUndefined()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})