import { describe, expect, it } from 'vitest'
import {
  detectBrowserVersion,
  MIN_BROWSER_MAJOR,
  MIN_BROWSER_MAJOR_BY_ENGINE,
  type BrowserEngine,
} from '../src/client/browser-version.ts'

const chromeUa = (major: number): string =>
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`

describe('browser version engine table (mirrors the DataOps frontend authoritative table)', () => {
  it('keeps the Chrome 150 same-period baseline', () => {
    expect(MIN_BROWSER_MAJOR_BY_ENGINE).toEqual({ chromium: 150, gecko: 152, webkit: 26 })
    expect(MIN_BROWSER_MAJOR).toBe(150)
  })

  it.each<[string, string, BrowserEngine, number, boolean]>([
    ['Chrome 149 prompts', chromeUa(149), 'chromium', 149, true],
    ['Chrome 150 passes', chromeUa(150), 'chromium', 150, false],
    ['Edge 150', `${chromeUa(150)} Edg/150.0.0.0`, 'chromium', 150, false],
    ['Edge prefers Edg over the Chrome token', 'Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36 Edg/151.0.0.0', 'chromium', 151, false],
    ['Chromium 158', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chromium/158.0.0.0 Safari/537.36', 'chromium', 158, false],
    ['HeadlessChrome 158', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36', 'chromium', 158, false],
    // ego lite measured UA (2026-12-10, 0.6.4.x): no ego-specific token, a plain Chrome/158.
    ['ego lite measured UA', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36', 'chromium', 158, false],
    ['Firefox 151 prompts', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:151.0) Gecko/20100101 Firefox/151.0', 'gecko', 151, true],
    ['Firefox 152 passes', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0', 'gecko', 152, false],
    // The Chromium-only parser returned null for Firefox; the engine table now recognizes it.
    ['Firefox 133 recognized as gecko', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0', 'gecko', 133, true],
    ['Firefox Android 162', 'Mozilla/5.0 (Android 14; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0', 'gecko', 162, false],
    ['GeckoView 162 mobile shell passes', 'Mozilla/5.0 (Android 14; Mobile; rv:162.0) Gecko/162.0 GeckoView/162.0', 'gecko', 162, false],
    ['Safari 25 prompts', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/25.0 Safari/605.1.15', 'webkit', 25, true],
    ['Safari 26 passes', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', 'webkit', 26, false],
    // The Chromium-only parser returned null for Safari; the engine table now recognizes it.
    ['Safari 17.4 recognized as webkit', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15', 'webkit', 17, true],
  ])('parses %s', (_name, ua, engine, major, outdated) => {
    expect(detectBrowserVersion(ua)).toEqual({
      engine,
      major,
      minimum: MIN_BROWSER_MAJOR_BY_ENGINE[engine],
      outdated,
    })
  })

  it.each([
    ['empty UA', ''],
    ['unknown engine', 'curl/8.5.0'],
    ['WKWebView without the Version token', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'],
  ])('returns null for %s so no false positive is shown', (_name, ua) => {
    expect(detectBrowserVersion(ua)).toBeNull()
  })
})