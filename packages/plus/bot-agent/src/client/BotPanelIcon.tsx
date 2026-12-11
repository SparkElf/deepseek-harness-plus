/**
 * The sidebar's Agents glyph: the lucide `Bot` mark from the offline
 * `lucide-react` dependency, sharing the lucide stroke family LobeHub uses for
 * functional icons. Colour follows `currentColor`; the stroke weight matches the
 * official filled sidebar glyphs, and the edge comes from the sidebar seat.
 *
 * @module @sparkelf/dsh-bot-agent/client/BotPanelIcon
 */
import type { ReactNode } from 'react'
import { Bot } from 'lucide-react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'

/**
 * Render the glyph at the size the sidebar asks for.
 * @param props - the sidebar's icon share.
 * @returns the icon element.
 */
export function BotPanelIcon({ size }: PropsRuntime<'sidebar.panellist'>): ReactNode {
  // Official rail glyphs are 16-viewBox with non-scaling 1px stroke; lucide is
  // 24-viewBox scaled, so strokeWidth must be 24/edge to render the same 1px.
  // The bot glyph's bbox is shorter than the rail family's, hence edge +2.
  const edge = (size ?? 18) + 2
  return <Bot size={edge} strokeWidth={24 / edge} />
}
