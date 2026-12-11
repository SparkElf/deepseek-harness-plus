/** Ego page helpers: stable navigation, overlay acknowledgement, backdrop cleanup, and background click fallback. */

/** Default acceptance desktop viewport. */
export const DESKTOP_VIEWPORT = { width: 1440, height: 900 }
/** Default acceptance mobile viewport. */
export const MOBILE_VIEWPORT = { width: 390, height: 844 }
/** Overlay dismiss button texts (zh/en), including the preview dialog's 继续/Continue. */
export const OVERLAY_DISMISS_TEXTS = ['开始使用', '知道了', '我知道了', '跳过', '关闭', '继续', '不再提示', 'Got it', 'Skip', 'Close', 'Start', 'Continue', "Don't show again", 'Dismiss']

/**
 * Set the page viewport through ego's method when present, else CDP device-metrics override.
 * @param page - ego page.
 * @param size - `{width, height}` in CSS pixels.
 * @param options - `{mobile?}`; mobile emulation lays out responsive pages at the device width.
 * @returns `{via: 'ego' | 'cdp'}` naming the path used.
 */
export async function setViewport(page, { width, height }, { mobile = false } = {}) {
  if (typeof page.setViewportSize === 'function') {
    await page.setViewportSize({ width, height })
    return { via: 'ego' }
  }
  await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
  return { via: 'cdp' }
}

/**
 * Reuse the labelled managed page or open one, sized for acceptance.
 * @param task - ego TaskSpace.
 * @param options - `{label?, viewport?}`; viewport defaults to {@link DESKTOP_VIEWPORT}.
 * @returns the ego page handle.
 */
export async function openPage(task, { label = 'p1', viewport = DESKTOP_VIEWPORT } = {}) {
  const pages = await task.pages()
  const page = pages.find(item => item.label === label) ?? await task.newPage()
  if (viewport) await setViewport(page, viewport)
  return page
}

/**
 * Navigate with an explicit completion strategy and at most one retry at a longer timeout.
 * `commit` suits one-time token exchanges whose 401 subresources would fail a `load` wait;
 * `domcontentloaded` suits ordinary app navigation.
 * @param page - ego page.
 * @param url - destination URL.
 * @param options - `{strategy?, timeout?, retries?}`; retries defaults to 1 and never exceeds 1.
 * @returns `{url, strategy, attempts}` on success.
 */
export async function gotoStable(page, url, { strategy = 'domcontentloaded', timeout = 45000, retries = 1 } = {}) {
  const attempts = Math.min(Math.max(retries, 0), 1) + 1
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await page.goto(url, { waitUntil: strategy, timeout: timeout * attempt })
      return { url, strategy, attempts: attempt }
    } catch (error) {
      lastError = error
    }
  }
  throw new Error(`ego-page: goto failed after ${String(attempts)} attempt(s) (url=${url}, strategy=${strategy}): ${String(lastError).slice(0, 300)}`)
}

/**
 * Remove inert attributes and pure full-viewport backdrops left behind by dismissed dialogs.
 * Elements containing interactive content are never removed.
 * @param page - ego page.
 * @returns labels of what was cleaned (`inert` / `backdrop`).
 */
export async function cleanupBackdrop(page) {
  return page.evaluate(() => {
    const removed = []
    for (const el of document.querySelectorAll('[inert]')) {
      el.removeAttribute('inert')
      removed.push('inert')
    }
    const vw = window.innerWidth
    const vh = window.innerHeight
    for (const el of document.querySelectorAll('[class*="backdrop"], [class*="overlay"], [class*="mask"]')) {
      const rect = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      const covers = rect.width >= vw * 0.9 && rect.height >= vh * 0.9
      const positioned = style.position === 'fixed' || style.position === 'absolute'
      if (covers && positioned && !el.querySelector('button, input, [role=dialog]')) {
        el.remove()
        removed.push('backdrop')
      }
    }
    return removed
  })
}

/**
 * Acknowledge onboarding/preview dialogs and toasts with bounded rounds, then clean backdrops.
 * Dismissal clicks run in-page (background); the foreground is never taken.
 * @param page - ego page.
 * @param options - `{rounds?}`; defaults to 3 discovery/click rounds.
 * @returns the list of dismissed overlay descriptors.
 */
