/**
 * Durable Douyin web cookie-jar storage under the DSH home.
 * The session file contains live account cookies and is written atomically
 * with owner-only permissions (0600).
 * @module @sparkelf/dsh-douyin/session
 */
import { randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { dshPath } from '@deepseek-ai/dsh-home-paths'

/** Persisted login state: the cookie jar plus display identity. */
export interface DouyinSession {
  cookies: Record<string, string>
  userId: string
  nickname: string
  /** ISO-8601 timestamp of the last successful import or identity refresh. */
  savedAt: string
}

/**
 * Default session path under the DSH home (`$DSH_HOME/data/douyin/session.json`).
 * @returns the absolute default path; nothing is created on disk.
 */
export function defaultSessionPath(): string {
  return dshPath('data', 'douyin', 'session.json')
}

/**
 * Whether a cookie jar carries a logged-in Douyin web session.
 * @param cookies - cookie name/value pairs.
 * @returns true when a session cookie (`sessionid` or `sid_tt`) is present.
 */
export function hasLoginCookie(cookies: Readonly<Record<string, string>>): boolean {
  return ((cookies.sessionid ?? '') !== '') || ((cookies.sid_tt ?? '') !== '')
}

/** Validate one parsed session document; unusable documents load as absent. */
function parseSession(raw: unknown): DouyinSession | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  const rawCookies = record.cookies
  if (typeof rawCookies !== 'object' || rawCookies === null || Array.isArray(rawCookies)) return undefined
  const cookies: Record<string, string> = {}
  for (const [name, value] of Object.entries(rawCookies as Record<string, unknown>)) {
    if (name !== '' && typeof value === 'string' && value !== '') cookies[name] = value
  }
  // A usable Douyin web session needs the baseline web cookie (`ttwid`) or a login cookie.
  if ((cookies.ttwid ?? '') === '' && !hasLoginCookie(cookies)) return undefined
  return {
    cookies,
    userId: typeof record.userId === 'string' ? record.userId : '',
    nickname: typeof record.nickname === 'string' ? record.nickname : '',
    savedAt: typeof record.savedAt === 'string' ? record.savedAt : '',
  }
}

/**
 * Parse operator-supplied cookie input into a cookie jar. Accepts a JSON array
 * of `{ name, value, domain? }` objects (browser extension export), a JSON
 * object of name/value pairs, or a `name=value; name2=value2` cookie header.
 * @param input - raw cookie input pasted by the operator.
 * @returns cookie name/value pairs; empty when the input carries no usable cookie.
 */
export function parseCookieInput(input: string): Record<string, string> {
  const text = input.trim()
  if (text === '') return {}
  const cookies: Record<string, string> = {}
  const add = (name: unknown, value: unknown): void => {
    if (typeof name !== 'string' || typeof value !== 'string') return
    const key = name.trim()
    if (key === '' || value === '') return
    cookies[key] = value
  }
  if (text.startsWith('[') || text.startsWith('{')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(text) as unknown
    } catch {
      parsed = undefined
    }
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
          const record = entry as Record<string, unknown>
          add(record.name, record.value)
        }
      }
      return cookies
    }
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') add(name, String(value))
      }
      return cookies
    }
    return {}
  }
  for (const part of text.split(';')) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    add(part.slice(0, index).trim(), part.slice(index + 1).trim())
  }
  return cookies
}

/** Options for {@link DouyinSessionStore}. */
export interface DouyinSessionStoreOptions {
  /** Resolve the session file path on every operation. */
  path: () => string
}

/** File-backed session store with 0600 atomic writes. */
export class DouyinSessionStore {
  constructor(private readonly options: DouyinSessionStoreOptions) {}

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
  async load(): Promise<DouyinSession | undefined> {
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
  async save(session: DouyinSession): Promise<void> {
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