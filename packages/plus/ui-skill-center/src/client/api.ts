/**
 * Skill center API client. Talks to the host route family over same-origin
 * fetch; the host owns the trust fence.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/api
 */

/** Route paths, mirrored from the host (`src/index.ts` ROUTES). */
const API = {
  list: 'api/dsh-skill-center/list',
  setEnabled: 'api/dsh-skill-center/set-enabled',
  create: 'api/dsh-skill-center/create',
  remove: 'api/dsh-skill-center/delete',
  content: 'api/dsh-skill-center/content',
  files: 'api/dsh-skill-center/files',
  file: 'api/dsh-skill-center/file',
  translationProgress: 'api/dsh-skill-center/translation-progress',
  installGithub: 'api/dsh-skill-center/install-github',
  market: 'api/dsh-skill-center/market',
  marketInstall: 'api/dsh-skill-center/market/install',
  plaza: 'integrations/dataops/skill-plaza',
  reviewContext: 'integrations/dataops/review-context',
  rbac: 'integrations/dataops/rbac',
} as const

/** Level and group key the host assigns to skills that ship inside the runtime. */
export const BUNDLED_LEVEL = 'bundled'

/**
 * Resolve one host route against the document's base URI.
 *
 * The same plugin is served at the origin root (`http://host/` → `/api/...`) and
 * under the DataOps same-origin gateway (`http://host/dsh/` → `/dsh/api/...`).
 * A leading slash would pin every request to the origin root and 404 inside the
 * iframe; a relative path keeps both deployments on the route family the host
 * registered.
 * @param path - route path relative to the document base.
 * @returns absolute URL for fetch.
 */
const routeUrl = (path: string): string => {
  const base = typeof document === 'undefined' ? 'http://localhost/' : document.baseURI
  return new URL(path, base).href
}

/** Chinese copy for one skill, when a translation file exists beside it. */
export interface SkillEntryTranslation {
  title: string
  description: string
}

/** One skill's instruction body, as the content route serves it. */
export interface SkillContent {
  name: string
  content: string
}

/** One file of a skill package, as the files route serves it. */
export interface SkillFileEntry {
  path: string
  size: number
}

/** The skill package's real file list, as the files route serves it. */
export interface SkillFilesPayload {
  name: string
  /** `dir` for a directory bundle, `file` for a flat Markdown skill. */
  root: 'dir' | 'file'
  /** The skill's main file name, relative to the package root. */
  main: string
  files: SkillFileEntry[]
  truncated: boolean
}

/** One selected package file's preview, as the file route serves it. */
export interface SkillFileContent {
  name: string
  file: string
  content: string
  truncated: boolean
  binary: boolean
}

/** Translated share of the skill set, as the translation script recorded it. */
export interface TranslationProgress {
  total: number
  done: number
  current: string | null
  finishedAt: string | null
}

/** One skill entry as the host serves it. */
export interface SkillEntry {
  name: string
  description: string
  /** One-line introduction from the skill's `summary` frontmatter; the subtitle prefers it over the routing description. */
  summary?: string
  whenToUse?: string
  provider?: string
  level: string
  path?: string
  /** True when discovered through a symlink; deletion is refused. */
  linked?: boolean
  modelInvocable: boolean
  userInvocable: boolean
  workspaceRoot?: string
  workspaceName?: string
  isActiveWorkspace?: boolean
  /** Explicit market category from the skill's `category` frontmatter, when declared. */
  category?: string
  /** The skill's own icon, else the owning package's icon, as a data URL when the host serves one; the row and detail head prefer it over the semantic mark. */
  icon?: string
  /** Chinese copy rendered in place of the English values; the registry keeps its own. */
  i18n?: SkillEntryTranslation
}

/** One group as the host serves it. */
export interface GroupPayload {
  key: string
  title: string
  skills: SkillEntry[]
}

/** One selectable workspace. */
export interface WorkspaceItem {
  root: string
  name: string
  active: boolean
}

