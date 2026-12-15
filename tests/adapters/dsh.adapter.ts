import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { AppAdapter, CarrierKind, UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import { readablePath } from '../../scripts/deploy/verify-kit/paths.mjs'

export interface DshTestEnv {
  readonly baseUrl: string
  readonly token?: string | undefined
  readonly runtimeHome: string
  readonly workspaceDir: string
  readonly evidenceDir: string
  readonly profile: string
  readonly repoRoot: string
  readonly cookieFile?: string | undefined
  readonly restartCmd?: string | undefined
}

export interface AuthStatusState {
  readonly authenticated: boolean
  readonly status: number
  readonly unauthenticatedStatus: number
  readonly hasAuthCookie: boolean
  readonly launchTokenRequired: boolean
}

export interface SettingsNamespaceEntry {
  readonly ns?: string | undefined
  readonly namespace?: string | undefined
  readonly value?: unknown
  readonly base?: unknown
  readonly user?: unknown
  readonly revision?: number | string | undefined
}

export interface SettingsDescribeState {
  readonly writable?: boolean | undefined
  readonly hasDocument?: boolean | undefined
  readonly namespaces: readonly SettingsNamespaceEntry[]
  readonly byNamespace: Readonly<Record<string, unknown>>
}

export interface SessionsListState {
  readonly items: readonly {
    readonly sessionId: string
    readonly title?: string | undefined
    readonly archived?: boolean | undefined
    readonly pinned?: boolean | undefined
    readonly source: 'rpc' | 'disk'
  }[]
  readonly raw?: unknown
}

export interface SessionDetailState {
  readonly sessionId: string
  readonly exists: boolean
  readonly state: unknown
  readonly events: unknown
  readonly diskFiles: readonly string[]
}

export interface SessionExportState {
  readonly sessionId: string
  readonly mode: 'full' | 'brief'
  readonly status: number
  readonly ok: boolean
  readonly contentType: string
  readonly text: string
}

export interface SchedulesReadState {
  readonly catalog: readonly Record<string, unknown>[]
  readonly tasks: readonly Record<string, unknown>[]
  readonly proactiveTasks: readonly Record<string, unknown>[]
  readonly singleProactiveTargetSessionId: string | undefined
}

export interface WorkspaceReadState {
  readonly initialized?: boolean | undefined
  readonly defaultWorkspaceId?: string | undefined
  readonly pinnedSessionIds: readonly string[]
  readonly archivedSessionIds: readonly string[]
  readonly workspaces: readonly {
    readonly workspaceId: string
    readonly title?: string | undefined
    readonly path?: string | undefined
    readonly sessionIds: readonly string[]
  }[]
}

const APP_READY_SELECTOR = 'button[aria-label="新建会话"], button[aria-label="New session"]'
const OVERLAY_DISMISS_LABELS = ['我知道了', '知道了', 'Got it', 'OK', '确定', '确认', '继续', 'Continue', '关闭', 'Close', '跳过', 'Skip']
const DEFAULT_HOST = '127.0.0.1'

const originCookieJar = new Map<string, Map<string, string>>()
let rpcCounter = 0

function defaultDshDir(): string {
  return join(homedir(), '.dsh')
}

function defaultBaseUrl(): string {
  const explicit = process.env.DSH_BASE_URL ?? process.env.VERIFY_URL
  if (explicit && explicit.trim().length > 0) {
    return explicit.trim()
  }
  const host = process.env.DSH_HOST?.trim() || DEFAULT_HOST
  const port = process.env.DSH_PORT?.trim() || process.env.VERIFY_PORT?.trim() || '3091'
  return `http://${host}:${port}`
}

function buildLaunchTokenUrl(baseUrl: string, token: string): string {
  const url = new URL(baseUrl)
  url.searchParams.set('token', token)
  return url.toString()
}

function nextRpcId(): string {
  rpcCounter += 1
  return `atk-rpc-${String(Date.now())}-${String(rpcCounter)}`
}

function loadCookiesFromNetscapeFile(cookieFile: string | undefined, targetHost: string): Map<string, string> {
  const result = new Map<string, string>()
  if (!cookieFile || !existsSync(cookieFile)) return result
  const raw = readFileSync(cookieFile, 'utf8')
  for (const line of raw.split(/\r?\n/u)) {
    const cleaned = line.startsWith('#HttpOnly_') ? line.slice('#HttpOnly_'.length) : line
    if (!cleaned || cleaned.startsWith('#')) continue
    const parts = cleaned.split('\t')
    if (parts.length < 7) continue
    const domain = parts[0]?.replace(/^\./u, '') ?? ''
    const name = parts[5] ?? ''
    const value = parts[6] ?? ''
    if (!name) continue
    if (domain === targetHost || targetHost.endsWith(`.${domain}`)) {
      result.set(name, value)
    }
  }
  return result
}

function getCookieMap(env: DshTestEnv): Map<string, string> {
  const url = new URL(env.baseUrl)
  let jar = originCookieJar.get(url.origin)
  if (!jar) {
    jar = loadCookiesFromNetscapeFile(env.cookieFile, url.hostname)
    originCookieJar.set(url.origin, jar)
  }
  return jar
}

function formatCookieHeader(jar: Map<string, string>): string {
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ')
}

function storeResponseCookies(jar: Map<string, string>, headers: Headers): void {
  const headerList = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : (headers.get('set-cookie') ? [headers.get('set-cookie')!] : [])
  for (const line of headerList) {
    const pair = line.split(';', 1)[0]?.trim()
    if (!pair) continue
    const eq = pair.indexOf('=')
    if (eq <= 0) continue
    jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim())
  }
}

