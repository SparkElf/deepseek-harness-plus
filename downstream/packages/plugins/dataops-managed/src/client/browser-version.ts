/**
 * Browser engine floors and user-agent parsing for the browser-version notice.
 *
 * This table is a copy of the authoritative table in the DataOps frontend
 * (`frontend/src/modules/account/browserVersion.ts`, SparkElf/dataops). The two repos
 * share no package, so both sides carry cross-linked comments and a threshold change
 * must land in both repos in the same batch.
 *
 * Floors benchmark Chrome 150 stable (2026-06-30,
 * https://developer.chrome.com/blog/new-in-chrome-150) against same-period engines:
 * Firefox 152.0 shipped 2026-06-16 (https://whattrainisitnow.com/release/?version=152),
 * and Safari 26 is Apple's year-named line since 2025-09. GeckoView ships independent
 * weekly versions (maven latest 162.0.20261204170453, engine = Firefox 162 ≥ 152), so the
 * Android shell never prompts; the mobile shells and the chrome60 legacy-device bundle
 * (feature detection, not UA sniffing) live in
 * [mobile-p0-webview.md](../../../../../../docs/design/mobile-p0-webview.md) §3.1/§3.3.
 *
 * @module browser-version
 */

/** Browser engines recognized from the user agent. */
export type BrowserEngine = 'chromium' | 'gecko' | 'webkit'

/** Lowest major per engine; mirrors the DataOps frontend authoritative table (see module doc). */
export const MIN_BROWSER_MAJOR_BY_ENGINE: Readonly<Record<BrowserEngine, number>> = {
  chromium: 150,
  gecko: 152,
  webkit: 26,
}

/** Lowest Chromium major the local browser bridge supports (the chromium table entry). */
export const MIN_BROWSER_MAJOR = MIN_BROWSER_MAJOR_BY_ENGINE.chromium

/** Version facts parsed from the user agent: engine, current major, its floor, and whether it is below it. */
export interface BrowserVersionInfo {
  engine: BrowserEngine
  major: number
  minimum: number
  outdated: boolean
}

/**
 * Parse the user agent into an engine and major version and compare it with the engine floor.
 *
 * Recognition order: Chromium (Edg first, then Chrome/Chromium/HeadlessChrome; ego lite
 * ships a plain Chrome token), Gecko (Firefox/GeckoView), then Safari (Version + Safari).
 *
 * @param ua - the `navigator.userAgent` string.
 * @returns the parsed version facts, or null when no engine is recognized (no false positive).
 */
export function detectBrowserVersion(ua: string): BrowserVersionInfo | null {
  const chromium = /Edg\/(\d+)/u.exec(ua) ?? /(?:Chrome|Chromium|HeadlessChrome)\/(\d+)/u.exec(ua)
  const gecko = chromium === null ? /(?:Firefox|GeckoView)\/(\d+)/u.exec(ua) : null
  const webkit = chromium === null && gecko === null && /Safari\//u.test(ua) ? /Version\/(\d+)/u.exec(ua) : null
  const match = chromium ?? gecko ?? webkit
  if (match === null) return null
  const engine: BrowserEngine = chromium !== null ? 'chromium' : gecko !== null ? 'gecko' : 'webkit'
  const major = Number(match[1])
  const minimum = MIN_BROWSER_MAJOR_BY_ENGINE[engine]
  return { engine, major, minimum, outdated: major < minimum }
}