/**
 * Which DataOps authentication transport this process uses.
 *
 * A DataOps-managed workspace runs behind the portal gateway, which attaches the current
 * workspace bearer to every browser request; DSH adopts that bearer and shows no connect
 * controls. A standalone or desktop installation has no gateway, so the user authorizes DSH
 * once through the DataOps OAuth PKCE flow and the token is stored in the shared credential.
 *
 * Deployment sets the mode through configuration; `auto` reads the environment markers the
 * managed workspace image injects and otherwise selects the standalone flow.
 *
 * @module auth-mode
 */

/** Effective authentication transport. */
export type DataOpsAuthMode = 'managed' | 'standalone'

/** Configured mode, where `auto` detects the transport from the process environment. */
export type DataOpsAuthModeSetting = 'auto' | DataOpsAuthMode

/**
 * Environment markers present only in a DataOps-managed workspace container.
 *
 * The workspace image sets these for the gateway and the embedded profile; a standalone or
 * desktop process sets none of them.
 */
export const MANAGED_ENV_MARKERS = [
  'DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL',
  'DATAOPS_AI_WORKSPACE_INTERNAL_TOKEN',
  'DATAOPS_AI_WORKSPACE_USER_ID',
] as const

/**
 * Resolve the authentication transport for this process.
 *
 * @param setting - configured mode; omitted or `auto` detects from the environment.
 * @param env - environment variables to inspect; defaults to `process.env`.
 * @returns `managed` behind the DataOps gateway, otherwise `standalone`.
 */
export function detectAuthMode(
  setting: DataOpsAuthModeSetting | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): DataOpsAuthMode {
  if (setting === 'managed' || setting === 'standalone') return setting
  return MANAGED_ENV_MARKERS.some(marker => (env[marker] ?? '').trim() !== '')
    ? 'managed'
    : 'standalone'
}