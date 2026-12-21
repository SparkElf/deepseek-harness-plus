/**
 * Desktop-only portal return action for the workspace sidebar brand.
 *
 * The DataOps portal mounts the workspace in an iframe and owns the router. A click on the
 * sidebar brand asks the portal shell to return to its home page, but only on desktop: mobile
 * clients keep the workspace shell's own brand action (New Session or no-op).
 */
import { isMobileDevice, isNarrowViewport } from '@deepseek-ai/dsh-client-ui-primitives/client'

/** Options for installing the portal return click handler. */
export interface PortalReturnOptions {
  /** Current workspace brand name, read at click time so portal renames apply. */
  getBrandName: () => string
  /** Ask the portal shell to navigate to its home page. */
  returnToPortal: () => void
}

/**
 * Whether the client is a mobile surface: narrow viewport, mobile browser, or native shell.
 * @returns true when the sidebar brand keeps the workspace action instead of returning to the portal.
 */
export function isMobileBrandClient(): boolean {
  return isNarrowViewport()
    || isMobileDevice()
    || (globalThis as { dshNative?: unknown }).dshNative !== undefined
}

/**
 * Resolve the sidebar brand element a portal return click landed on.
 *
 * Match the brand button itself, never an ancestor that merely contains it: the sidebar wraps
 * the logo, the New Session button, and every panel row in the same container. The brand row
 * is the only interactive element with a brand/logo class that also carries the product name.
 * @param target - Click target.
 * @param brandName - Live workspace brand name.
 * @returns the brand element on desktop clicks, or undefined when the click is not a portal return.
 */
export function portalReturnBrand(target: EventTarget | null, brandName: string): Element | undefined {
  if (isMobileBrandClient()) return undefined
  if (!(target instanceof Element)) return undefined
  const interactive = target.closest('button, a')
  if (interactive === null) return undefined
  const className = typeof interactive.className === 'string' ? interactive.className : ''
  if (!/brand|logo/i.test(className)) return undefined
  const text = (interactive.textContent ?? '').trim()
  // The portal may rename the platform, so match the live name before the legacy fallback.
  if (!text.includes(brandName) && !/万相AI中台|Wanxiang AI/i.test(text)) return undefined
  return interactive
}

/**
 * Intercept desktop clicks on the sidebar brand so the portal shell returns home.
 * @param options - Brand reader and portal navigation callback.
 * @returns disposer that removes the click listener.
 */
export function installPortalReturn(options: PortalReturnOptions): () => void {
  const onLogoClick = (event: MouseEvent): void => {
    if (portalReturnBrand(event.target, options.getBrandName()) === undefined) return
    event.preventDefault()
    event.stopPropagation()
    options.returnToPortal()
  }
  document.addEventListener('click', onLogoClick, true)
  return () => document.removeEventListener('click', onLogoClick, true)
}