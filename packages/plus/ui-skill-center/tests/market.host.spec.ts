/**
 * Public-market aggregation: per-source row mapping, the out-of-the-box ClawHub
 * and LobeHub browse, the optional token-gated skills.sh source, per-source
 * cache/ETag/429 backoff and fallback, name+source dedup, the anthropics
 * coverage contract, and the confirmed-install gate with its fetch kinds.
 *
 * The ClawHub row fixtures mirror the live API verified on 2026-12-08: search
 * serves native `owner/slug` references and `skills-sh:owner/repo/slug` index
 * entries, catalog list rows carry ownerHandle/slug, and download ZIPs are flat
 * (SKILL.md at the archive root).
 *
 * The LobeHub fixtures mirror the live API verified on 2026-12-09: anonymous
 * device registration, the HS256 client-assertion token exchange, bearer-gated
 * list/search, and public detail/download routes that refuse a bearer header.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MARKET_SOURCES, SkillMarket } from '../src/market.ts'
import { ROUTES, type SkillRoutesDeps } from '../src/index.ts'

let home: string

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dsh-skill-market-home-'))
})
afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

/** The official anthropics/skills list, enumerated live through the GitHub trees API on 2026-12-08. */
const OFFICIAL_ANTHROPICS_SKILLS = [
  'academy-guide', 'algorithmic-art', 'brand-guidelines', 'canvas-design', 'claude-api',
  'discernment-nudge', 'doc-coauthoring', 'docx', 'frontend-design', 'internal-comms',
  'mcp-builder', 'pdf', 'pptx', 'skill-creator', 'slack-gif-creator', 'theme-factory',
  'web-artifacts-builder', 'webapp-testing', 'xlsx',
] as const

const silent = { warn: () => { /* the status carries the failure to the caller */ } }

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}

/** One native ClawHub search row. */
function nativeRow(owner: string, slug: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'clawhub:' + slug,
    canonicalUrl: `/${owner}/skills/${slug}`,
    displayName: slug,
    summary: `${slug} summary`,
    categories: ['knowledge'],
    downloads: 100,
    metrics: { updatedAt: 1789594554485 },
    install: { kind: 'clawhub', reference: `${owner}/${slug}` },
    links: { canonical: `/${owner}/skills/${slug}` },
    native: { skill: { isSuspicious: false } },
    ...extra,
  }
}

/** One skills.sh index entry served through ClawHub search. */
function clawhubSkillsShRow(owner: string, repo: string, skill: string): Record<string, unknown> {
  return {
    id: `skills-sh:${owner}/${repo}/${skill}`,
    canonicalUrl: `/skills-sh/${owner}/${repo}/${skill}`,
    displayName: skill,
    summary: `${skill} summary`,
    categories: ['other'],
    downloads: 200,
    metrics: { updatedAt: 1789594554485 },
    install: { kind: 'skills-sh', reference: `skills-sh:${owner}/${repo}/${skill}`, sourceUrl: `https://www.skills.sh/${owner}/${repo}/${skill}` },
    links: { canonical: `/skills-sh/${owner}/${repo}/${skill}`, source: `https://www.skills.sh/${owner}/${repo}/${skill}` },
  }
}

/** One skills.sh V1Skill row from the token-authenticated API. */
function skillsShApiRow(source: string, slug: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: `${source}/${slug}`,
    slug,
    name: slug,
    source,
    installs: 300,
    sourceType: 'github',
    installUrl: `https://github.com/${source}`,
    url: `https://skills.sh/${source}/${slug}`,
    ...extra,
  }
}

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>

/** The quiet LobeHub stub: one anonymous registration, one bearer, empty rows. */
const defaultLobeHub: Handler = (url) => {
  if (url.includes('/api/v1/clients/register')) return json({ client_id: 'server_test', client_secret: 'secret_test' })
  if (url.includes('/oauth/token')) return json({ access_token: 'm2m-test', token_type: 'Bearer', expires_in: 3600 })
  return json({ items: [], totalCount: 0 })
}