async function fetchWithJar(env: DshTestEnv, pathOrUrl: string, init: RequestInit = {}): Promise<Response> {
  const url = pathOrUrl.startsWith('http') ? new URL(pathOrUrl) : new URL(pathOrUrl, env.baseUrl)
  const jar = getCookieMap(env)
  const headers = new Headers(init.headers)
  const cookieHeader = formatCookieHeader(jar)
  if (cookieHeader && !headers.has('cookie')) {
    headers.set('cookie', cookieHeader)
  }
  const response = await fetch(url.toString(), {
    ...init,
    headers,
  })
  storeResponseCookies(jar, response.headers)
  return response
}

async function ensureAuthenticatedHttp(env: DshTestEnv): Promise<{ status: number; unauthenticatedStatus: number }> {
  const unauthProbe = await fetch(new URL('/', env.baseUrl).toString(), { redirect: 'manual' })
  const unauthenticatedStatus = unauthProbe.status

  const jar = getCookieMap(env)
  if (jar.size > 0) {
    const authedProbe = await fetchWithJar(env, '/', { redirect: 'manual' })
    if (authedProbe.status === 200) {
      return { status: authedProbe.status, unauthenticatedStatus }
    }
  }

  if (unauthenticatedStatus === 200) {
    return { status: 200, unauthenticatedStatus }
  }

  if (env.token) {
    const authUrl = buildLaunchTokenUrl(env.baseUrl, env.token)
    await fetchWithJar(env, authUrl, { redirect: 'manual' })
    const afterProbe = await fetchWithJar(env, '/', { redirect: 'manual' })
    return { status: afterProbe.status, unauthenticatedStatus }
  }

  return { status: unauthenticatedStatus, unauthenticatedStatus }
}

