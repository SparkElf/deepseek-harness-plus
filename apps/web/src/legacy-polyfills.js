/**
 * DOM polyfills for the chrome60 fallback bundle that core-js does not cover.
 * Loaded only through vite.config.legacy.ts's additionalLegacyPolyfills, which
 * feeds rollup without the TypeScript transform; this module stays plain JS.
 */

import { ResizeObserver } from '@juggle/resize-observer'

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = ResizeObserver
}
