/**
 * The same-origin API surface shared by this package's two halves.
 *
 * The Host registers one prefix and dispatches on the trailing method name; the
 * browser calls the same strings. Keeping them in one module is what stops the
 * two halves drifting apart. The namespace is `officecli`, so these routes cannot
 * collide with the knowledge base's or document recognition's prefixes.
 *
 * This module must stay dependency-free so both bundles can import it: the
 * Client bundle rejects Node builtins and non-platform packages.
 *
 * @module @sparkelf/dsh-officecli/api
 */

/** Prefix the Host registers and the browser calls. */
export const OFFICECLI_API_PREFIX = '/officecli/api'

/** Method names the Host dispatches on. */
export const OFFICECLI_API = {
  /** The stored HTML data-report preference. */
  reportSettingsGet: 'report-settings.get',
  /** Write the HTML data-report preference; the Host re-registers its prompt section. */
  reportSettingsSet: 'report-settings.set',
} as const

/** One valid method name. */
export type OfficeCliApiMethod = typeof OFFICECLI_API[keyof typeof OFFICECLI_API]

/**
 * Build the browser path for one method.
 *
 * Resolved against the document base so a portal per-tab path prefix
 * (`/dsh/t/<token>/`) rides along with every request; a root mount is unchanged.
 * @param method - one of {@link OFFICECLI_API}.
 * @returns the same-origin path the Host dispatches on.
 */
export function officecliApiPath(method: OfficeCliApiMethod): string {
  const base = new URL(document.baseURI)
  const prefix = base.pathname.endsWith('/') ? base.pathname : `${base.pathname}/`
  return `${prefix}${OFFICECLI_API_PREFIX.replace(/^\/+/u, '')}/${method}`
}

/** The preference view both halves exchange. */
export interface ReportSettingsView {
  /** Whether data-analysis answers attach an HTML report by default. */
  htmlDashboardReport: boolean
}
