/**
 * Package-local glyphs for controls whose primitives icon has no stable name.
 *
 * The shell owns `@deepseek-ai/dsh-client-ui-primitives`, and its icon exports
 * are renamed between releases (`IconLinkOutline16` in one, `IconLinkOutline`
 * and `IconLinkOutlineRegular` in the next). A client plugin is loaded against
 * whatever primitives the running shell bundles, so a missing export reaches
 * React as an undefined component and unmounts the whole slot. These two
 * glyphs are drawn here instead of imported so the connector tab and the
 * dialog close control render on every shell that mounts the plugin.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/glyphs
 */
import type { ReactNode } from 'react'

/**
 * The close glyph shared by the dialog header and the search clear control.
 * @param props.size - rendered edge length in pixels.
 * @returns a current-color SVG.
 */
export function CloseGlyph({ size = 14 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

/**
 * The back chevron on the connector detail page.
 * @param props.size - rendered edge length in pixels.
 * @returns a current-color SVG.
 */
export function BackGlyph({ size = 14 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" data-back-glyph>
      <path d="M10 3 5 8l5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * The external-link mark beside a connector website value.
 * @param props.size - rendered edge length in pixels.
 * @returns a current-color SVG.
 */
export function ExternalGlyph({ size = 12 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" data-external-glyph>
      <path d="M6 3H3v10h10v-3M9 3h4v4M13 3 7.5 8.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