function marketWith(handler: Handler, opts: { token?: string; now?: () => number; ttlMs?: number; lobehub?: Handler; creds?: { read(): Promise<{ clientId: string; clientSecret: string } | undefined>; write(c: { clientId: string; clientSecret: string }): Promise<void> } } = {}): SkillMarket {
  const lobehubHandler = opts.lobehub ?? defaultLobeHub
  return new SkillMarket({
    logger: silent,
    fetcher: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      return url.startsWith('https://market.lobehub.com') ? lobehubHandler(url, init) : handler(url, init)
    }) as typeof fetch,
    ...opts.token === undefined ? {} : { skillsShToken: async () => opts.token },
    ...opts.creds === undefined ? {} : { lobehubCredentials: opts.creds },
    ...opts.now === undefined ? {} : { now: opts.now },
    ...opts.ttlMs === undefined ? {} : { ttlMs: opts.ttlMs },
  })
}

/** A clone runner that writes a repository layout into the checkout it is given. */
function depsWithClone(files: Record<string, string>): SkillRoutesDeps {
  return {
    dshHome: home,
    agentsHome: join(home, 'agents'),
    customSkillDirs: [],
    snapshotProject: async () => ({ skills: [], complete: true }),
    pathOf: async () => undefined,
    contentOf: async () => undefined,
    activeSessionCwds: () => [],
    logger: silent,
    cloneRepo: async (_url, dest) => {
      for (const [relative, content] of Object.entries(files)) {
        const target = join(dest, relative)
        await mkdir(join(target, '..'), { recursive: true })
        await writeFile(target, content, 'utf8')
      }
    },
  }
}

const skillFile = (name: string): string => `---\nname: ${name}\ndescription: ${name} description\n---\n# ${name}\nbody\n`

describe('clawhub mapping', () => {
  it('maps native and skills-sh search rows into install refs', async () => {
    const market = marketWith(() => json({ results: [nativeRow('awspace', 'pdf'), clawhubSkillsShRow('anthropics', 'skills', 'docx')] }))
    const listing = await market.list('pdf')
    expect(listing.skills).toHaveLength(2)
    const [native, indexed] = listing.skills
    expect(native).toMatchObject({ source: 'clawhub', id: 'awspace/pdf', name: 'pdf', origin: 'awspace', install: { kind: 'clawhub-zip', owner: 'awspace', slug: 'pdf' } })
    expect(native?.url).toBe('https://clawhub.ai/awspace/skills/pdf')
    expect(native?.installs).toBe(100)
    expect(indexed).toMatchObject({ source: 'clawhub', id: 'skills-sh:anthropics/skills/docx', name: 'docx', origin: 'anthropics/skills', install: { kind: 'github', owner: 'anthropics', repo: 'skills', skill: 'docx' } })
    expect(indexed?.url).toBe('https://www.skills.sh/anthropics/skills/docx')
    expect(listing.sources.find(s => s.source === 'clawhub')?.state).toBe('ok')
  })

  it('browses the catalog list when the query is empty', async () => {
    const urls: string[] = []
    const market = marketWith((url) => {
      urls.push(url)
      return json({ items: [{ ownerHandle: 'awspace', slug: 'pdf', displayName: 'Pdf', summary: 's', categories: ['knowledge'], stats: { downloads: 5 }, updatedAt: 1789594554485 }] })
    })
    const listing = await market.list('')
    expect(urls.some(url => url.includes('/api/v1/skills?sort=downloads'))).toBe(true)
    expect(listing.skills[0]).toMatchObject({ name: 'pdf', install: { kind: 'clawhub-zip', owner: 'awspace', slug: 'pdf' }, installs: 5 })
  })

  it('carries the suspicious flag as a risk marker', async () => {
    const market = marketWith(() => json({ results: [nativeRow('evil', 'pdf', { native: { skill: { isSuspicious: true } } })] }))
    const listing = await market.list('pdf')
    expect(listing.skills[0]?.risk?.suspicious).toBe(true)
  })
})

describe('anthropics coverage contract', () => {
  it('the aggregated index covers every official anthropics skill (19/19, live-verified refs)', async () => {
    const market = marketWith((url) => {
      const q = new URL(url).searchParams.get('q') ?? ''
      return json({ results: [clawhubSkillsShRow('anthropics', 'skills', q)] })
    })
    for (const name of OFFICIAL_ANTHROPICS_SKILLS) {
      const listing = await market.list(name)
      const hit = listing.skills.find(skill => skill.name === name)
      expect(hit, name).toBeDefined()
      expect(hit?.install).toEqual({ kind: 'github', owner: 'anthropics', repo: 'skills', skill: name })
    }
  })
})