async function callGatewayRpc<T>(env: DshTestEnv, method: string, args: Record<string, unknown> = {}): Promise<T> {
  await ensureAuthenticatedHttp(env)
  const endpoint = new URL(`/api/${method}`, env.baseUrl).toString()
  const rpcId = nextRpcId()
  const response = await fetchWithJar(env, endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      type: 'client-request',
      rpcId,
      method,
      payload: { args },
    }),
  })
  if (!response.ok) {
    const bodyText = await response.text().catch(() => '')
    throw new Error(`RPC ${method} failed with HTTP ${String(response.status)}: ${bodyText.slice(0, 240)}`)
  }
  const envelope = (await response.json()) as {
    readonly type?: string
    readonly result?: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error?: { readonly code?: string; readonly message?: string } }
  }
  if (!envelope.result) {
    throw new Error(`RPC ${method} returned invalid envelope`)
  }
  if (!envelope.result.ok) {
    const errCode = envelope.result.error?.code ?? 'rpc-error'
    const errMsg = envelope.result.error?.message ?? 'unknown RPC failure'
    throw new Error(`RPC ${method} error [${errCode}]: ${errMsg}`)
  }
  return envelope.result.value
}

async function dismissOnboardingOverlays(ui: UiFlowSession): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    const dismissed = await ui.evaluate((labels: readonly string[]) => {
      const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')]
      for (const dialog of dialogs) {
        const text = (dialog.textContent ?? '').trim()
        const isOnboarding = /免责|声明|欢迎|Welcome|Disclaimer|Terms|使用前/iu.test(text)
        if (!isOnboarding) continue
        const button = [...dialog.querySelectorAll('button')].find((btn) => {
          const btnText = (btn.textContent ?? '').replace(/\s+/gu, ' ').trim()
          const aria = (btn.getAttribute('aria-label') ?? '').trim()
          return labels.includes(btnText) || labels.includes(aria)
        })
        if (button) {
          button.click()
          return true
        }
      }
      return false
    }, OVERLAY_DISMISS_LABELS)
    if (!dismissed) break
    await ui.waitForTimeout(200)
  }
}

function readJsonIfExists<T>(filePath: string): T | undefined {
  if (!existsSync(filePath)) return undefined
  return JSON.parse(readFileSync(filePath, 'utf8')) as T
}

function findSessionDirsOnDisk(runtimeHome: string, sessionId?: string): string[] {
  const root = readablePath(join(runtimeHome, 'sessions'))
  if (!existsSync(root)) return []
  const matches: string[] = []
  for (const bucket of readdirSync(root)) {
    const bucketDir = join(root, bucket)
    let entries: string[]
    try {
      entries = readdirSync(bucketDir)
    } catch {
      continue
    }
    for (const name of entries) {
      if (!name.startsWith('session-')) continue
      if (sessionId && name !== sessionId && !name.endsWith(`-${sessionId}`)) continue
      matches.push(join(bucketDir, name))
    }
  }
  return matches.sort()
}

async function waitForAppReadyInUi(ui: UiFlowSession, timeoutMs = 45000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ready = await ui.evaluate(() => {
      return [...document.querySelectorAll('button[aria-label]')].some((btn) => {
        const label = btn.getAttribute('aria-label')
        return label === '新建会话' || label === 'New session'
      })
    })
    if (ready) return
    await dismissOnboardingOverlays(ui)
    await ui.waitForTimeout(300)
  }
  throw new Error(`Timed out after ${String(timeoutMs)}ms waiting for DSH shell ready (${APP_READY_SELECTOR})`)
}

async function waitForHttpReachable(baseUrl: string, timeoutMs = 60000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(new URL('/', baseUrl).toString(), { redirect: 'manual' })
      if (res.status === 200 || res.status === 401 || res.status === 303) {
        return
      }
    } catch {
      // Server still booting; continue polling until deadline.
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error(`DSH server at ${baseUrl} did not become reachable within ${String(timeoutMs)}ms`)
}

async function readSettingsState(env: DshTestEnv): Promise<SettingsDescribeState> {
  const raw = await callGatewayRpc<{
    readonly writable?: boolean
    readonly hasDocument?: boolean
    readonly namespaces?: readonly SettingsNamespaceEntry[]
  }>(env, 'settings/describe', {})
  const namespaces = raw.namespaces ?? []
  const byNamespace: Record<string, unknown> = {}
  for (const entry of namespaces) {
    const key = entry.ns ?? entry.namespace
    if (key) {
      byNamespace[key] = entry.value
    }
  }
  return {
    writable: raw.writable,
    hasDocument: raw.hasDocument,
    namespaces,
    byNamespace,
  }
}

