/**
 * Host configuration for the artifact-app plugin.
 *
 * `baseUrl` is the DataOps API the host calls server-side; `webBaseUrl` is the
 * browser-facing DataOps frontend, only used to explain where the embed page
 * lives. The credential ref is shared with `dataops-managed`, so a managed
 * workspace signs in once.
 *
 * @module config
 */

import z from '@deepseek-ai/schemastery'

/** Host-side artifact-app settings. */
export interface Config {
  /** DataOps API origin, e.g. `http://host.docker.internal:3101`. */
  baseUrl: string
  /** Browser-reachable DataOps frontend origin; empty derives it from the request. */
  webBaseUrl: string
  /** Credential reference holding the workspace's DataOps JWT. */
  credentialRef: string
  /** Maximum accepted cockpit HTML size. */
  htmlMaxBytes: number
  /** Inject ECharts with the runtime; false only for tests. */
  injectRuntime: boolean
  /** Root the `html_path` tool arguments resolve against. */
  workspaceRoot: string
  /** Upstream timeout for one DataOps call. */
  requestTimeoutMs: number
  /** Lifetime of one external login session (storageState + screenshot) in memory. */
  externalSessionTtlMs: number
  /** Maximum concurrent external login sessions; oldest sessions are evicted. */
  externalMaxSessions: number
  /** Overall budget for one Playwright login recipe. */
  externalLoginTimeoutMs: number
  /** Allow a headed browser when the user explicitly asks for it. */
  externalHeadedEnabled: boolean
  /** Playwright browser channel (for example `chrome`); empty uses the bundled browser. */
  externalBrowserChannel: string
  /** Admin-authored login recipes keyed by registry id; registry recipes take precedence. */
  externalLoginRecipes: Record<string, unknown>
  /** Signed-in ask requests allowed per caller IP per minute. */
  askRatePerMinute: number
  /** Share-token ask requests allowed per token per minute. */
  askShareRatePerMinute: number
  /** Expose the copilot ask tool through WebMCP registerTool; default off. */
  webMcpEnabled: boolean
  /** Bundled style template used when a generation request names no style. */
  defaultStyle: string
}

/** Schemastery parser for the artifact-app config. */
export const Config: z<Config> = z.object({
  baseUrl: z.string().default('http://host.docker.internal:3101'),
  webBaseUrl: z.string().default(''),
  credentialRef: z.string().default('DATAOPS_ACCESS_TOKEN'),
  htmlMaxBytes: z.number().default(100 * 1024 * 1024),
  injectRuntime: z.boolean().default(true),
  workspaceRoot: z.string().default('/workspace'),
  requestTimeoutMs: z.number().default(30_000),
  externalSessionTtlMs: z.number().default(15 * 60_000),
  externalMaxSessions: z.number().default(20),
  externalLoginTimeoutMs: z.number().default(45_000),
  externalHeadedEnabled: z.boolean().default(true),
  externalBrowserChannel: z.string().default(''),
  externalLoginRecipes: z.dict(z.any()).default({}),
  askRatePerMinute: z.number().default(12),
  askShareRatePerMinute: z.number().default(6),
  webMcpEnabled: z.boolean().default(false),
  defaultStyle: z.string().default('tech-blue'),
})