/** The list route's payload. */
export interface ListPayload {
  cwd: string
  projectRoots: string[]
  complete: boolean
  groups: GroupPayload[]
  workspaces?: WorkspaceItem[]
}

/** One plaza record returned by the sharing bridge. */
export interface PlazaSkill {
  id: number
  name: string
  reviewStatus?: 'pending' | 'approved' | 'rejected'
  visibility?: 'global' | 'department' | 'private'
  departmentCode?: string
  departmentName?: string
  sharedByMe?: boolean
  reviewNote?: string
  updatedAt?: string
}

/** The sharing bridge could not answer (503): show local/disabled, never fake a status. */
export class PlazaUnavailableError extends Error {}

/** One thrown API error carrying the host's message. */
export class ApiError extends Error {}

/** The public markets the host aggregates. */
export type MarketSourceId = 'clawhub' | 'lobehub' | 'skills-sh'

/** What one market source could do on the last read. */
export type MarketSourceState = 'ok' | 'stale' | 'error' | 'needs-auth' | 'rate-limited'

/** One market source's outcome, reported beside the merged rows. */
export interface MarketSourceStatus {
  source: MarketSourceId
  state: MarketSourceState
  message?: string
  fetchedAt?: string
}

/** One public-market entry as the host serves it. */
export interface MarketSkill {
  source: MarketSourceId
  id: string
  name: string
  displayName?: string
  description?: string
  tags: string[]
  installs?: number
  updatedAt?: string
  url?: string
  origin?: string
  risk?: { suspicious?: boolean; verdict?: 'clean' | 'suspicious' | 'malicious' }
}

/** The merged market listing and every source's outcome. */
export interface MarketListing {
  query: string
  skills: MarketSkill[]
  sources: MarketSourceStatus[]
}

/** The market source ids the client accepts from the wire. */
const MARKET_SOURCE_IDS: readonly MarketSourceId[] = ['clawhub', 'lobehub', 'skills-sh']

/** Narrow one wire row to a market entry; anything else is dropped. */
function asMarketSkill(value: unknown): MarketSkill | null {
  if (typeof value !== 'object' || value === null) return null
  const row = value as Record<string, unknown>
  const source = MARKET_SOURCE_IDS.find(id => id === row.source)
  if (source === undefined || typeof row.id !== 'string' || typeof row.name !== 'string') return null
  const risk = typeof row.risk === 'object' && row.risk !== null ? row.risk as Record<string, unknown> : undefined
  const verdict = risk?.verdict === 'clean' || risk?.verdict === 'suspicious' || risk?.verdict === 'malicious' ? risk.verdict : undefined
  return {
    source,
    id: row.id,
    name: row.name,
    ...typeof row.displayName === 'string' ? { displayName: row.displayName } : {},
    ...typeof row.description === 'string' ? { description: row.description } : {},
    tags: Array.isArray(row.tags) ? row.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    ...typeof row.installs === 'number' ? { installs: row.installs } : {},
    ...typeof row.updatedAt === 'string' ? { updatedAt: row.updatedAt } : {},
    ...typeof row.url === 'string' ? { url: row.url } : {},
    ...typeof row.origin === 'string' ? { origin: row.origin } : {},
    ...risk === undefined ? {} : { risk: { ...risk.suspicious === true ? { suspicious: true } : {}, ...verdict === undefined ? {} : { verdict } } },
  }
}