async function readSessionsListState(env: DshTestEnv): Promise<SessionsListState> {
  try {
    const raw = await callGatewayRpc<{
      readonly items?: readonly {
        readonly sessionId: string
        readonly title?: string
        readonly archived?: boolean
        readonly pinned?: boolean
      }[]
    }>(env, 'session/list', { _request: {} })
    const items = (raw.items ?? []).map((item) => ({
      sessionId: item.sessionId,
      ...(item.title !== undefined ? { title: item.title } : {}),
      ...(item.archived !== undefined ? { archived: item.archived } : {}),
      ...(item.pinned !== undefined ? { pinned: item.pinned } : {}),
      source: 'rpc' as const,
    }))
    return { items, raw }
  } catch (rpcErr) {
    const wsDisk = readWorkspaceStateFromDisk(env)
    const dirs = findSessionDirsOnDisk(env.runtimeHome)
    if (dirs.length === 0 && !wsDisk) {
      throw rpcErr
    }
    const items = dirs.map((dir) => {
      const name = dir.split('/').pop() ?? dir
      return {
        sessionId: name,
        archived: wsDisk?.archivedSessionIds.includes(name),
        pinned: wsDisk?.pinnedSessionIds.includes(name),
        source: 'disk' as const,
      }
    })
    return { items }
  }
}

function readWorkspaceStateFromDisk(env: DshTestEnv): WorkspaceReadState | undefined {
  const wsPath = readablePath(join(env.runtimeHome, 'storages', 'workspace.json'))
  const raw = readJsonIfExists<{
    readonly global?: {
      readonly initialized?: boolean
      readonly defaultWorkspaceId?: string
      readonly pinnedSessionIds?: readonly string[]
      readonly archivedSessionIds?: readonly string[]
    }
    readonly tables?: {
      readonly workspaces?: Readonly<Record<string, {
        readonly workspaceId?: string
        readonly title?: string
        readonly path?: string
        readonly sessionIds?: readonly string[]
      }>>
    }
  }>(wsPath)
  if (!raw) return undefined
  const workspacesMap = raw.tables?.workspaces ?? {}
  const workspaces = Object.entries(workspacesMap).map(([id, ws]) => ({
    workspaceId: ws.workspaceId ?? id,
    ...(ws.title !== undefined ? { title: ws.title } : {}),
    ...(ws.path !== undefined ? { path: ws.path } : {}),
    sessionIds: ws.sessionIds ?? [],
  }))
  return {
    initialized: raw.global?.initialized,
    defaultWorkspaceId: raw.global?.defaultWorkspaceId,
    pinnedSessionIds: raw.global?.pinnedSessionIds ?? [],
    archivedSessionIds: raw.global?.archivedSessionIds ?? [],
    workspaces,
  }
}

async function readSessionDetailState(env: DshTestEnv, sessionId: string): Promise<SessionDetailState> {
  const diskDirs = findSessionDirsOnDisk(env.runtimeHome, sessionId)
  const diskFiles = diskDirs.flatMap((dir) => {
    try {
      return readdirSync(dir).map((file) => join(dir, file))
    } catch {
      return []
    }
  })

  let state: unknown = null
  let events: unknown = null
  let rpcFound = false
  try {
    state = await callGatewayRpc(env, 'session/state', { request: { sessionId } })
    rpcFound = true
  } catch {
    state = null
  }
  try {
    events = await callGatewayRpc(env, 'session/events', { request: { sessionId, limit: 100 } })
    rpcFound = true
  } catch {
    events = null
  }

  return {
    sessionId,
    exists: rpcFound || diskDirs.length > 0,
    state,
    events,
    diskFiles,
  }
}