describe('skills.sh source gate', () => {
  it('stays out of the listing without a token and never calls the API', async () => {
    const urls: string[] = []
    const market = marketWith((url) => {
      urls.push(url)
      return json({ results: [nativeRow('awspace', 'pdf')] })
    })
    const listing = await market.list('pdf')
    expect(urls.some(url => url.startsWith('https://skills.sh'))).toBe(false)
    expect(listing.sources.find(s => s.source === 'skills-sh')).toBeUndefined()
    expect(listing.sources.map(s => s.source)).toEqual(['clawhub', 'lobehub'])
    expect(listing.skills).toHaveLength(1)
  })

  it('reads the API with the configured token and maps V1Skill rows', async () => {
    const seen: { url: string; auth?: string }[] = []
    const market = marketWith((url, init) => {
      if (url.startsWith('https://skills.sh')) {
        const auth = new Headers(init?.headers).get('authorization')
        seen.push({ url, ...auth === null ? {} : { auth } })
        return json({ data: [skillsShApiRow('anthropics/skills', 'pdf'), skillsShApiRow('fork/skills', 'pdf', { isDuplicate: true })] })
      }
      return json({ results: [] })
    }, { token: 'oidc-token' })
    const listing = await market.list('pdf')
    expect(seen[0]?.auth).toBe('Bearer oidc-token')
    expect(listing.skills).toHaveLength(1)
    expect(listing.skills[0]).toMatchObject({ source: 'skills-sh', id: 'anthropics/skills/pdf', install: { kind: 'skills-sh-files', id: 'anthropics/skills/pdf' } })
  })

  it('a rejected token answers needs-auth without emptying clawhub', async () => {
    const market = marketWith((url) => {
      if (url.startsWith('https://skills.sh')) return json({ error: 'authentication_required' }, 401)
      return json({ results: [nativeRow('awspace', 'pdf')] })
    }, { token: 'expired' })
    const listing = await market.list('pdf')
    expect(listing.skills).toHaveLength(1)
    expect(listing.sources.find(s => s.source === 'skills-sh')?.state).toBe('needs-auth')
    expect(listing.sources.find(s => s.source === 'clawhub')?.state).toBe('ok')
  })
})

describe('per-source fallback', () => {
  it('one source down leaves the other source browsable', async () => {
    const market = marketWith((url) => {
      if (url.startsWith('https://skills.sh')) return json({ data: [skillsShApiRow('anthropics/skills', 'pdf')] })
      throw new Error('clawhub unreachable')
    }, { token: 'oidc-token' })
    const listing = await market.list('pdf')
    expect(listing.skills).toHaveLength(1)
    expect(listing.skills[0]?.source).toBe('skills-sh')
    expect(listing.sources.find(s => s.source === 'clawhub')?.state).toBe('error')
    expect(listing.sources.find(s => s.source === 'skills-sh')?.state).toBe('ok')
  })

  it('a failed refresh serves the cached rows as stale', async () => {
    let clock = 1_000_000
    let fail = false
    const market = marketWith(() => {
      if (fail) throw new Error('network down')
      return json({ results: [nativeRow('awspace', 'pdf')] })
    }, { now: () => clock, ttlMs: 1000 })
    const first = await market.list('pdf')
    expect(first.sources.find(s => s.source === 'clawhub')?.state).toBe('ok')
    clock += 2000
    fail = true
    const second = await market.list('pdf')
    expect(second.skills).toHaveLength(1)
    expect(second.sources.find(s => s.source === 'clawhub')).toMatchObject({ state: 'stale' })
  })

  it('429 backs off for Retry-After and serves stale rows without refetching', async () => {
    let clock = 1_000_000
    let calls = 0
    let phase: 'ok' | 'limited' = 'ok'
    const market = marketWith(() => {
      calls += 1
      if (phase === 'limited') return json({ error: 'rate limited' }, 429, { 'retry-after': '60' })
      return json({ results: [nativeRow('awspace', 'pdf')] })
    }, { now: () => clock, ttlMs: 1000 })
    await market.list('pdf')
    clock += 2000
    phase = 'limited'
    const limited = await market.list('pdf')
    expect(limited.sources.find(s => s.source === 'clawhub')).toMatchObject({ state: 'rate-limited' })
    expect(limited.skills).toHaveLength(1)
    const callsAfterLimit = calls
    clock += 1000
    const backedOff = await market.list('pdf')
    expect(calls).toBe(callsAfterLimit)
    expect(backedOff.sources.find(s => s.source === 'clawhub')?.state).toBe('rate-limited')
    clock += 60_000
    phase = 'ok'
    const recovered = await market.list('pdf')
    expect(recovered.sources.find(s => s.source === 'clawhub')?.state).toBe('ok')
  })
})