/** Narrow the market listing payload at the wire boundary. */
function asMarketListing(value: unknown): MarketListing {
  const row = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
  const skills = Array.isArray(row.skills) ? row.skills.flatMap(entry => asMarketSkill(entry) ?? []) : []
  const sources = Array.isArray(row.sources)
    ? row.sources.flatMap(entry => {
      if (typeof entry !== 'object' || entry === null) return []
      const status = entry as Record<string, unknown>
      const source = MARKET_SOURCE_IDS.find(id => id === status.source)
      const rawState = typeof status.state === 'string' ? status.state : undefined
      const state = rawState === 'ok' || rawState === 'stale' || rawState === 'error' || rawState === 'needs-auth' || rawState === 'rate-limited' ? rawState : undefined
      if (source === undefined || state === undefined) return []
      return [{
        source,
        state,
        ...typeof status.message === 'string' ? { message: status.message } : {},
        ...typeof status.fetchedAt === 'string' ? { fetchedAt: status.fetchedAt } : {},
      }]
    })
    : []
  return { query: typeof row.query === 'string' ? row.query : '', skills, sources }
}

/** Skill center API client. */
export class SkillApi {
  /** Fetch the grouped skill list. */
  async list(cwd?: string): Promise<ListPayload> {
    const url = typeof cwd === 'string' && cwd.trim() !== ''
      ? `${routeUrl(API.list)}?cwd=${encodeURIComponent(cwd)}`
      : routeUrl(API.list)
    return this.request<ListPayload>(url)
  }

  /** Enable or disable a skill by rewriting its frontmatter flag. */
  async setEnabled(name: string, path: string, enabled: boolean): Promise<{ name: string; enabled: boolean }> {
    return this.request(routeUrl(API.setEnabled), { method: 'POST', body: { name, path, enabled } })
  }

  /** Create a skill file under the user or project root. */
  async create(payload: {
    root: 'user' | 'project'
    name: string
    description: string
    whenToUse?: string
    content?: string
  }): Promise<{ ok: true; name: string; path: string }> {
    return this.request(routeUrl(API.create), { method: 'POST', body: payload })
  }

  /** Delete a skill by moving it into the recoverable trash. */
  async remove(name: string, path: string): Promise<{ ok: true; moved: string }> {
    return this.request(routeUrl(API.remove), { method: 'POST', body: { name, path } })
  }

  /** Install the skills a GitHub repository holds into the user skill root. */
  async installGithub(url: string): Promise<{ ok: true; installed: string[]; repo: string }> {
    return this.request(routeUrl(API.installGithub), { method: 'POST', body: { url } })
  }

  /**
   * Read the aggregated public market.
   * @param query - search text; empty browses each source's popular list.
   * @returns the merged listing and every source's status.
   */
  async market(query: string): Promise<MarketListing> {
    const url = query.trim() === '' ? routeUrl(API.market) : routeUrl(API.market) + '?q=' + encodeURIComponent(query)
    return asMarketListing(await this.request<unknown>(url))
  }

  /**
   * Install one confirmed market entry into the user skill root.
   * @param payload - the entry's source and id, with the user's confirmation.
   * @returns the installed skill names.
   */
  async marketInstall(payload: { source: MarketSourceId; id: string; confirmed: true }): Promise<{ ok: true; installed: string[] }> {
    return this.request(routeUrl(API.marketInstall), { method: 'POST', body: payload })
  }

  /**
   * One skill's instruction body, without the YAML frontmatter the card already
   * shows as metadata.
   *
   * The path the list served travels back with the request: a row from another
   * workspace is read from the file that was listed rather than from whatever the
   * viewing workspace's registry resolves by name.
   */
  async content(name: string, path?: string, cwd?: string): Promise<SkillContent> {
    const params = new URLSearchParams({ name })
    if (path !== undefined && path !== '') params.set('path', path)
    if (cwd !== undefined && cwd !== '') params.set('cwd', cwd)
    return this.request<SkillContent>(routeUrl(API.content) + '?' + params.toString())
  }

  /**
   * The real files one skill's package holds. The listed path travels back with
   * the request exactly as the content route reads it, so a row from another
   * workspace lists the package that was listed.
   */
  async files(name: string, path?: string, cwd?: string): Promise<SkillFilesPayload> {
    const params = new URLSearchParams({ name })
    if (path !== undefined && path !== '') params.set('path', path)
    if (cwd !== undefined && cwd !== '') params.set('cwd', cwd)
    const body = await this.request<SkillFilesPayload>(routeUrl(API.files) + '?' + params.toString())
    // The wire boundary: a malformed list is an error state, not a tree to render.
    if (!Array.isArray(body.files) || typeof body.main !== 'string') throw new ApiError('malformed files payload')
    return body
  }

