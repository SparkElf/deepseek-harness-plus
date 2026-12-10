/**
 * Asset-root selection for the legacy-device fallback bundle. The bridge
 * phone page is the single owner of the decision: it probes syntax support,
 * selects the asset root, and caches the verdict beside the pairing state.
 * No UA sniffing and no second detector exist.
 * @module @sparkelf/dsh-mobile-shell-contract/asset-root
 */

/** Which apps/web build the tunnel serves to this device. */
export type AssetRoot = 'modern' | 'legacy'

/** Route prefix of the chrome60 fallback bundle served by the desktop plugin. */
export const LEGACY_ASSET_ROOT = '/mobile/legacy/'

/** The two probe verdicts the selection consumes. */
export interface FeatureProbeResult {
  /** Whether the engine parses an ES2022 class static block. */
  es2022Syntax: boolean
  /** Whether the engine evaluates a dynamic import. */
  dynamicImport: boolean
}

/**
 * Select the asset root from one probe verdict: both probes must pass for the
 * modern bundle; any failure falls back to the chrome60 legacy bundle.
 * @param probe - the cached or freshly measured probe verdicts.
 * @returns the asset root the phone page fetches through the tunnel.
 */
export function selectAssetRoot(probe: FeatureProbeResult): AssetRoot {
  return probe.es2022Syntax && probe.dynamicImport ? 'modern' : 'legacy'
}

/**
 * Measure the two probe verdicts in a page context. Both probes are built
 * through `new Function` so an engine without the syntax fails at
 * construction instead of breaking this module's own parse.
 * @returns the verdicts; each is false when its probe throws or rejects.
 */
export async function probeModernFeatures(): Promise<FeatureProbeResult> {
  let es2022Syntax = false
  try {
    new Function('class C{static{}}')
    es2022Syntax = true
  } catch {
    // Engines before the ES2022 class-static-block syntax throw SyntaxError here.
  }
  let dynamicImport = false
  try {
    await (new Function('return import("data:text/javascript,export default 1")') as () => Promise<unknown>)()
    dynamicImport = true
  } catch {
    // Engines without dynamic import throw at construction; a blocked data: module rejects the promise.
  }
  return { es2022Syntax, dynamicImport }
}