async function readSchedulesState(env: DshTestEnv): Promise<SchedulesReadState> {
  let catalog: readonly Record<string, unknown>[] = []
  try {
    catalog = await callGatewayRpc<readonly Record<string, unknown>[]>(env, 'schedule/catalog', {})
  } catch {
    catalog = []
  }

  const diskStore = readJsonIfExists<{
    readonly tables?: {
      readonly tasks?: Readonly<Record<string, {
        readonly record?: { readonly title?: string }
        readonly target?: { readonly sessionId?: string }
      }>>
    }
  }>(readablePath(join(env.runtimeHome, 'storages', 'schedule.json')))
  const diskTasks = diskStore?.tables?.tasks ? Object.values(diskStore.tables.tasks) : []
  const tasks = diskTasks.length > 0 ? diskTasks : catalog

  const proactiveTasks = tasks.filter((task) => {
    const rec = task.record as { readonly title?: string } | undefined
    const title = rec?.title ?? (task.title as string | undefined) ?? ''
    return title.startsWith('proactive:')
  })

  const targetIds = new Set<string>()
  for (const task of proactiveTasks) {
    const target = task.target as { readonly sessionId?: string } | undefined
    const directSessionId = (task as { readonly sessionId?: string }).sessionId
    const targetId = target?.sessionId ?? directSessionId
    if (targetId) targetIds.add(targetId)
  }

  return {
    catalog,
    tasks,
    proactiveTasks,
    singleProactiveTargetSessionId: targetIds.size === 1 ? [...targetIds][0] : undefined,
  }
}

