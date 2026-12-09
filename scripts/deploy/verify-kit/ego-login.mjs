/** Shared login for acceptance targets: DSH launch-token/cookie-jar/storageState and DataOps portal credentials. */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { readablePath } from './paths.mjs'

/** Selectors whose presence plus non-empty body text marks the DSH web app rendered. */
const APP_READY_SELECTORS = ['#root', 'main', 'nav', '[class*="sidebar"]', '[class*="session"]']

/** Workbench evidence for an already-authenticated portal: nav copy or a zh daypart greeting (DataOps HomePage's 凌晨好/早上好/中午好/下午好/晚上好, plus legacy 上午好). */
export const PORTAL_WORKBENCH_EVIDENCE = /工作台|workbench|凌晨好|早上好|上午好|中午好|下午好|晚上好/iu

/**
 * Parse a curl Netscape cookie jar into CDP cookie parameters.
 * @param text - cookie jar text; `#HttpOnly_` prefixes mark httpOnly cookies.
 * @returns cookies with name/value/domain/path/secure/httpOnly and unix-seconds expires (session cookies omit it).
 */
export function parseNetscapeCookies(text) {
  const cookies = []
  for (const line of text.split(/\r?\n/u)) {
    if (!line.trim() || (line.startsWith('#') && !line.startsWith('#HttpOnly_'))) continue
    const httpOnly = line.startsWith('#HttpOnly_')
    const fields = (httpOnly ? line.slice('#HttpOnly_'.length) : line).split('\t')
    if (fields.length < 7) continue
    const [domain, , path, secure, expires, name, value] = fields
    if (!name) continue
    const cookie = { name, value, domain: domain.replace(/^\./u, ''), path, secure: secure === 'TRUE', httpOnly }
    const expiry = Number(expires)
    if (Number.isFinite(expiry) && expiry > 0) cookie.expires = expiry
    cookies.push(cookie)
  }
  return cookies
}

/**
 * Persist the browser's current cookies as a Playwright-style storageState file.
 * ego's privacy guard blocks CDP cookie reads; the state then records `profilePersisted: true`
 * and reuse relies on the ego browser profile keeping the session across runs.
 * @param page - ego page whose cookies are captured.
 * @param file - destination path (WSL paths are converted to UNC on the Windows runtime).
 * @returns the written state object `{cookies, origins, profilePersisted, savedAt}`.
 */
export async function saveStorageState(page, file) {
  let cookies = []
  let profilePersisted = false
  try {
    const result = await page.cdp('Network.getCookies')
    cookies = Array.isArray(result.cookies) ? result.cookies : []
  } catch (readError) {
    profilePersisted = true
  }
  const state = { cookies, origins: [], profilePersisted, savedAt: new Date().toISOString() }
  const target = readablePath(file)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, JSON.stringify(state, null, 1))
  return state
}

/**
 * Restore cookies from a storageState file into the browser.
 * @param page - ego page receiving the cookies.
 * @param file - state file written by {@link saveStorageState}.
 * @returns number of cookies restored.
 */
export async function restoreStorageState(page, file) {
  const state = JSON.parse(readFileSync(readablePath(file), 'utf8'))
  const cookies = Array.isArray(state.cookies) ? state.cookies : []
  if (cookies.length > 0) await page.cdp('Network.setCookies', { cookies })
  return cookies.length
}

/**
 * Inject a curl cookie jar (the :3091 ready probe's session) into the browser for every loopback host variant.
 * The launch token is one-time and the readiness probe already consumed it; the established session cookie is
 * the only credential the browser can reuse, and it must exist for both `localhost` and `127.0.0.1` because
 * the jar records one host while navigation may use the other.
 * @param page - ego page receiving the cookies.
 * @param cookieFile - Netscape jar path, e.g. `VERIFY_COOKIE_FILE`.
 * @param hosts - host variants to receive each cookie; defaults to both loopback names.
 * @returns number of cookie entries set.
 */