  /** One selected package file's content for the detail preview. */
  async file(name: string, file: string, path?: string, cwd?: string): Promise<SkillFileContent> {
    const params = new URLSearchParams({ name, file })
    if (path !== undefined && path !== '') params.set('path', path)
    if (cwd !== undefined && cwd !== '') params.set('cwd', cwd)
    return this.request<SkillFileContent>(routeUrl(API.file) + '?' + params.toString())
  }

  /**
   * The translated share of the skill set, or undefined when the host has not
   * been told where the translations live (the route then answers `{}`).
   */
  async translationProgress(): Promise<TranslationProgress | undefined> {
    const body = await this.request<{ progress?: TranslationProgress }>(routeUrl(API.translationProgress))
    return body.progress
  }

  /** The caller's review role and department scope, from the DataOps bridge. */
  async reviewContext(): Promise<{
    canReview?: boolean
    canReviewGlobal?: boolean
    departmentCode?: string | null
    departmentPath?: { code: string; name: string }[]
    roleCodes?: string[]
    primaryRole?: string
  }> {
    const response = await fetch(routeUrl(API.reviewContext))
    const body = await this.readBody(response)
    if (response.status === 503) throw new PlazaUnavailableError('review context is not active')
    if (!response.ok) throw new ApiError(this.errorOf(body, response.status))
    const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {}
    const review = typeof record.review === 'object' && record.review !== null
      ? record.review as Record<string, unknown>
      : {}
    return {
      canReview: review.canReview === true || record.canReview === true,
      canReviewGlobal: review.canReviewGlobal === true || record.canReviewGlobal === true,
      departmentCode: typeof record.departmentCode === 'string' ? record.departmentCode : null,
      departmentPath: Array.isArray(record.departmentPath)
        ? record.departmentPath.flatMap((row) => {
          if (typeof row !== 'object' || row === null) return []
          const node = row as { code?: unknown; name?: unknown }
          return typeof node.code === 'string' && typeof node.name === 'string' ? [{ code: node.code, name: node.name }] : []
        })
        : [],
      roleCodes: Array.isArray(record.roleCodes) ? record.roleCodes.filter((code): code is string => typeof code === 'string') : [],
      ...(typeof record.primaryRole === 'string' ? { primaryRole: record.primaryRole } : {}),
    }
  }

  /** The department tree, for administrators publishing to any department. */
  async departments(): Promise<{ code: string; name: string; parentCode?: string | null }[]> {
    const response = await fetch(routeUrl(API.rbac) + '?section=departments')
    const body = await this.readBody(response)
    // A non-admin may not read the tree; their own department still comes from
    // review-context, so an empty list is a valid answer here.
    if (!response.ok) return []
    if (typeof body !== 'object' || body === null || !Array.isArray((body as { items?: unknown }).items)) return []
    return (body as { items: unknown[] }).items.flatMap((row) => {
      if (typeof row !== 'object' || row === null) return []
      const node = row as { code?: unknown; name?: unknown; parentCode?: unknown }
      return typeof node.code === 'string' && typeof node.name === 'string'
        ? [{ code: node.code, name: node.name, parentCode: typeof node.parentCode === 'string' ? node.parentCode : null }]
        : []
    })
  }