async function fetchJsonEndpoint(
  env: DshTestEnv,
  path: string,
  method: 'GET' | 'POST',
  body?: unknown,
): Promise<{ status: number; ok: boolean; data: unknown }> {
  await ensureAuthenticatedHttp(env)
  const response = await fetchWithJar(env, path, {
    method,
    headers: {
      accept: 'application/json',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const rawText = await response.text()
  let data: unknown = rawText
  try {
    data = rawText ? JSON.parse(rawText) : null
  } catch {
    data = rawText
  }
  return { status: response.status, ok: response.ok, data }
}

function resolveDshEnv(options?: { carrier?: CarrierKind; journeyId?: string; targetUrl?: string }): DshTestEnv {
  const dshDir = defaultDshDir()
  const baseUrl = options?.targetUrl?.trim() || defaultBaseUrl()
  const token = process.env.DSH_TOKEN?.trim() || process.env.VERIFY_TOKEN?.trim() || undefined
  const runtimeHome =
    process.env.DSH_RUNTIME_HOME?.trim()
    || process.env.VERIFY_HOME?.trim()
    || join(dshDir, 'verify-3091', 'runtime-home')
  const normalizedRuntimeHome = runtimeHome.replaceAll('\\', '/').replace(/\/+$/u, '')
  const parentSlash = normalizedRuntimeHome.lastIndexOf('/')
  const workspaceDir =
    process.env.DSH_WORKSPACE_DIR?.trim()
    || (parentSlash > 0 ? `${normalizedRuntimeHome.slice(0, parentSlash)}/workspace` : join(resolve(runtimeHome, '..'), 'workspace'))
  const evidenceDir =
    process.env.DSH_EVIDENCE_DIR?.trim()
    || join(dshDir, 'evidence', 'journeys')
  const cookieFile =
    process.env.DSH_COOKIE_FILE?.trim()
    || process.env.VERIFY_COOKIE_FILE?.trim()
    || join(dshDir, 'verify-3091', 'cookies.txt')
  const restartCmd = process.env.DSH_RESTART_CMD?.trim() || undefined
  const repoRoot = process.env.DSH_REPO_DIR?.trim() || process.env.VERIFY_TARGET?.trim() || resolve(process.cwd())
  const profile = process.env.DSH_PROFILE?.trim() || 'web'

  return {
    baseUrl,
    ...(token !== undefined ? { token } : {}),
    runtimeHome,
    workspaceDir,
    evidenceDir,
    profile,
    repoRoot,
    cookieFile,
    ...(restartCmd !== undefined ? { restartCmd } : {}),
  }
}

export const dshAdapter: AppAdapter<DshTestEnv> & {
  resolveEnv(options?: { carrier?: CarrierKind; journeyId?: string; targetUrl?: string }): DshTestEnv
} = {
  resolveEnv(options?: { carrier?: CarrierKind; journeyId?: string; targetUrl?: string }): DshTestEnv {
    return resolveDshEnv(options)
  },

  async authenticate(ui: UiFlowSession, _role: string, env?: DshTestEnv): Promise<void> {
    const resolved = env ?? resolveDshEnv({ carrier: ui.carrier })
    await ensureAuthenticatedHttp(resolved)

    const currentUrl = await ui.url().catch(() => '')
    const targetOrigin = new URL(resolved.baseUrl).origin
    if (currentUrl.startsWith(targetOrigin)) {
      const currentStatus = await ui.evaluate(async () => {
        try {
          const res = await fetch('/', { redirect: 'manual' })
          return res.status
        } catch {
          return 0
        }
      }).catch(() => 0)
      if (currentStatus === 200) {
        await dismissOnboardingOverlays(ui)
        await waitForAppReadyInUi(ui)
        return
      }
    }

    if (resolved.token) {
      const loginTarget = buildLaunchTokenUrl(resolved.baseUrl, resolved.token)
      await ui.goto(loginTarget, { waitUntil: 'commit', timeout: 30000 })
    } else {
      await ui.goto(resolved.baseUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
    }

    await dismissOnboardingOverlays(ui)
    await waitForAppReadyInUi(ui)
  },

  async waitForReady(ui: UiFlowSession, _env: DshTestEnv): Promise<void> {
    await dismissOnboardingOverlays(ui)
    await waitForAppReadyInUi(ui)
  },

  async restartApp(env: DshTestEnv, ui?: UiFlowSession): Promise<void> {
    if (env.restartCmd) {
      const result = spawnSync('bash', ['-lc', env.restartCmd], {
        cwd: env.repoRoot,
        stdio: 'pipe',
        encoding: 'utf8',
        timeout: 180000,
      })
      if (result.status !== 0) {
        throw new Error(`DSH restartApp failed (exit ${String(result.status)}): ${result.stderr || result.stdout}`)
      }
      await waitForHttpReachable(env.baseUrl)
    } else if (process.env.DSH_REQUIRE_HARD_RESTART === '1') {
      throw new Error('DSH_RESTART_CMD is required when DSH_REQUIRE_HARD_RESTART=1')
    }

    if (ui) {
      await ui.goto('about:blank', { waitUntil: 'domcontentloaded' })
      await ui.goto(env.baseUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await dismissOnboardingOverlays(ui)
      await waitForAppReadyInUi(ui)
    }
  },

  async seedState(env: DshTestEnv): Promise<void> {
    await ensureAuthenticatedHttp(env)
  },

  async cleanupState(_env: DshTestEnv): Promise<void> {
    // Individual journeys restore any modified settings/DOM state in their own cleanup hooks.
  },

  async readBackendState<T>(query: string, env: DshTestEnv): Promise<T> {
    if (query === 'auth:status' || query === 'auth:token-cookie') {
      const probe = await ensureAuthenticatedHttp(env)
      const jar = getCookieMap(env)
      const hasAuthCookie = [...jar.keys()].some((name) => name.startsWith('dsh-auth-'))
      const result: AuthStatusState = {
        authenticated: probe.status === 200,
        status: probe.status,
        unauthenticatedStatus: probe.unauthenticatedStatus,
        hasAuthCookie,
        launchTokenRequired: probe.unauthenticatedStatus === 401 || probe.unauthenticatedStatus === 303,
      }
      return result as T
    }

    if (query === 'settings:state') {
      return (await readSettingsState(env)) as T
    }

    if (query === 'sessions:list') {
      return (await readSessionsListState(env)) as T
    }

    if (query.startsWith('session:export-brief:')) {
      const sessionId = query.slice('session:export-brief:'.length)
      await ensureAuthenticatedHttp(env)
      const url = `/api/session.export?sessionId=${encodeURIComponent(sessionId)}&includeDescendants=true&mode=brief`
      const res = await fetchWithJar(env, url, { method: 'GET' })
      const text = await res.text()
      const state: SessionExportState = {
        sessionId,
        mode: 'brief',
        status: res.status,
        ok: res.ok,
        contentType: res.headers.get('content-type') ?? '',
        text,
      }
      return state as T
    }

    if (query.startsWith('session:export:')) {
      const sessionId = query.slice('session:export:'.length)
      await ensureAuthenticatedHttp(env)
      const url = `/api/session.export?sessionId=${encodeURIComponent(sessionId)}&includeDescendants=true&mode=full`
      const res = await fetchWithJar(env, url, { method: 'GET' })
      const text = await res.text()
      const state: SessionExportState = {
        sessionId,
        mode: 'full',
        status: res.status,
        ok: res.ok,
        contentType: res.headers.get('content-type') ?? '',
        text,
      }
      return state as T
    }

    if (query.startsWith('session:')) {
      const sessionId = query.slice('session:'.length)
      return (await readSessionDetailState(env, sessionId)) as T
    }

    if (query === 'skills:list') {
      const [listRes, marketRes] = await Promise.all([
        fetchJsonEndpoint(env, '/api/dsh-skill-center/list', 'GET'),
        fetchJsonEndpoint(env, '/api/dsh-skill-center/market', 'GET'),
      ])
      return {
        listStatus: listRes.status,
        list: listRes.data,
        marketStatus: marketRes.status,
        market: marketRes.data,
      } as T
    }

    if (query === 'plugins:list') {
      const [plugins, bundles] = await Promise.all([
        callGatewayRpc<unknown[]>(env, 'pluginManager/listPlugins', {}),
        callGatewayRpc<unknown[]>(env, 'pluginManager/listBundles', {}),
      ])
      return { plugins, bundles } as T
    }

    if (query === 'schedules:list') {
      return (await readSchedulesState(env)) as T
    }

    if (query === 'workspace:list') {
      const fromDisk = readWorkspaceStateFromDisk(env)
      if (fromDisk) return fromDisk as T
      const sessions = await readSessionsListState(env)
      const fallback: WorkspaceReadState = {
        pinnedSessionIds: sessions.items.filter((i) => i.pinned).map((i) => i.sessionId),
        archivedSessionIds: sessions.items.filter((i) => i.archived).map((i) => i.sessionId),
        workspaces: [],
      }
      return fallback as T
    }

    if (query === 'knowledge:status') {
      return (await fetchJsonEndpoint(env, '/knowledge-base/api/status', 'POST', {})) as T
    }

    if (query === 'knowledge:config') {
      return (await fetchJsonEndpoint(env, '/knowledge-base/api/config', 'POST', {})) as T
    }

    throw new Error(`Unsupported DSH backend state query: '${query}'`)
  },
}

/** Update a single settings namespace via Typert Gateway RPC for setup/cleanup restoration. */
export async function updateDshSettingsNamespace(
  env: DshTestEnv,
  ns: string,
  patch: Record<string, unknown>,
): Promise<unknown> {
  return callGatewayRpc(env, 'settings/update', { ns, patch })
}

/** Enable or disable one profile bundle via Typert Gateway RPC for setup/cleanup restoration. */
export async function setDshBundleEnabled(
  env: DshTestEnv,
  name: string,
  enabled: boolean,
): Promise<unknown> {
  return callGatewayRpc(env, 'pluginManager/setBundleEnabled', { name, enabled })
}
