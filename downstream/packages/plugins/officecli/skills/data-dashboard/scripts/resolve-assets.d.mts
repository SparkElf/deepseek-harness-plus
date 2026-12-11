/**
 * Types for the tri-state vendor asset resolver shipped with the data-dashboard
 * skill. The script itself is plain ESM so the skill stays dependency-free; this
 * declaration is what TypeScript consumers (tests) import it through.
 *
 * @module data-dashboard/scripts/resolve-assets
 */

/** One pinned library file in the personal CDN supply. */
export interface VendorFile {
  /** Version-pinned jsdelivr URL. */
  cdn: string
  /** How the file loads in a report. */
  kind: 'script' | 'style' | 'module'
}

/** One pinned library. */
export interface VendorLib {
  version: string
  files: Record<string, VendorFile>
}

/** The pinned vendor manifest shared with the Wanxiang static proxy preseed. */
export const VENDOR_LIBS: Record<'echarts' | 'marked' | 'katex' | 'gsap' | 'three', VendorLib>

/** Marker name → library file it resolves to. */
export const VENDOR_MARKERS: Record<string, { lib: string; file: string }>

/** The minimal fetch response shape the resolver consumes. */
export interface FetchLike {
  ok: boolean
  status: number
  json(): Promise<unknown>
  text(): Promise<string>
  arrayBuffer(): Promise<ArrayBuffer>
}

/** Fetch implementation, injectable for tests. */
export type FetchImpl = (url: string, init?: { signal?: AbortSignal }) => Promise<FetchLike>

/** One resolved marker, reported in the run summary. */
export interface ResolvedAsset {
  marker: string
  lib: string
  file: string
  supply: 'url' | 'inline'
  url?: string
  bytes?: number
}

/** Options for one resolution run. */
export interface ResolveOptions {
  mode?: 'auto' | 'personal' | 'team' | 'offline'
  teamOrigin?: string
  fetchImpl?: FetchImpl
}

/** The rewritten document plus its machine-readable supply summary. */
export interface ResolveResult {
  html: string
  mode: 'personal' | 'team' | 'offline'
  resolved: ResolvedAsset[]
  warnings: string[]
  outputBytes: number
}

/**
 * Resolve every vendor marker in one HTML document.
 * @param html - the authored report source.
 * @param options - mode/teamOrigin/fetchImpl overrides.
 * @returns the rewritten HTML plus the supply summary.
 */
export function resolveAssets(html: string, options?: ResolveOptions): Promise<ResolveResult>

/**
 * Probe the team manifest.
 * @param origin - portal origin, no trailing slash.
 * @param fetchImpl - fetch implementation.
 * @returns the manifest when it answers schemaVersion 1, else undefined.
 */
export function probeTeamManifest(origin: string, fetchImpl: FetchImpl): Promise<unknown>

/**
 * Parse the CLI arguments.
 * @param argv - arguments after the script name.
 * @returns input path and options; throws on a missing input or unknown flag.
 */
export function parseArgs(argv: string[]): { input: string; mode?: string; teamOrigin?: string; out?: string }
