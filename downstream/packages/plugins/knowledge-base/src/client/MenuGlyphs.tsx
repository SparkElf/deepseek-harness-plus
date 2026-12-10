/**
 * Glyphs for the management page's own menu rows, from the offline lucide-react
 * dependency (the same stroke family LobeHub uses). The official rail glyphs are
 * 16-viewBox with a non-scaling 1px stroke; lucide is 24-viewBox scaled, so each
 * mark sets strokeWidth = 24/edge to render the same screen weight. Colour rides
 * `currentColor`.
 *
 * @module @sparkelf/dsh-knowledge-base/client
 */

import { Home, List, ListChecks, LibraryBig, Settings, Shield, Trash2 } from 'lucide-react'

/** One rail section id, matching a selection kind. */
export type SectionKind = 'home' | 'permissions' | 'indexing' | 'trash' | 'audit' | 'settings'

/**
 * The glyph matching one rail section.
 *
 * Kept as a map rather than a switch so the menu can render a row per entry and
 * stay a single expression. The document glyph stands for Home because that is
 * what the surface holds, and it is the same mark the left sidebar uses for this
 * plugin, so the entry reads consistently in both rails.
 * @param kind - section id, matching the selection kind.
 * @param size - glyph size.
 * @returns The glyph element.
 */
export function sectionGlyph(kind: SectionKind, size?: number) {
  const edge = size ?? 16
  const props = { size: edge, strokeWidth: 24 / edge }
  if (kind === 'permissions') return <Shield {...props} />
  if (kind === 'indexing') return <List {...props} />
  if (kind === 'trash') return <Trash2 {...props} />
  if (kind === 'audit') return <ListChecks {...props} />
  if (kind === 'settings') return <Settings {...props} />
  return <Home {...props} />
}

/**
 * The brand mark at the rail's top-left.
 *
 * The same glyph the left sidebar shows for this plugin, at the shell's menu-icon
 * size rather than a rail-sized one: this row is a page header, and the sidebar's
 * own larger step belongs to the global rail rather than to a page inside it.
 * @param props - whether the rail is folded, which drops the mark to icon size.
 * @returns The brand glyph.
 */
export function KnowledgeMenuBrand(props: { folded: boolean }) {
  return <BookshelfIcon size={props.folded ? 18 : 20} />
}

/**
 * The bookshelf mark the product uses for the knowledge base in both rails.
 *
 * Three standing volumes plus a leaning one, filled rather than stroked so the
 * mark reads at rail size beside the outline neighbours; colour comes from
 * `currentColor` so the selected row tint applies without second artwork.
 * @param props - glyph edge length in pixels.
 * @returns The bookshelf glyph.
 */
export function BookshelfIcon(props: { size?: number }) {
  // Match the rail's official 1px non-scaling stroke: lucide's 24-viewBox scales,
  // so strokeWidth = 24/edge renders the same screen weight.
  const edge = props.size ?? 18
  return <LibraryBig size={edge} strokeWidth={24 / edge} />
}
