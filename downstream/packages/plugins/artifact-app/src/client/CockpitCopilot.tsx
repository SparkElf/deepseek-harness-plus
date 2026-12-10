/**
 * React mount shell for the cockpit copilot core.
 *
 * Renders nothing itself: the core builds the overlay DOM inside the viewer's
 * positioned container and gates every listener on the artifact's aiCopilot meta.
 * The ask URL rides the document's per-tab mount prefix through tabUrl.
 *
 * @module client/CockpitCopilot
 */

import { useEffect, useRef, type RefObject } from 'react'
import { mountCockpitCopilot } from './copilot/core.ts'
import { tabUrl } from './tab-url.ts'

/** Props of the copilot mount shell. */
export interface CockpitCopilotProps {
  /** The cockpit iframe the core reads provenance from. */
  frameRef: RefObject<HTMLIFrameElement | null>
  /** The positioned container the overlay lives in. */
  containerRef: RefObject<HTMLDivElement | null>
  /** Cockpit (or preview draft) id. */
  artifactId: string
  /** WebMCP registerTool switch from the host config; default off. */
  webMcp?: boolean
}

/**
 * Mount the copilot core over one cockpit viewer.
 * @param props - frame/container refs, artifact id and the WebMCP switch.
 */
export function CockpitCopilot({ frameRef, containerRef, artifactId, webMcp = false }: CockpitCopilotProps) {
  const askUrlRef = useRef(tabUrl('/dsh-artifact-app/ask'))
  useEffect(() => {
    const frame = frameRef.current
    const container = containerRef.current
    if (frame === null || container === null) return undefined
    return mountCockpitCopilot({ frame, container, artifactId, askUrl: askUrlRef.current, webMcp })
  }, [frameRef, containerRef, artifactId, webMcp])
  return null
}