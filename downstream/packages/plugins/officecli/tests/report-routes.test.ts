import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { installDataReportPreference, type ReportHostContext } from '../src/report-routes.js'
import { OFFICECLI_API_PREFIX } from '../src/api.js'
import { reportPromptText } from '../src/report-prompt.js'
import { readReportSettingsSync } from '../src/report-settings.js'

/** One captured prompt registration with its disposal state. */
interface SectionRecord {
  name: string
  order: number
  text: string
  disposed: boolean
}

/** One captured route registration with its disposal state. */
interface RouteRecord {
  kind: string
  path: string
  handler: (request: IncomingMessage, response: ServerResponse) => Promise<void>
  disposed: boolean
}

/** A fake Host context collecting effects, routes and prompt sections. */
function fakeContext() {
  const sections: SectionRecord[] = []
  const routes: RouteRecord[] = []
  const disposers: (() => void)[] = []
  const effect = (run: () => () => void) => { disposers.push(run()) }
  const systemPrompt = {
    section: (section: { name: string; order: number; text: string }) => {
      const record: SectionRecord = { ...section, disposed: false }
      sections.push(record)
      return () => { record.disposed = true }
    },
  }
  const webServer = {
    register: (route: { kind: string; path: string; handler: (request: IncomingMessage, response: ServerResponse) => Promise<void> }) => {
      const record: RouteRecord = { ...route, disposed: false }
      routes.push(record)
      return () => { record.disposed = true }
    },
  }
  const services: Record<string, unknown> = { systemPrompt, webServer }
  const ctx: ReportHostContext = {
    // cordis inject: the callback runs only when every named service exists.
    inject: (deps, run) => {
      if (!deps.every(dep => services[dep] !== undefined)) return
      run({ effect, systemPrompt, webServer })
    },
    logger: { warn: () => {} },
  }
  return { ctx, sections, routes, disposers, services }
}

/** One fake request carrying a method, url and optional JSON body. */
function fakeRequest(method: string, url: string, body?: string): IncomingMessage {
  const stream = new PassThrough()
  const request = stream as unknown as IncomingMessage & { method?: string; url?: string }
  request.method = method
  request.url = url
  if (body !== undefined) stream.end(body)
  else stream.end()
  return request
}

/** One fake response capturing the status and JSON body. */
function fakeResponse() {
  const captured: { status?: number; body?: unknown } = {}
  const response = {
    writeHead: (status: number) => { captured.status = status },
    end: (body: string) => { captured.body = JSON.parse(body) },
  } as unknown as ServerResponse
  return { response, captured }
}

let root = ''
let file = ''

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'officecli-report-routes-'))
  file = path.join(root, 'officecli-settings.json')
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('data-report preference routes and prompt wiring', () => {
  it('registers the OFF prompt section and the route prefix on a full Host', () => {
    const { ctx, sections, routes } = fakeContext()
    installDataReportPreference(ctx, file)
    expect(sections).toHaveLength(1)
    expect(sections[0].text).toBe(reportPromptText(false))
    expect(routes).toHaveLength(1)
    expect(routes[0].kind).toBe('prefix')
    expect(routes[0].path).toBe(OFFICECLI_API_PREFIX)
  })

  it('GET answers the stored default; POST persists, re-registers the prompt, and GET follows', async () => {
    const { ctx, sections, routes } = fakeContext()
    installDataReportPreference(ctx, file)
    const handler = routes[0].handler

    const read = fakeResponse()
    await handler(fakeRequest('GET', `${OFFICECLI_API_PREFIX}/report-settings.get`), read.response)
    expect(read.captured.status).toBe(200)
    expect(read.captured.body).toEqual({ htmlDashboardReport: false })

    const write = fakeResponse()
    await handler(
      fakeRequest('POST', `${OFFICECLI_API_PREFIX}/report-settings.set`, JSON.stringify({ htmlDashboardReport: true })),
      write.response,
    )
    expect(write.captured.status).toBe(200)
    expect(write.captured.body).toEqual({ htmlDashboardReport: true })
    expect(readReportSettingsSync(file)).toEqual({ htmlDashboardReport: true })
    expect(sections[0].disposed).toBe(true)
    expect(sections[1].text).toBe(reportPromptText(true))

    const after = fakeResponse()
    await handler(fakeRequest('GET', `${OFFICECLI_API_PREFIX}/report-settings.get`), after.response)
    expect(after.captured.body).toEqual({ htmlDashboardReport: true })

    const off = fakeResponse()
    await handler(
      fakeRequest('POST', `${OFFICECLI_API_PREFIX}/report-settings.set`, JSON.stringify({ htmlDashboardReport: false })),
      off.response,
    )
    expect(sections[2].text).toBe(reportPromptText(false))
  })

  it('refuses a non-boolean, missing or corrupt body without touching the store or prompt', async () => {
    const { ctx, sections, routes } = fakeContext()
    installDataReportPreference(ctx, file)
    const handler = routes[0].handler
    const before = sections.length
    for (const body of [JSON.stringify({ htmlDashboardReport: 'yes' }), JSON.stringify({}), '{broken', '']) {
      const answer = fakeResponse()
      await handler(fakeRequest('POST', `${OFFICECLI_API_PREFIX}/report-settings.set`, body), answer.response)
      expect(answer.captured.status).toBe(400)
    }
    expect(sections.length).toBe(before)
    expect(readReportSettingsSync(file)).toEqual({ htmlDashboardReport: false })
  })

  it('answers 404 for an unknown method and 405 for the wrong verb', async () => {
    const { ctx, routes } = fakeContext()
    installDataReportPreference(ctx, file)
    const handler = routes[0].handler
    const unknown = fakeResponse()
    await handler(fakeRequest('GET', `${OFFICECLI_API_PREFIX}/nope`), unknown.response)
    expect(unknown.captured.status).toBe(404)
    const wrongVerb = fakeResponse()
    await handler(fakeRequest('POST', `${OFFICECLI_API_PREFIX}/report-settings.get`), wrongVerb.response)
    expect(wrongVerb.captured.status).toBe(405)
    const wrongWrite = fakeResponse()
    await handler(fakeRequest('GET', `${OFFICECLI_API_PREFIX}/report-settings.set`), wrongWrite.response)
    expect(wrongWrite.captured.status).toBe(405)
  })

  it('disposal removes the route and disposes the live prompt section', () => {
    const { ctx, sections, routes, disposers } = fakeContext()
    installDataReportPreference(ctx, file)
    for (const dispose of disposers) dispose()
    expect(routes[0].disposed).toBe(true)
    expect(sections[sections.length - 1].disposed).toBe(true)
  })

  it('a headless Host without webServer still gets the prompt section; a bare context mounts nothing', () => {
    const { ctx, sections, routes, services } = fakeContext()
    delete services.webServer
    installDataReportPreference(ctx, file)
    expect(sections).toHaveLength(1)
    expect(routes).toHaveLength(0)

    const bare = fakeContext()
    installDataReportPreference({} as ReportHostContext, file)
    expect(bare.sections).toHaveLength(0)
    expect(bare.routes).toHaveLength(0)
  })
})
