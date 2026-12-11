/**
 * The absolute pathnames the Host registers the export routes under, the
 * document-relative forms the browser addresses, and the export-mode request
 * vocabulary shared by the Host route and the browser controller; see
 * .agents/notes/implemented/architecture/2026-09-14-web-document-relative-app-routes.md.
 */

/** Absolute registration path for the ZIP download route. */
export const SESSION_LOG_EXPORT_PATH = '/api/session.export'

/** Browser-relative form of {@link SESSION_LOG_EXPORT_PATH}. */
export const SESSION_LOG_EXPORT_ROUTE = SESSION_LOG_EXPORT_PATH.slice(1)

/** Absolute registration path for the Markdown copy route. */
export const SESSION_MARKDOWN_EXPORT_PATH = '/api/session.markdown'

/** Browser-relative form of {@link SESSION_MARKDOWN_EXPORT_PATH}. */
export const SESSION_MARKDOWN_EXPORT_ROUTE = SESSION_MARKDOWN_EXPORT_PATH.slice(1)

/** Which events one ZIP export includes: the complete log, or user and assistant messages only. */
export type SessionLogExportMode = 'full' | 'brief'

/** Export mode resolved when the request omits `mode`; keeps the original complete-log export. */
export const DEFAULT_SESSION_LOG_EXPORT_MODE: SessionLogExportMode = 'full'