export async function injectCookieJar(page, cookieFile, { hosts = ['localhost', '127.0.0.1'] } = {}) {
  const jar = readablePath(cookieFile)
  if (!existsSync(jar)) throw new Error(`ego-login: cookie file missing: ${cookieFile}`)
  const cookies = parseNetscapeCookies(readFileSync(jar, 'utf8'))
  if (cookies.length === 0) throw new Error('ego-login: cookie jar empty — the ready probe never established a session')
  const expanded = cookies.flatMap(cookie => hosts.map(host => {
    const { domain: _recorded, ...rest } = cookie
    return { ...rest, domain: host }
  }))
  await page.cdp('Network.setCookies', { cookies: expanded })
  return expanded.length
}

/**
 * Read the two-line portal credentials file (username on line 1, password on line 2). Values are never logged.
 * @param file - credentials path, e.g. the DataOps `docs/.local` admin file.
 * @returns `{username, password}` for form fill only.
 */
export function readCredentials(file) {
  const path = readablePath(file)
  if (!existsSync(path)) throw new Error(`ego-login: credentials file missing: ${file}`)
  const [username, password] = readFileSync(path, 'utf8').split(/\r?\n/u).map(line => line.trim())
  if (!username || !password) throw new Error('ego-login: credentials file must hold username on line 1 and password on line 2')
  return { username, password }
}

async function waitAppReady(page, timeout) {
  try {
    await page.waitForFunction(
      selectors => selectors.some(selector => document.querySelector(selector)) && document.body.innerText.trim().length > 0,
      APP_READY_SELECTORS,
      { timeout },
    )
  } catch (error) {
    const url = await page.url().catch(() => 'unknown')
    throw new Error(`ego-login: app not ready within ${String(timeout)}ms at ${url}: ${String(error).slice(0, 200)}`)
  }
}

async function rootStatus(page) {
  const response = await page.fetch('/')
  return response.status
}

/**
 * Log into a DSH web target, failing loud with per-mode criteria when no credential path authenticates.
 * Each available strategy is tried exactly once, in order: fresh storageState reuse → launch-token exchange
 * (`waitUntil: 'commit'` so 401 subresources cannot fail the navigation) → cookie-jar injection → open target.
 * Every mode is verified by an authenticated root probe (HTTP 200); the login wall answers 401.
 * Measured on the :3091 harness: the launch token survives the readiness probe and authenticates the browser,
 * while cookie-jar injection does not authenticate IP-host navigation — the token path is the reliable one.
 * @param page - ego page to authenticate.
 * @param options - `{baseUrl, token?, cookieFile?, stateFile?, readyTimeout?, distro?}`; baseUrl may carry a token query, which is stripped.
 * @returns `{mode, url}` naming the credential path that succeeded.
 */
export async function loginDsh(page, { baseUrl, token, cookieFile, stateFile, readyTimeout = 30000, distro }) {
  if (!baseUrl) throw new Error('ego-login: loginDsh requires baseUrl')
  const base = baseUrl.replace(/\?.*$/u, '')
  const read = path => readablePath(path, distro)
  const failures = []
  const attempt = async (mode, navigate) => {
    try {
      await navigate()
      await waitAppReady(page, readyTimeout)
      const status = await rootStatus(page)
      if (status !== 200) throw new Error(`root answered HTTP ${String(status)} (login wall)`)
      if (stateFile) await saveStorageState(page, stateFile)
      return { mode, url: base }
    } catch (error) {
      failures.push(`${mode}: ${String(error).slice(0, 160)}`)
      return undefined
    }
  }
  if (stateFile && existsSync(read(stateFile))) {
    const result = await attempt('storageState', async () => {
      await restoreStorageState(page, stateFile)
      await page.goto(base, { waitUntil: 'domcontentloaded', timeout: readyTimeout })
    })
    if (result) return result
  }
  if (token) {
    const result = await attempt('launch-token', async () => {
      await page.goto(`${base}?token=${encodeURIComponent(token)}`, { waitUntil: 'commit', timeout: readyTimeout })
      await page.waitForLoadState('domcontentloaded', { timeout: readyTimeout })
    })
    if (result) return result
  }
  if (cookieFile) {
    const result = await attempt('cookie-jar', async () => {
      await injectCookieJar(page, cookieFile)
      await page.goto(base, { waitUntil: 'domcontentloaded', timeout: readyTimeout })
    })
    if (result) return result
  }
  const result = await attempt('open', async () => {
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: readyTimeout })
  })
  if (result) return result
  throw new Error(`ego-login: DSH login failed at ${base} — ${failures.join(' | ')}`)
}

