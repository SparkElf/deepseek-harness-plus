/**
 * Public skill markets — host half. Aggregates the anonymous ClawHub catalog
 * and the anonymous LobeHub GitHub index into one listing with per-source
 * caching and fallback, and installs one market skill into the user skill root
 * through the same scan-and-copy path install-github uses. The legacy
 * token-authenticated skills.sh adapter stays available but off by default.
 *
 * A source that is unreachable, rate-limited, or unconfigured answers with its
 * own status and never empties the other sources' rows. ClawHub and LobeHub
 * are the out-of-the-box sources. LobeHub list/search authenticate with an
 * anonymously registered device client (registration → HS256 client assertion
 * → M2M bearer); its detail and download routes are public and refuse a bearer
 * header. skills.sh stays off until the deployment configures a Vercel OIDC
 * token, because every skills.sh API endpoint requires one.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/market
 */
import { createHmac, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { copyScannedSkills, REPO_SKILL_ROOTS, scanSkillRoot, SKILL_FILE, userSkillRoot, type ScannedSkill, type SkillRoutesDeps } from './index.ts'

/** The public markets this plugin aggregates. */
export type MarketSourceId = 'clawhub' | 'lobehub' | 'skills-sh'

/**
 * What one source could do on the last read.
 * `stale` serves the previous cache after a failed refresh; `needs-auth` is
 * the skills.sh source without a usable Vercel OIDC token.
 */
export type MarketSourceState = 'ok' | 'stale' | 'error' | 'needs-auth' | 'rate-limited'

/** One source's outcome, reported beside the merged rows. */
export interface MarketSourceStatus {
  source: MarketSourceId
  state: MarketSourceState
  message?: string
  fetchedAt?: string
}

/** How one market entry is fetched when the user confirms its install. */
export type MarketInstallRef =
  | { kind: 'clawhub-zip'; owner: string; slug: string }
  | { kind: 'lobehub-zip'; identifier: string }
  | { kind: 'github'; owner: string; repo: string; skill: string }
  | { kind: 'skills-sh-files'; id: string }

/** One market entry as the browser reads it. */
export interface MarketSkill {
  source: MarketSourceId
  /** Stable entry id within the source: the ClawHub install reference or the skills.sh id. */
  id: string
  name: string
  displayName?: string
  description?: string
  tags: string[]
  installs?: number
  updatedAt?: string
  url?: string
  /** Origin owner or repository, shown beside the source badge. */
  origin?: string
  install: MarketInstallRef
  /** Moderation signal the source published; absent means unreviewed. */
  risk?: { suspicious?: boolean; verdict?: 'clean' | 'suspicious' | 'malicious' }
}

/** The merged listing and every source's outcome. */
export interface MarketListing {
  query: string
  skills: MarketSkill[]
  sources: MarketSourceStatus[]
}

/** Source facts the badge and the publish gate read. */
export const MARKET_SOURCES: Record<MarketSourceId, { label: string; publishable: boolean }> = {
  // ClawHub exposes POST /api/v1/skills for publishing; this round only browses and installs.
  'clawhub': { label: 'ClawHub', publishable: true },
  // LobeHub publishing needs a browser OIDC login plus GitHub ownership proof; this plugin only browses and installs.
  'lobehub': { label: 'LobeHub', publishable: false },
  // skills.sh is a scraped index with no publish API; inclusion happens through GitHub.
  'skills-sh': { label: 'skills.sh', publishable: false },
}

/** The authoritative ClawHub origin; clawhub.com redirects here. */
const CLAWHUB_BASE = 'https://clawhub.ai'
/** The LobeHub Marketplace API origin. */
const LOBEBUB_BASE = 'https://market.lobehub.com'
/** The skills.sh API origin. */
const SKILLS_SH_BASE = 'https://skills.sh'
/**
 * The LobeHub edge denies non-browser client signatures (Cloudflare 1010);
 * every request to that origin carries a browser user agent.
 */
const LOBEBUB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
/** Rows requested per source read. */
const PAGE_LIMIT = 50
/** Cached query listings kept before the oldest is evicted. */
const CACHE_CAPACITY = 64
/** Backoff applied when a 429 carries no Retry-After. */
const DEFAULT_RETRY_AFTER_MS = 30_000

/** The market's injectable dependencies. */
export interface MarketDeps {
  logger: { warn(error: unknown): void }
  /** HTTP client; injectable so tests drive every source without a network. */
  fetcher?: typeof fetch
  /** Resolves the configured skills.sh OIDC token; absent keeps that source off. */
  skillsShToken?: () => Promise<string | undefined>
  /** Reads and persists the anonymous LobeHub device registration; absent keeps it in memory. */
  lobehubCredentials?: {
    read(): Promise<LobeHubCredentials | undefined>
    write(credentials: LobeHubCredentials): Promise<void>
  }
  /** Listing cache lifetime; defaults to 60 seconds. */
  ttlMs?: number
  /** Clock; injectable for cache and backoff tests. */
  now?: () => number
}

/** One anonymously registered LobeHub device client. */
export interface LobeHubCredentials {
  clientId: string
  clientSecret: string
}

/** Narrow an unknown value to a plain object. */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

/** Read one string field. */
function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

/** Read one finite number field. */
function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** String array from an unknown field. */
function strArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/** Milliseconds since epoch as an ISO string, when the value is a plausible timestamp. */
function isoOf(ms: unknown): string | undefined {
  const value = num(ms)
  return value === undefined || value <= 0 ? undefined : new Date(value).toISOString()
}

/**
 * Project one ClawHub search row.
 *
 * Search serves two entry kinds: native skills whose install reference is
 * `owner/slug`, and skills.sh index entries whose reference is
 * `skills-sh:owner/repo/slug` and whose files live in the origin GitHub repo.
 */
function clawhubSearchRow(value: unknown): MarketSkill | undefined {
  const row = asRecord(value)
  if (row === null) return undefined
  const reference = str(asRecord(row.install)?.reference)
  if (reference === undefined) return undefined
  const canonical = str(row.canonicalUrl)
  const sourceUrl = str(asRecord(row.links)?.source)
  const displayName = str(row.displayName)
  const description = str(row.summary)
  const installs = num(row.downloads)
  const updatedAt = isoOf(asRecord(row.metrics)?.updatedAt)
  const base = {
    tags: strArray(row.categories),
    ...displayName === undefined ? {} : { displayName },
    ...description === undefined ? {} : { description },
    ...installs === undefined ? {} : { installs },
    ...updatedAt === undefined ? {} : { updatedAt },
  }
  if (reference.startsWith('skills-sh:')) {
    const segments = reference.slice('skills-sh:'.length).split('/')
    if (segments.length !== 3 || segments.some(part => part === '')) return undefined
    const [owner, repo, skill] = segments as [string, string, string]
    return {
      source: 'clawhub',
      id: reference,
      name: skill,
      ...base,
      ...sourceUrl !== undefined ? { url: sourceUrl } : canonical === undefined ? {} : { url: CLAWHUB_BASE + canonical },
      origin: owner + '/' + repo,
      install: { kind: 'github', owner, repo, skill },
    }
  }
  const segments = reference.split('/')
  if (segments.length !== 2 || segments.some(part => part === '')) return undefined
  const [owner, slug] = segments as [string, string]
  const suspicious = asRecord(asRecord(row.native)?.skill)?.isSuspicious === true
  return {
    source: 'clawhub',
    id: reference,
    name: slug,
    ...base,
    ...canonical === undefined ? {} : { url: CLAWHUB_BASE + canonical },
    origin: owner,
    install: { kind: 'clawhub-zip', owner, slug },
    ...suspicious ? { risk: { suspicious: true } } : {},
  }
}

/** Project one ClawHub catalog list row (native skills only). */
function clawhubListRow(value: unknown): MarketSkill | undefined {
  const row = asRecord(value)
  if (row === null) return undefined
  const owner = str(row.ownerHandle)
  const slug = str(row.slug)
  if (owner === undefined || slug === undefined) return undefined
  const displayName = str(row.displayName)
  const description = str(row.summary) ?? str(row.description)
  const installs = num(asRecord(row.stats)?.downloads)
  const updatedAt = isoOf(row.updatedAt)
  return {
    source: 'clawhub',
    id: owner + '/' + slug,
    name: slug,
    tags: strArray(row.categories),
    ...displayName === undefined ? {} : { displayName },
    ...description === undefined ? {} : { description },
    ...installs === undefined ? {} : { installs },
    ...updatedAt === undefined ? {} : { updatedAt },
    url: `${CLAWHUB_BASE}/${owner}/skills/${slug}`,
    origin: owner,
    install: { kind: 'clawhub-zip', owner, slug },
  }
}

/** Project one skills.sh V1Skill row; detected forks/copies are skipped. */
function skillsShRow(value: unknown): MarketSkill | undefined {
  const row = asRecord(value)
  if (row === null || row.isDuplicate === true) return undefined
  const id = str(row.id)
  const slug = str(row.slug)
  if (id === undefined || slug === undefined) return undefined
  const displayName = str(row.name)
  const installs = num(row.installs)
  const url = str(row.url)
  const origin = str(row.source)
  return {
    source: 'skills-sh',
    id,
    name: slug,
    tags: [],
    ...displayName === undefined ? {} : { displayName },
    ...installs === undefined ? {} : { installs },
    ...url === undefined ? {} : { url },
    ...origin === undefined ? {} : { origin },
    install: { kind: 'skills-sh-files', id },
  }
}

/** Project one LobeHub skill row; the GitHub reference is the entry's origin. */
function lobehubRow(value: unknown): MarketSkill | undefined {
  const row = asRecord(value)
  if (row === null) return undefined
  const identifier = str(row.identifier)
  const name = str(row.name)
  if (identifier === undefined || name === undefined) return undefined
  const description = str(row.description)
  const installs = num(row.installCount)
  const updatedAt = str(row.updatedAt)
  const url = str(asRecord(row.github)?.url) ?? str(row.homepage)
  const origin = str(row.author) ?? str(asRecord(row.author)?.name)
  return {
    source: 'lobehub',
    id: identifier,
    name,
    tags: strArray(row.tags),
    ...description === undefined ? {} : { description },
    ...installs === undefined ? {} : { installs },
    ...updatedAt === undefined ? {} : { updatedAt },
    ...url === undefined ? {} : { url },
    ...origin === undefined ? {} : { origin },
    install: { kind: 'lobehub-zip', identifier },
  }
}

/**
 * Sign the HS256 client assertion the LobeHub token endpoint requires
 * (private-key-jwt shape with the device secret as the symmetric key).
 * @param creds - the registered device client.
 * @param audience - the token endpoint URL the assertion names.
 * @param nowMs - the issuing clock in milliseconds.
 * @returns the compact JWT.
 */
function clientAssertion(creds: LobeHubCredentials, audience: string, nowMs: number): string {
  const encode = (value: string): string => Buffer.from(value).toString('base64url')
  const header = encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const iat = Math.floor(nowMs / 1000)
  const payload = encode(JSON.stringify({ iss: creds.clientId, sub: creds.clientId, aud: audience, jti: randomUUID(), iat, exp: iat + 300 }))
  const signature = createHmac('sha256', creds.clientSecret).update(header + '.' + payload).digest('base64url')
  return header + '.' + payload + '.' + signature
}

/** One cached source listing. */
interface CacheEntry {
  at: number
  etag?: string
  skills: MarketSkill[]
}

/**
 * The aggregated public market.
 *
 * One instance belongs to one plugin activation; its cache and rate-limit
 * backoff live on the instance rather than in module state.
 */
export class SkillMarket {
  private readonly fetcher: typeof fetch
  private readonly now: () => number
  private readonly ttlMs: number
  private readonly cache = new Map<string, CacheEntry>()
  private readonly retryAfter = new Map<MarketSourceId, number>()
  private lobehubCreds: LobeHubCredentials | undefined
  private lobehubToken: { token: string; expiresAt: number } | undefined

  constructor(private readonly deps: MarketDeps) {
    this.fetcher = deps.fetcher ?? fetch
    this.now = deps.now ?? Date.now
    this.ttlMs = deps.ttlMs ?? 60_000
  }

  /**
   * Read every enabled source and merge the rows.
   *
   * Sources are read independently: one source's failure, backoff, or missing
   * token leaves the others' rows intact. Duplicate entries are collapsed by
   * name+source, keeping the first occurrence.
   * @param query - search text; empty browses each source's popular list.
   * @returns the merged listing and every source's status.
   */
  async list(query: string): Promise<MarketListing> {
    const trimmed = query.trim()
    // skills.sh is the optional legacy source: it joins the listing only when a
    // Vercel OIDC token is configured, and a raising credential provider keeps it off.
    let skillsShToken: string | undefined
    try {
      skillsShToken = await this.deps.skillsShToken?.()
    } catch (error) {
      this.deps.logger.warn(error)
    }
    const reads = [this.readSource('clawhub', trimmed), this.readSource('lobehub', trimmed)]
    if (skillsShToken !== undefined && skillsShToken !== '') reads.push(this.readSource('skills-sh', trimmed))
    const results = await Promise.all(reads)
    const seen = new Set<string>()
    const skills: MarketSkill[] = []
    for (const skill of results.flatMap(result => result.skills)) {
      const key = skill.source + ':' + skill.name
      if (seen.has(key)) continue
      seen.add(key)
      skills.push(skill)
    }
    return { query: trimmed, skills, sources: results.map(result => result.status) }
  }

  /**
   * Install one market entry after the caller confirmed it.
   *
   * The install reference is re-resolved from the source API rather than taken
   * from the request, and a ClawHub moderation verdict of `malicious` refuses
   * the install. Files land in the user skill root through the shared
   * scan-and-copy writer install-github uses.
   * @param deps - the route dependencies (user root, clone runner, logger).
   * @param body - the request body: source, entry id, and confirmed flag.
   * @returns the installed skill names.
   */
  async install(deps: SkillRoutesDeps, body: Record<string, unknown>): Promise<{ ok: true; installed: string[]; source: MarketSourceId; id: string }> {
    if (body.confirmed !== true) throw new Error('market install requires confirmed=true')
    const source = str(body.source)
    const id = str(body.id)
    if (source === undefined || !(source in MARKET_SOURCES)) throw new Error('unknown market source')
    if (id === undefined) throw new Error('missing market entry id')
    const marketSource = source as MarketSourceId
    const checkout = await mkdtemp(join(tmpdir(), 'dsh-skill-market-'))
    try {
      const found = await this.fetchInto(deps, marketSource, id, checkout)
      const installed = await copyScannedSkills(found, userSkillRoot(deps.dshHome))
      if (installed.length === 0) throw new Error('the source entry holds no installable skill')
      return { ok: true, installed, source: marketSource, id }
    } finally {
      await rm(checkout, { recursive: true, force: true })
    }
  }

  /** Fetch one entry's files into a checkout and scan them. */
  private async fetchInto(deps: SkillRoutesDeps, source: MarketSourceId, id: string, checkout: string): Promise<Map<string, ScannedSkill>> {
    if (source === 'lobehub') {
      const detail = asRecord(await this.getJson(`${LOBEBUB_BASE}/api/v1/skills/${encodeURIComponent(id)}?locale=en-US`, { 'user-agent': LOBEBUB_UA }))
      const name = str(detail?.name)
      if (name === undefined) throw new Error('lobehub entry has no skill name')
      // The detail and download routes are public; they reject an M2M bearer header.
      const response = await this.fetcher(`${LOBEBUB_BASE}/api/v1/skills/${encodeURIComponent(id)}/download`, { headers: { 'user-agent': LOBEBUB_UA } })
      if (!response.ok) throw new Error('lobehub download failed with HTTP ' + String(response.status))
      const archive = unzipSync(new Uint8Array(await response.arrayBuffer()))
      await writeArchive(archive, checkout)
      // LobeHub archives are flat (SKILL.md at the root); give them the directory
      // layout the scanner reads, named by the skill the detail resolved.
      if (existsSync(join(checkout, SKILL_FILE))) {
        const wrap = join(checkout, name)
        await mkdir(wrap, { recursive: true })
        for (const entry of await readdir(checkout)) {
          if (entry === name) continue
          await rename(join(checkout, entry), join(wrap, entry))
        }
      }
      return this.scanCheckout(checkout, name)
    }
    if (source === 'clawhub') {
      if (id.startsWith('skills-sh:')) {
        const segments = id.slice('skills-sh:'.length).split('/')
        if (segments.length !== 3 || segments.some(part => part === '')) throw new Error('malformed skills-sh reference')
        const [owner, repo, skill] = segments as [string, string, string]
        await deps.cloneRepo(`https://github.com/${owner}/${repo}`, checkout)
        return this.scanCheckout(checkout, skill)
      }
      const segments = id.split('/')
      if (segments.length !== 2 || segments.some(part => part === '')) throw new Error('malformed clawhub reference')
      const [owner, slug] = segments as [string, string]
      const detail = await this.getJson(`${CLAWHUB_BASE}/api/v1/skills/${encodeURIComponent(slug)}?owner=${encodeURIComponent(owner)}`)
      const verdict = str(asRecord(asRecord(detail)?.moderation)?.verdict)
      if (verdict === 'malicious') throw new Error('the source moderation verdict is malicious; install refused')
      const response = await this.fetcher(`${CLAWHUB_BASE}/api/v1/download?slug=${encodeURIComponent(slug)}&owner=${encodeURIComponent(owner)}`)
      if (!response.ok) throw new Error('clawhub download failed with HTTP ' + String(response.status))
      const archive = unzipSync(new Uint8Array(await response.arrayBuffer()))
      await writeArchive(archive, checkout)
      // ClawHub archives are flat (SKILL.md at the root); give them the directory
      // layout the scanner reads, named by the slug the entry was listed under.
      if (existsSync(join(checkout, SKILL_FILE))) {
        const wrap = join(checkout, slug)
        await mkdir(wrap, { recursive: true })
        for (const entry of await readdir(checkout)) {
          if (entry === slug) continue
          await rename(join(checkout, entry), join(wrap, entry))
        }
      }
      return this.scanCheckout(checkout, slug)
    }
    const token = await this.deps.skillsShToken?.()
    if (token === undefined || token === '') throw new Error('skills.sh requires a configured Vercel OIDC token')
    const detail = await this.getJson(SKILLS_SH_BASE + '/api/v1/skills/' + id.split('/').map(encodeURIComponent).join('/'), { authorization: `Bearer ${token}` })
    const files = asRecord(detail)?.files
    if (!Array.isArray(files)) throw new Error('skills.sh entry has no file snapshot')
    const slug = id.split('/').at(-1) ?? ''
    for (const file of files) {
      const record = asRecord(file)
      const path = str(record?.path)
      const contents = record?.contents
      if (path === undefined || typeof contents !== 'string') continue
      // The snapshot's paths are relative to the skill folder; give them the
      // directory layout the scanner reads, named by the slug.
      await writeCheckedFile(join(checkout, slug), path, contents)
    }
    return this.scanCheckout(checkout, slug)
  }

  /** Scan the repository layouts a checkout may hold, keeping only the requested skill. */
  private async scanCheckout(checkout: string, skill: string): Promise<Map<string, ScannedSkill>> {
    const found = new Map<string, ScannedSkill>()
    for (const relative of REPO_SKILL_ROOTS) {
      for (const scanned of await scanSkillRoot(join(checkout, relative), 'user-dsh')) {
        if (!found.has(scanned.name)) found.set(scanned.name, scanned)
      }
    }
    const picked = found.get(skill)
    if (picked === undefined) throw new Error(`skill "${skill}" was not found in the source`)
    return new Map([[skill, picked]])
  }

  /** GET one JSON document, failing loud on a non-OK status. */
  private async getJson(url: string, headers?: Record<string, string>): Promise<unknown> {
    const response = await this.fetcher(url, headers === undefined ? undefined : { headers })
    if (!response.ok) throw new Error('market request failed with HTTP ' + String(response.status))
    return response.json()
  }

  /** Read one source with cache, ETag revalidation, and backoff. */
  private async readSource(source: MarketSourceId, query: string): Promise<{ skills: MarketSkill[]; status: MarketSourceStatus }> {
    const key = source + ':' + query
    const cached = this.cache.get(key)
    const now = this.now()
    const backoffUntil = this.retryAfter.get(source) ?? 0
    if (backoffUntil > now) {
      return { skills: cached?.skills ?? [], status: { source, state: 'rate-limited', message: 'retry after backoff', ...cached === undefined ? {} : { fetchedAt: new Date(cached.at).toISOString() } } }
    }
    if (cached !== undefined && now - cached.at < this.ttlMs) {
      return { skills: cached.skills, status: { source, state: 'ok', fetchedAt: new Date(cached.at).toISOString() } }
    }
    if (source === 'lobehub') {
      let bearer: string
      try {
        bearer = await this.lobehubBearer()
      } catch (error) {
        this.deps.logger.warn(error)
        return this.stale(source, cached, 'error', error instanceof Error ? error.message : String(error))
      }
      return this.fetchSource(source, query, cached, { authorization: `Bearer ${bearer}`, 'user-agent': LOBEBUB_UA })
    }
    if (source === 'skills-sh') {
      let token: string | undefined
      try {
        token = await this.deps.skillsShToken?.()
      } catch (error) {
        // A credential provider that raises leaves the source unconfigured rather
        // than failing the merged listing the other source still answers.
        this.deps.logger.warn(error)
        token = undefined
      }
      if (token === undefined || token === '') {
        return { skills: [], status: { source, state: 'needs-auth', message: 'Vercel OIDC token not configured' } }
      }
      return this.fetchSource(source, query, cached, { authorization: `Bearer ${token}` })
    }
    return this.fetchSource(source, query, cached)
  }

  /**
   * Resolve the LobeHub M2M bearer: cached device credentials, anonymous
   * registration when absent, then the HS256 client-assertion token exchange.
   * A rejected exchange re-registers once; the registration endpoint is
   * rate-limited, so the credential cache is what keeps reads off it.
   * @returns the bearer token for list/search.
   */
  private async lobehubBearer(): Promise<string> {
    const now = this.now()
    if (this.lobehubToken !== undefined && this.lobehubToken.expiresAt > now + 60_000) return this.lobehubToken.token
    let creds = this.lobehubCreds ?? await this.deps.lobehubCredentials?.read()
    if (creds === undefined) {
      creds = await this.registerLobeHub()
      await this.deps.lobehubCredentials?.write(creds)
    }
    this.lobehubCreds = creds
    try {
      this.lobehubToken = await this.exchangeLobeHubToken(creds)
    } catch (error) {
      // The cached device registration may have been revoked; register once more.
      this.deps.logger.warn(error)
      creds = await this.registerLobeHub()
      await this.deps.lobehubCredentials?.write(creds)
      this.lobehubCreds = creds
      this.lobehubToken = await this.exchangeLobeHubToken(creds)
    }
    return this.lobehubToken.token
  }

  /** Register one anonymous device client; no human account is involved. */
  private async registerLobeHub(): Promise<LobeHubCredentials> {
    const response = await this.fetcher(`${LOBEBUB_BASE}/api/v1/clients/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': LOBEBUB_UA },
      body: JSON.stringify({ clientName: 'dsh-skill-center', clientType: 'server', deviceId: randomUUID() }),
    })
    if (!response.ok) throw new Error('lobehub client registration failed with HTTP ' + String(response.status))
    const row = asRecord(await response.json())
    const clientId = str(row?.client_id)
    const clientSecret = str(row?.client_secret)
    if (clientId === undefined || clientSecret === undefined) throw new Error('lobehub registration returned no credentials')
    return { clientId, clientSecret }
  }

  /** Exchange one client assertion for an M2M access token. */
  private async exchangeLobeHubToken(creds: LobeHubCredentials): Promise<{ token: string; expiresAt: number }> {
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: clientAssertion(creds, `${LOBEBUB_BASE}/oauth/token`, this.now()),
    })
    const response = await this.fetcher(`${LOBEBUB_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': LOBEBUB_UA },
      body: body.toString(),
    })
    if (!response.ok) throw new Error('lobehub token exchange failed with HTTP ' + String(response.status))
    const row = asRecord(await response.json())
    const token = str(row?.access_token)
    if (token === undefined) throw new Error('lobehub token exchange returned no access token')
    const expiresIn = num(row?.expires_in) ?? 3600
    return { token, expiresAt: this.now() + expiresIn * 1000 }
  }

  /** Fetch one source listing, falling back to the cache on failure. */
  private async fetchSource(source: MarketSourceId, query: string, cached: CacheEntry | undefined, headers?: Record<string, string>): Promise<{ skills: MarketSkill[]; status: MarketSourceStatus }> {
    const url = source === 'clawhub'
      ? (query === ''
        ? `${CLAWHUB_BASE}/api/v1/skills?sort=downloads&limit=${String(PAGE_LIMIT)}`
        : `${CLAWHUB_BASE}/api/v1/search?q=${encodeURIComponent(query)}&limit=${String(PAGE_LIMIT)}`)
      : source === 'lobehub'
        ? (query === ''
          ? `${LOBEBUB_BASE}/api/v1/skills?pageSize=${String(PAGE_LIMIT)}&sort=installCount&order=desc&locale=en-US`
          : `${LOBEBUB_BASE}/api/v1/skills?q=${encodeURIComponent(query)}&pageSize=${String(PAGE_LIMIT)}&locale=en-US`)
        : (query === ''
          ? `${SKILLS_SH_BASE}/api/v1/skills?view=all-time&per_page=${String(PAGE_LIMIT)}`
          : `${SKILLS_SH_BASE}/api/v1/skills/search?q=${encodeURIComponent(query)}&limit=${String(PAGE_LIMIT)}`)
    try {
      const response = await this.fetcher(url, {
        headers: { accept: 'application/json', ...headers, ...cached?.etag === undefined ? {} : { 'if-none-match': cached.etag } },
      })
      if (response.status === 304 && cached !== undefined) {
        const entry = { ...cached, at: this.now() }
        this.remember(source + ':' + query, entry)
        return { skills: entry.skills, status: { source, state: 'ok', fetchedAt: new Date(entry.at).toISOString() } }
      }
      if (response.status === 429) {
        const header = response.headers.get('retry-after')
        const seconds = header === null ? Number.NaN : Number(header)
        const backoffMs = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_RETRY_AFTER_MS
        this.retryAfter.set(source, this.now() + backoffMs)
        return {
          skills: cached?.skills ?? [],
          status: { source, state: 'rate-limited', message: 'HTTP 429', ...cached === undefined ? {} : { fetchedAt: new Date(cached.at).toISOString() } },
        }
      }
      if (response.status === 401 && source === 'skills-sh') {
        return { skills: [], status: { source, state: 'needs-auth', message: 'Vercel OIDC token rejected' } }
      }
      if (response.status === 401 && source === 'lobehub') {
        // The bearer expired or was revoked mid-read; the next read re-chains.
        this.lobehubToken = undefined
        return this.stale(source, cached, 'error', 'lobehub bearer rejected')
      }
      if (!response.ok) return this.stale(source, cached, 'error', 'HTTP ' + String(response.status))
      const body: unknown = await response.json()
      const record = asRecord(body)
      const rows = source === 'clawhub'
        ? (query === '' ? record?.items : record?.results)
        : source === 'lobehub'
          ? record?.items
          : record?.data
      const skills = (Array.isArray(rows) ? rows : []).flatMap(row => {
        const skill = source === 'clawhub'
          ? (query === '' ? clawhubListRow(row) : clawhubSearchRow(row))
          : source === 'lobehub'
            ? lobehubRow(row)
            : skillsShRow(row)
        return skill === undefined ? [] : [skill]
      })
      const etag = response.headers.get('etag') ?? undefined
      const entry: CacheEntry = { at: this.now(), skills, ...etag === undefined ? {} : { etag } }
      this.remember(source + ':' + query, entry)
      return { skills, status: { source, state: 'ok', fetchedAt: new Date(entry.at).toISOString() } }
    } catch (error) {
      this.deps.logger.warn(error)
      return this.stale(source, cached, 'error', error instanceof Error ? error.message : String(error))
    }
  }

  /** Serve the previous cache after a failed refresh, or an empty error status. */
  private stale(source: MarketSourceId, cached: CacheEntry | undefined, state: MarketSourceState, message: string): { skills: MarketSkill[]; status: MarketSourceStatus } {
    if (cached !== undefined) {
      return { skills: cached.skills, status: { source, state: 'stale', message, fetchedAt: new Date(cached.at).toISOString() } }
    }
    return { skills: [], status: { source, state, message } }
  }

  /** Store one cache entry, evicting the oldest beyond capacity. */
  private remember(key: string, entry: CacheEntry): void {
    this.cache.delete(key)
    this.cache.set(key, entry)
    if (this.cache.size > CACHE_CAPACITY) {
      const oldest = this.cache.keys().next().value
      if (oldest !== undefined) this.cache.delete(oldest)
    }
  }
}

/**
 * Write one archive entry, refusing paths that escape the checkout.
 * @param root - the checkout directory.
 * @param path - the archive-relative path.
 * @param contents - the file bytes.
 */
async function writeCheckedFile(root: string, path: string, contents: string | Uint8Array): Promise<void> {
  const segments = path.split(/[\\/]/u)
  if (segments.some(part => part === '..' || part === '') || path.startsWith('/') || /^[a-z]:/iu.test(path)) {
    throw new Error('archive entry path escapes the checkout: ' + path)
  }
  const target = join(root, ...segments)
  await mkdir(join(target, '..'), { recursive: true })
  await writeFile(target, contents)
}

/** Write every file of an extracted ZIP archive into the checkout. */
async function writeArchive(archive: Record<string, Uint8Array>, checkout: string): Promise<void> {
  for (const [path, contents] of Object.entries(archive)) {
    if (path.endsWith('/')) continue
    await writeCheckedFile(checkout, path, contents)
  }
}
