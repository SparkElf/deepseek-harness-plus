/**
 * Durable Xiaohongshu login session storage under the DSH home.
 * The session file contains live account cookies and is written atomically
 * with owner-only permissions (0600).
 * @module @sparkelf/dsh-xiaohongshu/session
 */
import { randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { dshPath } from '@deepseek-ai/dsh-home-paths'

/** Persisted login state: the cookie jar plus display identity. */
export interface XiaohongshuSession {
  cookies: Record<string, string>
  userId: string
  nickname: string
  redId: string
  /** ISO-8601 timestamp of the successful QR login. */
  savedAt: string
}

/**
 * Default session path under the DSH home (`$DSH_HOME/data/xiaohongshu/session.json`).
 * @returns the absolute default path; nothing is created on disk.
 */
export function defaultSessionPath(): string {
  return dshPath('data', 'xiaohongshu', 'session.json')
}

/** Validate one parsed session document; unusable documents load as absent. */
function parseSession(raw: unknown): XiaohongshuSession | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  const rawCookies = record.cookies
  if (typeof rawCookies !== 'object' || rawCookies === null || Array.isArray(rawCookies)) return undefined
  const cookies: Record<string, string> = {}
  for (const [name, value] of Object.entries(rawCookies as Record<string, unknown>)) {
    if (name !== '' && typeof value === 'string' && value !== '') cookies[name] = value
  }
  if ((cookies.web_session ?? '') === '') return undefined
  return {
    cookies,
    userId: typeof record.userId === 'string' ? record.userId : '',
    nickname: typeof record.nickname === 'string' ? record.nickname : '',
    redId: typeof record.redId === 'string' ? record.redId : '',
    savedAt: typeof record.savedAt === 'string' ? record.savedAt : '',
  }
}

/** Options for {@link XhsSessionStore}. */
export interface XhsSessionStoreOptions {
  /** Resolve the session file path on every operation. */
  path: () => string
}

/** File-backed session store with 0600 atomic writes. */
export class XhsSessionStore {
  constructor(private readonly options: XhsSessionStoreOptions) {}

  /**
   * Resolve the current session file path.
   * @returns the absolute path used by {@link load}, {@link save}, and {@link clear}.
   */
  path(): string {
    return this.options.path()
  }

  /**
   * Load the stored session, returning `undefined` when it is absent or unusable.
   * @returns the parsed session or `undefined`.
   */
  async load(): Promise<XiaohongshuSession | undefined> {
    let text: string
    try {
      text = await readFile(this.path(), 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
    try {
      return parseSession(JSON.parse(text) as unknown)
    } catch {
      // A truncated or hand-edited session file behaves like a missing session.
      return undefined
    }
  }

  /**
   * Atomically persist the session with owner-only permissions.
   * @param session - cookies and display identity to store.
   */
  async save(session: XiaohongshuSession): Promise<void> {
    const target = this.path()
    await mkdir(dirname(target), { recursive: true, mode: 0o700 })
    const temp = `${target}.${String(process.pid)}.${randomBytes(4).toString('hex')}.tmp`
    try {
      await writeFile(temp, `${JSON.stringify(session, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      await chmod(temp, 0o600)
      await rename(temp, target)
      await chmod(target, 0o600)
    } catch (error) {
      await unlink(temp).catch(() => undefined)
      throw error
    }
  }

  /** Delete the stored session; a missing file is not an error. */
  async clear(): Promise<void> {
    try {
      await unlink(this.path())
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}