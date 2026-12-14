/** Playwright-style fixture runner for ego-browser acceptance tasks: worker/test scopes, serial execution, reverse teardown. */
import * as login from './ego-login.mjs'
import * as pageHelpers from './ego-page.mjs'
import * as flowsModule from './flows.mjs'
import * as shotModule from './shot.mjs'
import * as assertModule from './assert.mjs'
import { resolveTaskSpace } from './ego-space.mjs'

const state = { builtins: new Map(), tests: [], config: null }

/**
 * Register runner configuration and the built-in fixtures (target/auth/page/flows/shot/assert).
 * Called by the generated ego entry before the task module loads; `auth` is an auto worker fixture,
 * so every run logs in exactly once and reuses the storageState file when it is still valid.
 * @param config - `{target, runDir}`; target is the run-ego target.json object.
 * @returns the base test function.
 */
export function configure(config) {
  state.config = config
  state.builtins.set('target', { scope: 'worker', auto: false, fn: async ({}, use) => { await use(config.target) } })
  state.builtins.set('page', {
    scope: 'worker',
    auto: false,
    fn: async ({ target }, use) => {
      const { task } = await resolveTaskSpace(target.spaceName || 'verify-kit')
      const page = await pageHelpers.openPage(task, { viewport: pageHelpers.DESKTOP_VIEWPORT })
      await use(page)
      await task.finish({ keep: [] })
    },
  })
  state.builtins.set('auth', {
    scope: 'worker',
    auto: true,
    fn: async ({ page, target }, use) => {
      if (target.noAuth) {
        await page.goto(target.url.replace(/\?.*$/u, ''), { waitUntil: 'domcontentloaded', timeout: 45000 })
        await use({ mode: 'no-auth', url: target.url })
        return
      }
      const result = target.carrier === 'portal'
        ? await login.loginPortal(page, {
          baseUrl: target.portalUrl,
          credentialsFile: target.credentialsFile,
          stateFile: target.stateFile,
          distro: target.distro,
        })
        : await login.loginDsh(page, {
          baseUrl: target.url,
          token: target.token,
          cookieFile: target.cookieFileUnc || target.cookieFile,
          stateFile: target.stateFile,
          distro: target.distro,
        })
      await pageHelpers.acknowledgeOverlays(page)
      await use(result)
    },
  })
  state.builtins.set('flows', { scope: 'test', auto: false, fn: async ({}, use) => { await use(flowsModule) } })
  state.builtins.set('shot', {
    scope: 'test',
    auto: false,
    fn: async ({ page, target }, use) => {
      await use({
        VIEWPORTS: shotModule.VIEWPORTS,
        set: options => shotModule.shotSet(page, { dir: target.shotDir, distro: target.distro, ...options }),
      })
    },
  })
  state.builtins.set('assert', { scope: 'test', auto: false, fn: async ({}, use) => { await use(assertModule) } })
  return test
}

function fixtureNames(fn) {
  const match = fn.toString().match(/\(\s*\{([^}]*)\}\s*[,)]/u)
  if (!match) return []
  return match[1].split(',').map(part => part.trim().split(/[:=]/u)[0].trim()).filter(Boolean)
}

function normalize(definition) {
  if (typeof definition === 'function') return { fn: definition, scope: 'test', auto: false }
  if (definition && typeof definition === 'object' && typeof definition.fixture === 'function') {
    return { fn: definition.fixture, scope: definition.scope ?? 'test', auto: Boolean(definition.auto) }
  }
  return { fn: async ({}, use) => { await use(definition) }, scope: 'test', auto: false }
}