describe('cache and dedup', () => {
  it('serves a fresh cache without a second fetch and revalidates with ETag', async () => {
    let clock = 1_000_000
    let calls = 0
    const market = marketWith((_url, init) => {
      calls += 1
      if (new Headers(init?.headers).get('if-none-match') === '"v1"') return new Response(null, { status: 304 })
      return json({ results: [nativeRow('awspace', 'pdf')] }, 200, { etag: '"v1"' })
    }, { now: () => clock, ttlMs: 1000 })
    await market.list('pdf')
    await market.list('pdf')
    expect(calls).toBe(1)
    clock += 2000
    const revalidated = await market.list('pdf')
    expect(calls).toBe(2)
    expect(revalidated.skills).toHaveLength(1)
    expect(revalidated.sources.find(s => s.source === 'clawhub')?.state).toBe('ok')
  })

  it('dedups by name+source, keeping different sources apart', async () => {
    const market = marketWith((url) => {
      if (url.startsWith('https://skills.sh')) return json({ data: [skillsShApiRow('anthropics/skills', 'pdf')] })
      return json({ results: [nativeRow('awspace', 'pdf'), nativeRow('someone', 'pdf')] })
    }, { token: 'oidc-token' })
    const listing = await market.list('pdf')
    expect(listing.skills).toHaveLength(2)
    expect(listing.skills.map(skill => skill.source)).toEqual(['clawhub', 'skills-sh'])
  })
})

describe('install gate', () => {
  it('refuses without confirmed=true', async () => {
    const market = marketWith(() => json({ results: [] }))
    await expect(market.install(depsWithClone({}), { source: 'clawhub', id: 'awspace/pdf' })).rejects.toThrow(/confirmed/u)
  })

  it('refuses an unknown source', async () => {
    const market = marketWith(() => json({ results: [] }))
    await expect(market.install(depsWithClone({}), { source: 'anthropics', id: 'x', confirmed: true })).rejects.toThrow(/unknown market source/u)
  })

  it('installs a native clawhub ZIP into the user skill root', async () => {
    const archive = zipSync({
      'SKILL.md': strToU8(skillFile('pdf')),
      'skill-card.md': strToU8('# card'),
      '_meta.json': strToU8('{}'),
    })
    const market = marketWith((url) => {
      if (url.includes('/api/v1/skills/pdf')) return json({ skill: { slug: 'pdf' }, moderation: { verdict: 'clean' } })
      if (url.includes('/api/v1/download')) {
        expect(url).toContain('owner=awspace')
        return new Response(archive, { status: 200, headers: { 'content-type': 'application/zip' } })
      }
      throw new Error('unexpected url ' + url)
    })
    const result = await market.install(depsWithClone({}), { source: 'clawhub', id: 'awspace/pdf', confirmed: true })
    expect(result.installed).toEqual(['pdf'])
    expect(await readFile(join(home, 'skills', 'pdf', 'SKILL.md'), 'utf8')).toContain('name: pdf')
  })

  it('refuses a malicious moderation verdict', async () => {
    const market = marketWith(() => json({ skill: { slug: 'pdf' }, moderation: { verdict: 'malicious' } }))
    await expect(market.install(depsWithClone({}), { source: 'clawhub', id: 'awspace/pdf', confirmed: true })).rejects.toThrow(/malicious/u)
    expect(existsSync(join(home, 'skills', 'pdf'))).toBe(false)
  })

  it('installs a skills-sh index entry through its GitHub repository', async () => {
    const market = marketWith(() => json({ results: [] }))
    const deps = depsWithClone({ 'skills/docx/SKILL.md': skillFile('docx'), 'skills/pdf/SKILL.md': skillFile('pdf') })
    const result = await market.install(deps, { source: 'clawhub', id: 'skills-sh:anthropics/skills/docx', confirmed: true })
    expect(result.installed).toEqual(['docx'])
    expect(existsSync(join(home, 'skills', 'docx', 'SKILL.md'))).toBe(true)
    expect(existsSync(join(home, 'skills', 'pdf'))).toBe(false)
  })

  it('installs a skills.sh API entry from its file snapshot', async () => {
    const market = marketWith((url, init) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer oidc-token')
      expect(url).toContain('/api/v1/skills/anthropics/skills/pdf')
      return json({ id: 'anthropics/skills/pdf', files: [{ path: 'SKILL.md', contents: skillFile('pdf') }] })
    }, { token: 'oidc-token' })
    const result = await market.install(depsWithClone({}), { source: 'skills-sh', id: 'anthropics/skills/pdf', confirmed: true })
    expect(result.installed).toEqual(['pdf'])
  })

  it('refuses archive paths that escape the checkout', async () => {
    const archive = zipSync({ '../evil.md': strToU8('evil'), 'SKILL.md': strToU8(skillFile('pdf')) })
    const market = marketWith((url) => {
      if (url.includes('/api/v1/skills/pdf')) return json({ moderation: { verdict: 'clean' } })
      return new Response(archive, { status: 200 })
    })
    await expect(market.install(depsWithClone({}), { source: 'clawhub', id: 'awspace/pdf', confirmed: true })).rejects.toThrow(/escapes/u)
  })
})

