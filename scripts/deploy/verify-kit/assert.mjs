/** Common acceptance assertions: DOM-side checks run on the ego page, log/HTTP checks run on the WSL side. */
import { readFileSync } from 'node:fs'

/**
 * Assert a CSS selector matches exactly one top-document element.
 * @param page - ego page.
 * @param selector - CSS selector.
 * @returns the match count (1).
 */
export async function assertSelectorUnique(page, selector) {
  const count = await page.evaluate(sel => document.querySelectorAll(sel).length, selector)
  if (count !== 1) throw new Error(`assert: selector '${selector}' matched ${String(count)} elements (expected exactly 1)`)
  return count
}

/**
 * Assert a list rendered at least `min` items.
 * @param page - ego page.
 * @param selector - CSS selector for the list items.
 * @param min - minimum item count, default 1.
 * @param options - `{timeout?}` for the initial wait.
 * @returns the match count.
 */
export async function assertListLoaded(page, selector, min = 1, { timeout = 15000 } = {}) {
  await page.waitForSelector(selector, { timeout })
  const count = await page.evaluate(sel => document.querySelectorAll(sel).length, selector)
  if (count < min) throw new Error(`assert: list '${selector}' has ${String(count)} items (expected >= ${String(min)})`)
  return count
}

/**
 * Assert no error banner/alert is visible with failure text.
 * @param page - ego page.
 * @param options - `{patterns?}` failure-text candidates (zh/en defaults).
 * @returns true when clean.
 */
export async function assertNoRedBanner(page, { patterns = ['加载失败', '读取失败', 'Failed to load', 'Something went wrong', 'Error:', '出错'] } = {}) {
  const hit = await page.evaluate(pats => {
    const nodes = [...document.querySelectorAll('[role=alert], [class*="error"], [class*="banner"], [class*="alert"]')]
    for (const node of nodes) {
      const text = (node.textContent || '').trim()
      const rect = node.getBoundingClientRect()
      if (text && rect.height > 0 && pats.some(pattern => text.includes(pattern))) {
        return { text: text.slice(0, 160), className: String(node.className).slice(0, 80) }
      }
    }
    return null
  }, patterns)
  if (hit) throw new Error(`assert: error banner present: ${JSON.stringify(hit)}`)
  return true
}

/**
 * Assert text is present anywhere in the semantic page snapshot (includes visible iframe content).
 * @param page - ego page.
 * @param text - expected substring.
 * @returns true when present.
 */
export async function assertTextPresent(page, text) {
  const snapshot = String(await page.snapshot({ scope: 'full_page' }))
  if (!snapshot.includes(text)) throw new Error(`assert: text '${text}' absent from page snapshot (head: ${snapshot.slice(0, 160)})`)
  return true
}

/**
 * Assert a runtime log shows readiness (a listening/URL line).
 * @param logFile - WSL path of the server log.
 * @param options - `{patterns?}`; every default pattern family must produce at least one match overall.
 * @returns the matched lines.
 */
export function assertLogReady(logFile, { patterns = [/listening/iu, /http:\/\/(127\.0\.0\.1|localhost):\d+/u] } = {}) {
  const text = readFileSync(logFile, 'utf8')
  const lines = text.split('\n').filter(line => patterns.some(pattern => pattern.test(line)))
  if (lines.length === 0) throw new Error(`assert: no readiness line in ${logFile} (tail: ${text.slice(-300)})`)
  return lines.slice(0, 5)
}

/**
 * Assert a runtime log carries no import/activation failure.
 * @param logFile - WSL path of the server log.
 * @param options - `{forbidden?}` failure patterns.
 * @returns true when clean.
 */
export function assertLogClean(logFile, { forbidden = [/failed to import/iu, /does not provide an export/iu, /REFUSED/u, /did not activate/iu, /SyntaxError/u] } = {}) {
  const lines = readFileSync(logFile, 'utf8').split('\n').filter(line => forbidden.some(pattern => pattern.test(line)))
  if (lines.length > 0) throw new Error(`assert: ${String(lines.length)} failure line(s) in ${logFile}: ${lines.slice(0, 3).join(' | ').slice(0, 400)}`)
  return true
}

/**
 * Assert acceptance output contains no skipped check.
 * @param output - captured test/acceptance output text.
 * @param options - `{pattern?}` skip marker.
 * @returns true when zero skips.
 */
export function assertZeroSkip(output, { pattern = /\bskip(?:ped)?\b/iu } = {}) {
  const match = output.match(pattern)
  if (match) {
    const at = output.indexOf(match[0])
    throw new Error(`assert: skip marker found: ${JSON.stringify(output.slice(Math.max(0, at - 60), at + 80))}`)
  }
  return true
}

/**
 * Assert an HTTP endpoint answers 200 (portal/target root probe).
 * @param url - endpoint URL.
 * @param options - `{hostHeader?, timeout?}`; hostHeader keeps loopback authority checks honest.
 * @returns the status code (200).
 */
export async function assertHttp200(url, { hostHeader, timeout = 10000 } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const response = await fetch(url, { headers: hostHeader ? { Host: hostHeader } : {}, redirect: 'manual', signal: controller.signal })
    if (response.status !== 200) throw new Error(`assert: ${url} answered HTTP ${String(response.status)} (expected 200)`)
    return response.status
  } finally {
    clearTimeout(timer)
  }
}