  /**
   * The plaza records this workspace holds (`mine=1`). A 503 means the
   * sharing service is not active yet; the panel then renders every local
   * skill as local with 上架 disabled.
   */
  async plazaMine(): Promise<PlazaSkill[]> {
    const response = await fetch(routeUrl(API.plaza) + '?mine=1')
    const body = await this.readBody(response)
    if (response.status === 503) throw new PlazaUnavailableError('skill plaza is not active')
    if (!response.ok) throw new ApiError(this.errorOf(body, response.status))
    const skills = typeof body === 'object' && body !== null && Array.isArray((body as { skills?: unknown }).skills)
      ? (body as { skills: unknown[] }).skills
      : []
    return skills
      .filter((row): row is PlazaSkill => typeof row === 'object' && row !== null && typeof (row as { id?: unknown }).id === 'number' && typeof (row as { name?: unknown }).name === 'string')
      // A pre-review bridge answers the whole plaza; only this workspace's own
      // rows belong on a local card. The new `mine=1` response already is.
      .filter(row => row.sharedByMe === true || row.reviewStatus !== undefined)
  }

  /** Publish one local skill. The name is the DataOps identity; no path/level leaves the workspace. */
  async plazaSubmit(payload: {
    name: string
    description?: string
    instruction: string
    tags?: string[]
    visibility?: 'global' | 'department' | 'private'
    departmentCode?: string
  }): Promise<PlazaSkill> {
    const response = await fetch(routeUrl(API.plaza), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'submit', ...payload }),
    })
    let body = await this.readBody(response)
    if (response.status === 503) throw new PlazaUnavailableError('skill plaza is not active')
    if (!response.ok && response.status === 400 && this.errorOf(body, response.status).includes('unknown action')) {
      // Older dataops-managed builds exposed the same operation as `share`;
      // keep the card usable there while the backend contract rolls forward.
      const legacy = await fetch(routeUrl(API.plaza), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'share', ...payload }),
      })
      body = await this.readBody(legacy)
      if (legacy.status === 503) throw new PlazaUnavailableError('skill plaza is not active')
      if (!legacy.ok) throw new ApiError(this.errorOf(body, legacy.status))
    } else if (!response.ok) {
      throw new ApiError(this.errorOf(body, response.status))
    }
    const skill = typeof body === 'object' && body !== null ? (body as { skill?: unknown }).skill : undefined
    if (typeof skill !== 'object' || skill === null) throw new ApiError('the sharing service returned no skill')
    const row = skill as Partial<PlazaSkill>
    return {
      id: typeof row.id === 'number' ? row.id : 0,
      name: typeof row.name === 'string' ? row.name : payload.name,
      reviewStatus: row.reviewStatus ?? 'pending',
      ...(row.sharedByMe === undefined ? { sharedByMe: true } : { sharedByMe: row.sharedByMe }),
    }
  }

  /** Stop sharing one plaza entry owned by this workspace. */
  async plazaUnshare(id: number): Promise<void> {
    const response = await fetch(routeUrl(API.plaza), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'unshare', id }),
    })
    if (response.status === 503) throw new PlazaUnavailableError('skill plaza is not active')
    if (!response.ok) throw new ApiError(this.errorOf(await this.readBody(response), response.status))
  }

  private async readBody(response: Response): Promise<unknown> {
    try { return await response.json() } catch { return undefined }
  }

  private errorOf(body: unknown, status: number): string {
    const reported = typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
      ? (body as { error: string }).error
      : ''
    return reported === '' ? 'HTTP ' + String(status) : reported
  }

  private async request<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
    const init: RequestInit = { method: options.method ?? 'GET' }
    if (options.body !== undefined) {
      init.headers = { 'content-type': 'application/json' }
      init.body = JSON.stringify(options.body)
    }
    const response = await fetch(path, init)
    let body: unknown
    try {
      body = await response.json()
    } catch {
      body = undefined
    }
    if (!response.ok) {
      // The host reports its own failures; a response without one still has to
      // carry the status, which is data rather than copy.
      const reported = typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
        ? (body as { error: string }).error
        : ''
      throw new ApiError(reported === '' ? 'HTTP ' + String(response.status) : reported)
    }
    return body as T
  }
}
