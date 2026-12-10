/**
 * Host wiring for the HTML data-report preference: one settings route pair and
 * one prompt section, both owned by this plugin.
 *
 * The route is the only writer of the preference file; after a successful write
 * the prompt section is re-registered so the next assembled session prompt carries
 * the new behavior. Both neighbours are optional and reached through cordis
 * `ctx.inject`, which waits for the service without requiring a static inject
 * declaration: a Host without a web server still gets the prompt section, and a
 * Host without either still loads the tool/skill half. Reading `ctx.systemPrompt`
 * or `ctx.webServer` directly would throw on the cordis proxy for any service not
 * in the plugin's static inject list.
 *
 * @module @sparkelf/dsh-officecli/report-routes
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { OFFICECLI_API, OFFICECLI_API_PREFIX, type ReportSettingsView } from './api.js'
import {
  readReportSettingsSync,
  reportSettingsPath,
  writeReportSettingsSync,
} from './report-settings.js'
import {
  REPORT_PROMPT_SECTION_NAME,
  REPORT_PROMPT_SECTION_ORDER,
  reportPromptText,
} from './report-prompt.js'

/** Prompt assembly registry, as far as this plugin uses it. */
interface PromptRegistry {
  section: (section: { name: string; order: number; text: string }) => () => void
}

/** Same-origin route registry, as far as this plugin uses it. */
interface RouteRegistry {
  register: (route: {
    kind: 'prefix'
    path: string
    handler: (request: IncomingMessage, response: ServerResponse) => Promise<void>
  }) => () => void
}

/** The scoped context one `ctx.inject` callback receives. */
export interface ReportScopedContext {
  /** Effect lifecycle owned by the inject fiber. */
  readonly effect: (run: () => () => void, label?: string) => void
  /** Present in the systemPrompt inject callback. */
  readonly systemPrompt?: PromptRegistry
  /** Present in the webServer inject callback. */
  readonly webServer?: RouteRegistry
}

/** The Host surface this wiring consumes, declared structurally. */
export interface ReportHostContext {
  /** Cordis dynamic injection; a bare test context has none. */
  readonly inject?: (deps: readonly string[], run: (scoped: ReportScopedContext) => void) => void
  /** Diagnostic sink. */
  readonly logger?: { warn: (...args: unknown[]) => void }
}

/** Largest request body the settings write accepts; the payload is one boolean. */
const MAX_BODY_BYTES = 64 * 1024

/** Write one JSON answer with the no-store policy a preference read needs. */
function writeJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify(body))
}

/**
 * Read a bounded JSON body.
 * @param request - the incoming write request.
 * @returns the decoded object, or undefined when the body is absent or not a JSON object.
 * @throws when the body exceeds {@link MAX_BODY_BYTES}.
 */
function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('request body too large'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.once('end', () => {
      if (chunks.length === 0) { resolve(undefined); return }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
        resolve(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
          ? parsed as Record<string, unknown>
          : undefined)
      } catch {
        resolve(undefined)
      }
    })
    request.once('error', reject)
  })
}

/**
 * Mount the preference routes and the prompt section on a Host context.
 *
 * Each neighbour mounts through its own `ctx.inject` fiber, so a missing service
 * skips only its own surface and a service reload re-runs the callback with
 * disposal of the previous registration. A context without the inject method (a
 * bare unit-test double) mounts nothing.
 * @param ctx - the plugin context, read structurally.
 * @param path - preference file override, injectable for tests.
 */
export function installDataReportPreference(ctx: ReportHostContext, path = reportSettingsPath()): void {
  if (typeof ctx.inject !== 'function') return
  let current: ReportSettingsView = readReportSettingsSync(path)

  let promptRegistry: PromptRegistry | undefined
  let disposePrompt: (() => void) | undefined
  const syncPrompt = (): void => {
    if (promptRegistry === undefined) return
    disposePrompt?.()
    disposePrompt = promptRegistry.section({
      name: REPORT_PROMPT_SECTION_NAME,
      order: REPORT_PROMPT_SECTION_ORDER,
      text: reportPromptText(current.htmlDashboardReport),
    })
  }

  ctx.inject(['systemPrompt'], (scoped) => {
    if (scoped.systemPrompt === undefined) return
    promptRegistry = scoped.systemPrompt
    syncPrompt()
    scoped.effect(() => () => {
      disposePrompt?.()
      disposePrompt = undefined
      promptRegistry = undefined
    }, 'officecli: data-report prompt section')
  })

  ctx.inject(['webServer'], (scoped) => {
    if (scoped.webServer === undefined) return
    const webServer = scoped.webServer
    scoped.effect(() => webServer.register({
      kind: 'prefix',
      path: OFFICECLI_API_PREFIX,
      handler: async (request, response) => {
        const method = new URL(request.url ?? '/', 'http://dsh.internal').pathname
          .slice(`${OFFICECLI_API_PREFIX}/`.length)
        try {
          if (method === OFFICECLI_API.reportSettingsGet) {
            if (request.method !== 'GET') { writeJson(response, 405, { error: 'use GET' }); return }
            writeJson(response, 200, current)
            return
          }
          if (method === OFFICECLI_API.reportSettingsSet) {
            if (request.method !== 'POST') { writeJson(response, 405, { error: 'use POST' }); return }
            const body = await readJsonBody(request)
            if (typeof body?.htmlDashboardReport !== 'boolean') {
              writeJson(response, 400, { error: 'htmlDashboardReport must be a boolean' })
              return
            }
            current = writeReportSettingsSync({ htmlDashboardReport: body.htmlDashboardReport }, path)
            syncPrompt()
            writeJson(response, 200, current)
            return
          }
          writeJson(response, 404, { error: `unknown officecli method: ${method}` })
        } catch (error) {
          ctx.logger?.warn?.('officecli: report settings route failed')
          ctx.logger?.warn?.(error)
          writeJson(response, 500, { error: error instanceof Error ? error.message : String(error) })
        }
      },
    }), 'officecli: report settings routes')
  })
}
