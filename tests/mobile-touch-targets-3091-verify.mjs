// Mobile P1 44px touch-target measurement (design §5.4): at 390x844 with touch
// emulation, enumerate every visible interactive target and assert the shared
// hit-target floor (--dsw-touch-target-min). Priority surfaces: session rows,
// primitive buttons (approval card actions), settings rows, command/menu items.
// Screenshots archive locally only (internal evidence policy).
import { setViewport, MOBILE_VIEWPORT } from '../scripts/deploy/verify-kit/ego-page.mjs'
const { test } = globalThis.__VERIFY_KIT__

const FLOOR = 44

/** Collect visible interactive targets with their bounding boxes. */
async function measure(page) {
  return page.evaluate(floor => {
    const selector = 'button, a[href], input, textarea, select, [role="button"], [role="menuitem"], [role="option"], [tabindex]:not([tabindex="-1"])'
    const out = []
    for (const element of document.querySelectorAll(selector)) {
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      const style = getComputedStyle(element)
      if (style.visibility === 'hidden' || style.display === 'none') continue
      if (element.disabled) continue
      const label = (element.getAttribute('aria-label') || element.textContent || '').trim().slice(0, 40)
      out.push({
        tag: element.tagName.toLowerCase(),
        label,
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
        under: rect.width < floor || rect.height < floor,
      })
    }
    return out
  }, FLOOR)
}

test('mobile home interactive targets reach the 44px floor', async ({ page, flows, shot }) => {
  await setViewport(page, MOBILE_VIEWPORT, { mobile: true })
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
  await flows.openDsh(page)
  const targets = await measure(page)
  const violations = targets.filter(target => target.under)
  console.log(JSON.stringify({ surface: 'home', total: targets.length, violations }))
  await shot.set({ name: 'mobile-touch-home', viewports: ['mobile'] })
  if (violations.length > 0) throw new Error(`home: ${violations.length} interactive target(s) under ${FLOOR}px: ${JSON.stringify(violations.slice(0, 12))}`)
})

test('mobile settings rows reach the 44px floor', async ({ page, flows, shot }) => {
  await setViewport(page, MOBILE_VIEWPORT, { mobile: true })
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
  await flows.openMemorySettings(page)
  const targets = await measure(page)
  const violations = targets.filter(target => target.under)
  console.log(JSON.stringify({ surface: 'settings', total: targets.length, violations }))
  await shot.set({ name: 'mobile-touch-settings', viewports: ['mobile'] })
  if (violations.length > 0) throw new Error(`settings: ${violations.length} interactive target(s) under ${FLOOR}px: ${JSON.stringify(violations.slice(0, 12))}`)
})