/**
 * Log into the DataOps portal with the credentials file, reusing an existing browser session when present.
 * Credentials are filled through the page only; no error or log line contains them.
 * @param page - ego page to authenticate.
 * @param options - `{baseUrl, credentialsFile, loginQuery?, readyTimeout?, stateFile?, distro?}`.
 * @returns `{mode, url}` where mode is `existing-session` or `portal-credentials`.
 */
export async function loginPortal(page, { baseUrl, credentialsFile, loginQuery = '?test=true', readyTimeout = 60000, stateFile, distro }) {
  if (!baseUrl || !credentialsFile) throw new Error('ego-login: loginPortal requires baseUrl and credentialsFile')
  const { username, password } = readCredentials(readablePath(credentialsFile, distro))
  await page.goto(baseUrl + loginQuery, { waitUntil: 'domcontentloaded', timeout: readyTimeout })
  const passwordForm = () => page.waitForSelector('input[type=password]', { timeout: 8000 }).then(() => true).catch(() => false)
  let hasLoginForm = await passwordForm()
  if (!hasLoginForm) {
    const openedLogin = await page.evaluate(() => {
      const entries = [...document.querySelectorAll('button, [role=button], a')]
      const entry = entries.find(el => /^(登录|Sign in|Log in)$/iu.test((el.textContent || '').trim()))
      if (entry) { entry.click(); return true }
      return false
    })
    if (openedLogin) hasLoginForm = await passwordForm()
  }
  if (!hasLoginForm) {
    const evidence = await page.evaluate(arg => {
      const text = document.body.innerText
      const entries = [...document.querySelectorAll('button, [role=button], a')]
      return {
        workbench: new RegExp(arg.evidence, 'iu').test(text),
        logout: /退出|Logout|Sign out/iu.test(text),
        loginEntry: entries.some(el => /^(登录|Sign in|Log in)$/iu.test((el.textContent || '').trim())),
        head: text.slice(0, 200),
      }
    }, { evidence: PORTAL_WORKBENCH_EVIDENCE.source })
    if (evidence.loginEntry) throw new Error(`ego-login: portal shows a login entry but no password form appeared (head=${JSON.stringify(evidence.head)})`)
    if (!evidence.workbench && !evidence.logout) {
      throw new Error(`ego-login: portal neither shows a login form nor workbench evidence (head=${JSON.stringify(evidence.head)})`)
    }
    if (stateFile) await saveStorageState(page, stateFile)
    return { mode: 'existing-session', url: await page.url() }
  }
  await page.evaluate(({ user, pass }) => {
    const setValue = (el, value) => {
      const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')
      descriptor.set.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
    const inputs = [...document.querySelectorAll('input')].filter(el => el.offsetParent !== null)
    const passInput = inputs.find(el => el.type === 'password')
    const userInput = inputs.find(el => el !== passInput && !['hidden', 'checkbox', 'radio'].includes(el.type))
    if (!passInput || !userInput) throw new Error('ego-login: portal login inputs not found')
    setValue(userInput, user)
    setValue(passInput, pass)
  }, { user: username, pass: password })
  const submitTexts = ['进入工作台', 'Sign in', 'Enter workbench', '登录', 'Login']
  const clicked = await page.evaluate(texts => {
    const buttons = [...document.querySelectorAll('button, [role=button]')]
    for (const text of texts) {
      const button = buttons.find(el => (el.textContent || '').trim().includes(text))
      if (button) { button.click(); return text }
    }
    return null
  }, submitTexts)
  if (!clicked) throw new Error(`ego-login: portal submit button not found among [${submitTexts.join('|')}]`)
  try {
    await page.waitForFunction(() => !document.querySelector('input[type=password]'), undefined, { timeout: readyTimeout })
  } catch (error) {
    const url = await page.url().catch(() => 'unknown')
    throw new Error(`ego-login: portal login did not complete within ${String(readyTimeout)}ms (url=${url}): ${String(error).slice(0, 200)}`)
  }
  if (stateFile) await saveStorageState(page, stateFile)
  return { mode: 'portal-credentials', url: await page.url() }
}