async function instantiate(name, fixtures, workerCache, testEntries, stack) {
  const definition = fixtures.get(name)
  if (!definition) throw new Error(`verify-kit: unknown fixture '${name}'`)
  if (definition.scope === 'worker' && workerCache.has(name)) return workerCache.get(name)
  if (stack.includes(name)) throw new Error(`verify-kit: fixture cycle ${[...stack, name].join(' → ')}`)
  const deps = {}
  for (const dep of fixtureNames(definition.fn)) {
    deps[dep] = (await instantiate(dep, fixtures, workerCache, testEntries, [...stack, name])).value
  }
  let resolveUsed
  let resolveDone
  const used = new Promise(resolve => { resolveUsed = resolve })
  const done = new Promise(resolve => { resolveDone = resolve })
  const fnPromise = definition.fn(deps, async value => {
    resolveUsed(value)
    await done
  })
  fnPromise.catch(error => { resolveUsed(Promise.reject(error)) })
  const value = await Promise.race([
    used,
    fnPromise.then(
      () => { throw new Error(`verify-kit: fixture '${name}' returned without calling use()`) },
      error => { throw error },
    ),
  ])
  const entry = {
    value,
    teardown: async () => {
      resolveDone()
      await fnPromise
    },
  }
  if (definition.scope === 'worker') workerCache.set(name, entry)
  else testEntries.push(entry)
  return entry
}

function createTest(overrides) {
  const register = (name, fn, options = {}) => {
    const fixtures = new Map(state.builtins)
    for (const [key, definition] of overrides) fixtures.set(key, definition)
    state.tests.push({ name, fn, fixtures, timeout: options.timeout ?? 180000 })
  }
  register.extend = extra => {
    const merged = new Map(overrides)
    for (const [key, definition] of Object.entries(extra)) merged.set(key, normalize(definition))
    return createTest(merged)
  }
  register.run = run
  register.configure = configure
  return register
}

/**
 * Run every registered test serially: auto worker fixtures first, per-test fixtures around each test,
 * reverse teardown afterwards. A failed setup blocks the remaining tests with the setup error recorded.
 * @returns summary `{total, passed, failed, results}`; each result carries name/status/durationMs and error text.
 */
export async function run() {
  if (!state.config) throw new Error('verify-kit: configure() must run before test.run()')
  const workerCache = new Map()
  const results = []
  let setupError
  for (const [name, definition] of state.builtins) {
    if (definition.scope !== 'worker' || !definition.auto) continue
    try {
      await instantiate(name, state.builtins, workerCache, [], [])
    } catch (error) {
      setupError = String(error && error.stack || error).slice(0, 2000)
      break
    }
  }
  for (const registered of state.tests) {
    const started = Date.now()
    if (setupError) {
      results.push({ name: registered.name, status: 'blocked', error: setupError, durationMs: 0 })
      continue
    }
    const testEntries = []
    let status = 'passed'
    let errorText
    try {
      const values = {}
      for (const name of fixtureNames(registered.fn)) {
        values[name] = (await instantiate(name, registered.fixtures, workerCache, testEntries, [])).value
      }
      let timer
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`verify-kit: test timed out after ${String(registered.timeout)}ms`)), registered.timeout)
      })
      try {
        await Promise.race([registered.fn(values), timeout])
      } finally {
        clearTimeout(timer)
      }
    } catch (error) {
      status = 'failed'
      errorText = String(error && error.stack || error).slice(0, 2000)
    }
    for (const entry of testEntries.reverse()) {
      try {
        await entry.teardown()
      } catch (teardownError) {
        status = 'failed'
        errorText = `${errorText ?? ''}\nteardown: ${String(teardownError).slice(0, 500)}`.trim()
      }
    }
    results.push({ name: registered.name, status, durationMs: Date.now() - started, ...errorText ? { error: errorText } : {} })
    console.log(`[verify-kit] ${status} ${registered.name} (${String(Date.now() - started)}ms)`)
  }
  for (const [, entry] of [...workerCache.entries()].reverse()) {
    try {
      await entry.teardown()
    } catch (teardownError) {
      console.log(`[verify-kit] worker teardown error: ${String(teardownError).slice(0, 500)}`)
    }
  }
  const failed = results.filter(result => result.status !== 'passed').length
  const summary = { total: results.length, passed: results.length - failed, failed, results }
  console.log(`[verify-kit] summary ${JSON.stringify(summary)}`)
  return summary
}

/** Base test function; `test.extend({...})` returns a new test with merged fixture definitions. */
export const test = createTest(new Map())