export async function acknowledgeOverlays(page, { rounds = 3 } = {}) {
  const dismissed = []
  for (let round = 0; round < rounds; round += 1) {
    const hit = await page.evaluate(texts => {
      const visible = el => {
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      }
      const buttons = [...document.querySelectorAll('button, [role=button]')].filter(visible)
      for (const button of buttons) {
        const text = (button.textContent || '').trim()
        if (text && text.length < 30 && texts.some(candidate => text.includes(candidate))) {
          button.click()
          return { kind: 'text', text: text.slice(0, 40) }
        }
      }
      const dialogs = [...document.querySelectorAll('[role=dialog], [class*="modal"], [class*="dialog"], [class*="onboarding"]')].filter(visible)
      for (const dialog of dialogs) {
        const close = [...dialog.querySelectorAll('button')].find(button =>
          /close|关闭/iu.test(button.getAttribute('aria-label') || '')
          || (button.querySelector('svg') && !(button.textContent || '').trim()))
        if (close) {
          close.click()
          return { kind: 'dialog-close' }
        }
      }
      return null
    }, OVERLAY_DISMISS_TEXTS)
    if (!hit) break
    dismissed.push(hit)
    await page.waitForTimeout(600)
  }
  await cleanupBackdrop(page)
  return dismissed
}

/**
 * Click through ego's actionable-match path, falling back to an in-page programmatic click.
 * The fallback never takes the foreground and covers the top document plus same-origin iframe
 * documents; cross-origin iframes rely on ego's own frame-searching click.
 * @param page - ego page.
 * @param selector - ego selector (raw CSS, `text=...`, `loc=...`, or snapshot ref).
 * @param options - `{label?, timeout?}` for the ego attempt.
 * @returns `{via: 'ego' | 'programmatic', selector}`.
 */
export async function clickWithFallback(page, selector, { label, timeout = 8000 } = {}) {
  try {
    await page.click(selector, label ? { label, timeout } : { timeout })
    return { via: 'ego', selector }
  } catch (egoError) {
    const fallback = await page.evaluate(sel => {
      const docs = [document]
      for (const frame of document.querySelectorAll('iframe')) {
        const doc = (() => {
          try {
            return frame.contentDocument
          } catch (error) {
            return null
          }
        })()
        if (doc) docs.push(doc)
      }
      let el = null
      if (sel.startsWith('text=')) {
        const want = sel.slice(5).replaceAll('"', '')
        for (const doc of docs) {
          el = [...doc.querySelectorAll('button, [role=button], a, [role=tab], [role=menuitem]')]
            .find(node => (node.textContent || '').trim().includes(want))
          if (el) break
        }
      } else {
        for (const doc of docs) {
          try {
            el = doc.querySelector(sel)
          } catch (parseError) {
            return { ok: false, reason: `selector-parse: ${String(parseError).slice(0, 80)}` }
          }
          if (el) break
        }
      }
      if (!el) return { ok: false, reason: 'not-found' }
      el.click()
      return { ok: true }
    }, selector)
    if (fallback.ok) return { via: 'programmatic', selector }
    throw new Error(`ego-page: click failed (selector=${selector}): ego=${String(egoError).slice(0, 160)}; fallback=${fallback.reason}`)
  }
}

/**
 * Click the first present candidate label (zh/en), trying each once.
 * @param page - ego page.
 * @param candidates - visible-text candidates in preference order.
 * @param options - `{timeout?}` per candidate.
 * @returns the click receipt of the first candidate that worked.
 */
export async function clickByText(page, candidates, { timeout = 8000 } = {}) {
  let lastError
  for (const candidate of candidates) {
    try {
      return await clickWithFallback(page, `text=${candidate}`, { timeout })
    } catch (error) {
      lastError = error
    }
  }
  throw new Error(`ego-page: no clickable text among [${candidates.join('|')}]: ${String(lastError).slice(0, 200)}`)
}

/** Global-panel nav aria-labels (zh/en/ja) scoping sidebar row matches away from session titles. */
export const PANEL_NAV_LABELS = ['全局面板', 'Global panels', 'グローバルパネル']

