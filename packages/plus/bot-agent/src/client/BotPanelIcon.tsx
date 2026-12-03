/**
 * The sidebar's Agents glyph, from the shared primitives library so the row
 * matches every other sidebar entry.
 *
 * @module @sparkelf/dsh-bot-agent/client/BotPanelIcon
 */
import type { ReactNode } from 'react'
import { IconAgentPresetOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'

/**
 * Render the glyph at the size the sidebar asks for.
 * @param props - the sidebar's icon share.
 * @returns the icon element.
 */
export function BotPanelIcon({ size }: PropsRuntime<'sidebar.panellist'>): ReactNode {
  return <IconAgentPresetOutlineRegular size={size} />
}