describe('publish gate', () => {
  it('only clawhub is publishable; no anthropics source and no publish route exist', () => {
    expect(Object.keys(MARKET_SOURCES)).toEqual(['clawhub', 'lobehub', 'skills-sh'])
    expect(MARKET_SOURCES.clawhub.publishable).toBe(true)
    expect(MARKET_SOURCES.lobehub.publishable).toBe(false)
    expect(MARKET_SOURCES['skills-sh'].publishable).toBe(false)
    expect(Object.values(ROUTES).some(path => path.includes('publish'))).toBe(false)
  })
})

/** One LobeHub list row as the live API serves it. */
function lobehubApiRow(identifier: string, name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    identifier,
    name,
    description: `${name} description`,
    author: 'anthropics',
    category: 'pdf-documents',
    version: '1.0.6',
    installCount: 3702,
    updatedAt: '2026-12-08T00:00:00.000Z',
    github: { url: 'https://github.com/anthropics/skills', stars: 182250, forks: 21592, watchers: 1119 },
    ...extra,
  }
}

describe('lobehub source', () => {
  it('registers anonymously, exchanges the client assertion, and browses with the bearer', async () => {
    const seen: { url: string; method?: string; auth?: string; body?: string }[] = []
    const market = marketWith(() => json({ results: [nativeRow('awspace', 'pdf')] }), {
      lobehub: (url, init) => {
        const auth = new Headers(init?.headers).get('authorization')
        seen.push({ url, ...init?.method === undefined ? {} : { method: init.method }, ...auth === null ? {} : { auth }, ...typeof init?.body === 'string' ? { body: init.body } : {} })
        if (url.includes('/api/v1/clients/register')) return json({ client_id: 'server_live', client_secret: 'secret_live' })
        if (url.includes('/oauth/token')) return json({ access_token: 'm2m-live', token_type: 'Bearer', expires_in: 3600 })
        return json({ items: [lobehubApiRow('anthropics-skills-pdf', 'pdf')], totalCount: 1 })
      },
    })
    const listing = await market.list('pdf')
    const register = seen.find(entry => entry.url.includes('/clients/register'))
    expect(register?.method).toBe('POST')
    const regBody = JSON.parse(register?.body ?? '{}') as Record<string, unknown>
    expect(regBody.clientName).toBe('dsh-skill-center')
    expect(regBody.clientType).toBe('server')
    expect(typeof regBody.deviceId).toBe('string')
    const token = seen.find(entry => entry.url.includes('/oauth/token'))
    const params = new URLSearchParams(token?.body ?? '')
    expect(params.get('grant_type')).toBe('client_credentials')
    expect(params.get('client_assertion_type')).toBe('urn:ietf:params:oauth:client-assertion-type:jwt-bearer')
    const [header, payload] = (params.get('client_assertion') ?? '').split('.')
    expect(JSON.parse(Buffer.from(header ?? '', 'base64url').toString())).toMatchObject({ alg: 'HS256' })
    expect(JSON.parse(Buffer.from(payload ?? '', 'base64url').toString())).toMatchObject({ iss: 'server_live', sub: 'server_live', aud: 'https://market.lobehub.com/oauth/token' })
    const list = seen.find(entry => entry.url.includes('/api/v1/skills?'))
    expect(list?.auth).toBe('Bearer m2m-live')
    expect(listing.skills.map(skill => skill.source)).toEqual(['clawhub', 'lobehub'])
    expect(listing.skills[1]).toMatchObject({
      source: 'lobehub', id: 'anthropics-skills-pdf', name: 'pdf', origin: 'anthropics',
      url: 'https://github.com/anthropics/skills', installs: 3702,
      install: { kind: 'lobehub-zip', identifier: 'anthropics-skills-pdf' },
    })
    expect(listing.sources.find(s => s.source === 'lobehub')?.state).toBe('ok')
  })

  it('caches the device registration and reuses the bearer across reads', async () => {
    let clock = 1_000_000
    let registers = 0
    let tokens = 0
    let stored: { clientId: string; clientSecret: string } | undefined
    const market = marketWith(() => json({ results: [] }), {
      now: () => clock,
      ttlMs: 1000,
      creds: {
        read: async () => stored,
        write: async (value) => { stored = value },
      },
      lobehub: (url) => {
        if (url.includes('/clients/register')) { registers += 1; return json({ client_id: 'server_cached', client_secret: 'secret_cached' }) }
        if (url.includes('/oauth/token')) { tokens += 1; return json({ access_token: 'm2m-cached', expires_in: 3600 }) }
        return json({ items: [lobehubApiRow('anthropics-skills-pdf', 'pdf')] })
      },
    })
    await market.list('')
    expect(stored).toEqual({ clientId: 'server_cached', clientSecret: 'secret_cached' })
    clock += 2000
    await market.list('')
    expect(registers).toBe(1)
    expect(tokens).toBe(1)
  })

  it('429 backs off lobehub without touching clawhub', async () => {
    let clock = 1_000_000
    const market = marketWith(() => json({ results: [nativeRow('awspace', 'pdf')] }), {
      now: () => clock,
      ttlMs: 1000,
      lobehub: (url) => {
        if (url.includes('/clients/register')) return json({ client_id: 'server_rl', client_secret: 'secret_rl' })
        if (url.includes('/oauth/token')) return json({ access_token: 'm2m-rl', expires_in: 3600 })
        return json({ error: 'rate limited' }, 429, { 'retry-after': '60' })
      },
    })
    const listing = await market.list('pdf')
    expect(listing.sources.find(s => s.source === 'lobehub')).toMatchObject({ state: 'rate-limited' })
    expect(listing.sources.find(s => s.source === 'clawhub')?.state).toBe('ok')
    expect(listing.skills).toHaveLength(1)
  })

  it('a denied registration keeps clawhub browsable', async () => {
    const market = marketWith(() => json({ results: [nativeRow('awspace', 'pdf')] }), {
      lobehub: (url) => {
        if (url.includes('/clients/register')) return json({ error: 'browser_signature_banned' }, 403)
        return json({ items: [] })
      },
    })
    const listing = await market.list('pdf')
    expect(listing.sources.find(s => s.source === 'lobehub')?.state).toBe('error')
    expect(listing.sources.find(s => s.source === 'clawhub')?.state).toBe('ok')
    expect(listing.skills).toHaveLength(1)
  })

  it('installs a lobehub ZIP through the public detail and download routes', async () => {
    const archive = zipSync({ 'SKILL.md': strToU8(skillFile('pdf')), 'reference.md': strToU8('# ref') })
    const seen: { url: string; auth: string | null }[] = []
    const market = marketWith(() => json({ results: [] }), {
      lobehub: (url, init) => {
        seen.push({ url, auth: new Headers(init?.headers).get('authorization') })
        if (url.includes('/download')) return new Response(archive, { status: 200, headers: { 'content-type': 'application/zip' } })
        return json({ identifier: 'anthropics-skills-pdf', name: 'pdf', author: { name: 'anthropics' } })
      },
    })
    const result = await market.install(depsWithClone({}), { source: 'lobehub', id: 'anthropics-skills-pdf', confirmed: true })
    expect(result.installed).toEqual(['pdf'])
    expect(await readFile(join(home, 'skills', 'pdf', 'SKILL.md'), 'utf8')).toContain('name: pdf')
    // The public routes refuse a bearer; the install must not send one.
    expect(seen.every(entry => entry.auth === null)).toBe(true)
    expect(seen.some(entry => entry.url.includes('/api/v1/skills/anthropics-skills-pdf?locale=en-US'))).toBe(true)
    expect(seen.some(entry => entry.url.includes('/api/v1/skills/anthropics-skills-pdf/download'))).toBe(true)
  })
})
