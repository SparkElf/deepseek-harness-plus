/** Viewport-width queries shared by components that select behavior, not styles. */

/**
 * Media query for the narrow layout below the shell's 768px sidebar-drawer
 * breakpoint (`SIDEBAR_DRAWER_BREAKPOINT` in ui-layout); client styles use the
 * matching `@media (max-width: 767px)` rule.
 */
export const NARROW_VIEWPORT_QUERY = '(max-width: 767px)'

/**
 * Whether the page currently matches the narrow layout viewport.
 * Use it for structural or behavioral choices that CSS cannot express, such as
 * which menu actions to offer; style-only differences belong in `@media`.
 * Environments without `matchMedia` (jsdom) answer false.
 * @returns whether the viewport is narrower than the shell's drawer breakpoint.
 */
export function isNarrowViewport(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia(NARROW_VIEWPORT_QUERY).matches
}