/**
 * Click a sidebar navigation row by exact label, never by substring text: a session title
 * containing the label (e.g. 技能) must not win the match. The first attempt targets
 * `button[aria-label]` rows inside the global-panel nav; the fallback walks same-origin
 * documents for exact aria-label equality, then exact trimmed-text equality on interactive
 * rows, covering in-panel tabs (图谱) named through a flow's labels override.
 * @param page - ego page.
 * @param candidates - exact row labels in preference order (zh/en).
 * @param options - `{timeout?}` for the ego attempt.
 * @returns the click receipt: `{via: 'ego' | 'programmatic', selector}` from the nav-scoped
 *   attempt, or `{via: 'programmatic-exact', label, mode}` from the exact fallback.
 */
export async function clickPanelRow(page, candidates, { timeout = 8000 } = {}) {
  const navSelector = candidates
    .flatMap(candidate => PANEL_NAV_LABELS.map(nav => `nav[aria-label="${nav}"] button[aria-label="${candidate}"]`))
    .join(', ')
  let navError
  try {
    return await clickWithFallback(page, navSelector, { timeout })
  } catch (error) {
    navError = error
  }
  const exact = await page.evaluate(labels => {
    const visible = el => {
      const rect = el.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    }
    const docs = [document]
    for (const frame of document.querySelectorAll('iframe')) {
      const doc = (() => {
        try {
          return frame.contentDocument
        } catch (error) {
          return null
        }
      })()
      if (doc) docs.push(doc)
    }
    for (const label of labels) {
      for (const doc of docs) {
        const byAria = [...doc.querySelectorAll(`button[aria-label="${label}"], [role=tab][aria-label="${label}"], a[aria-label="${label}"], [role=menuitem][aria-label="${label}"]`)].find(visible)
        if (byAria) {
          byAria.click()
          return { label, mode: 'aria-label' }
        }
      }
      for (const doc of docs) {
        const byText = [...doc.querySelectorAll('button, [role=button], [role=tab], [role=menuitem], a')]
          .find(el => visible(el) && (el.textContent || '').trim() === label)
        if (byText) {
          byText.click()
          return { label, mode: 'exact-text' }
        }
      }
    }
    return null
  }, candidates)
  if (exact) return { via: 'programmatic-exact', ...exact }
  throw new Error(`ego-page: no exact nav row among [${candidates.join('|')}]: ${String(navError).slice(0, 160)}`)
}

/**
 * Count top-document CSS matches for uniqueness assertions.
 * @param page - ego page.
 * @param selector - CSS selector.
 * @returns match count.
 */
export async function selectorCount(page, selector) {
  return page.evaluate(sel => document.querySelectorAll(sel).length, selector)
}

/**
 * Read the page's semantic text: snapshot plus same-origin iframe documents.
 * The portal embed renders DSH inside a same-origin iframe whose content the snapshot may omit;
 * cross-origin iframes are covered by the snapshot's frame content instead.
 * @param page - ego page.
 * @param options - `{full?}`; full defaults to true (`full_page` scope).
 * @returns combined text.
 */
export async function pageText(page, { full = true } = {}) {
  const snapshot = String(await page.snapshot(full ? { scope: 'full_page' } : {}))
  const frameText = await page.evaluate(() => {
    const parts = []
    for (const frame of document.querySelectorAll('iframe')) {
      const doc = (() => {
        try {
          return frame.contentDocument
        } catch (error) {
          return null
        }
      })()
      if (doc && doc.body) parts.push(doc.body.innerText)
    }
    return parts.join('\n')
  })
  return `${snapshot}\n${frameText}`
}

/**
 * Poll snapshot text until one candidate appears; works across cross-origin iframes.
 * @param page - ego page.
 * @param candidates - text candidates in preference order.
 * @param options - `{timeout?, interval?}` in milliseconds.
 * @returns `{hit, text}` with the matched candidate and a page-head excerpt.
 */
export async function waitForText(page, candidates, { timeout = 30000, interval = 1500 } = {}) {
  const deadline = Date.now() + timeout
  let last = ''
  while (Date.now() < deadline) {
    last = await pageText(page)
    const hit = candidates.find(candidate => last.includes(candidate))
    if (hit) return { hit, text: last.slice(0, 400) }
    await page.waitForTimeout(interval)
  }
  throw new Error(`ego-page: none of [${candidates.join('|')}] appeared within ${String(timeout)}ms; page head: ${last.slice(0, 200)}`)
}
