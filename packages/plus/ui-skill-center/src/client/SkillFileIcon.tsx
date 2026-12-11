/**
 * One skill's icon: the served package artwork when the host provides one,
 * then a brand logo when the skill name carries a brand token, otherwise the
 * semantic mark. The kind resolver and the gradient logo artwork are shared
 * with the bot scope selector through ui-primitives' SemanticFileIcon source,
 * so the same name wears the same mark on every surface; this wrapper keeps the
 * skill center's own row data attribute and icon ground. A package image that
 * fails to load returns the position to the brand or semantic mark. Every mark
 * body contain-fits into the file-document baseline box (the office document
 * glyph's visible width at full requested height), so no row's icon reads as a
 * proportionally shrunk file icon.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillFileIcon
 */
import { useId, useState, type ReactNode } from 'react'
import { FileTypeIcon, semanticFileKind, type SemanticFileKind } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SkillCategory } from './categories.ts'
import { SKILL_LOGO_ARTWORK } from './skill-icon-artwork.ts'
import { BRAND_ASSETS, skillBrand } from './skill-brand.ts'
import css from './SkillFileIcon.module.css'

/** The semantic icon kinds a skill row can show; shared with the primitives resolver. */
export type SkillFileKind = SemanticFileKind

/**
 * The skill center's own kind overrides, applied before the shared resolver.
 *
 * The shared needle table routes a git-workflow skill to a document or code badge
 * when its routing description mentions code or prose before any git token, so a
 * push/release/PR skill loses the gradient git logo. These name needles keep the
 * git workflow on its gradient mark. The table is owned here, not in the shared
 * primitives resolver, which the bot scope selector reads unchanged.
 */
const SKILL_KIND_OVERRIDES: readonly (readonly [SkillFileKind, readonly string[]])[] = [
  ['git', ['dataops-push', 'release-pr', 'stacked-pr', 'pre-push', 'pull-request']],
]

/**
 * Visible width of the file-document glyph per requested edge: the document body
 * spans x 1.60913–26.3909 of the 28-unit viewBox shared by `FileTypeIcon` and the
 * office document artwork, at full height. Every other mark contain-fits into
 * this baseline box so no icon reads as a scaled-down file icon: at most the
 * file glyph's width and height, touching at least one of the two edges.
 */
const FILE_GLYPH_WIDTH_RATIO = (26.3909 - 1.60913) / 28

/**
 * Resolve one skill's semantic icon kind: the skill center's own override needles
 * first, then the shared needle table over name, description, and category.
 * @param name - the skill name; matching is lowercase substring.
 * @param category - the skill's resolved market category.
 * @param description - optional routing description for the second pass.
 * @returns the icon kind for the row and detail head.
 */
export function skillFileKind(name: string, category: SkillCategory, description?: string): SkillFileKind {
  const lower = name.toLowerCase()
  for (const [kind, needles] of SKILL_KIND_OVERRIDES) {
    if (needles.some(needle => lower.includes(needle))) return kind
  }
  return semanticFileKind(name, category, description)
}

/** Props of one skill-icon render. */
export interface SkillFileIconProps {
  /** Skill name; drives the first needle pass. */
  name: string
  /** Resolved market category; drives the fallback. */
  category: SkillCategory
  /** Optional routing description; drives the second needle pass. */
  description?: string | undefined
  /** Edge length in pixels. */
  size: number
  /** Accessible name; omitted renders a decorative mark. */
  label?: string | undefined
  /** Served package artwork data URL; renders in place of the semantic mark, which returns if the image fails to load. */
  artwork?: string | undefined
}

/**
 * Render the skill's icon in the colored square-icon family.
 *
 * Resolution order: the served skill/package artwork, then a brand logo whose
 * name token matches before any description needle (so a connector skill is never
 * mistaken for a document badge), then the semantic kind. The brand and semantic
 * marks both draw on a transparent ground with no outer tile. The mark body box is
 * the file-document baseline box; the file artwork itself keeps the requested edge
 * and already fills that box exactly.
 * @param props - name, category, description, edge size, optional accessible name, and optional package artwork.
 * @returns the package artwork, brand logo, or colored file/logo body on a transparent ground.
 */
export function SkillFileIcon({ name, category, description, size, label, artwork }: SkillFileIconProps): ReactNode {
  const kind = skillFileKind(name, category, description)
  const brand = skillBrand(name)
  const instanceId = `ski${useId().replace(/[^\w-]/g, '')}`
  const [failedArtwork, setFailedArtwork] = useState<string>()
  const showArtwork = artwork !== undefined && artwork !== '' && artwork !== failedArtwork
  const brandAsset = brand === undefined ? undefined : BRAND_ASSETS[brand]
  // The mark body contain-fits into the file-document baseline box; the transparent
  // ground keeps the requested square edge so row layout and centers stay unchanged.
  const baseWidth = size * FILE_GLYPH_WIDTH_RATIO
  let body: ReactNode
  let mark: string = kind
  if (showArtwork) {
    body = <img className={css.artwork} src={artwork} width={baseWidth} height={size} alt="" onError={() => { setFailedArtwork(artwork) }} />
  } else if (brand !== undefined && brandAsset !== undefined) {
    mark = brand
    body = <img className={css.artwork} src={brandAsset} width={baseWidth} height={size} alt="" />
  } else {
    switch (kind) {
      case 'excel':
      case 'markdown':
      case 'pdf':
      case 'ppt':
      case 'word':
      case 'html':
      case 'typescript':
      case 'javascript':
        body = <FileTypeIcon kind={kind} size={size} />
        break
      case 'code':
        body = <FileTypeIcon kind={kind} size={size} className={css.codeIndigo} />
        break
      default:
        body = (
          <svg
            width={baseWidth}
            height={size}
            viewBox={SKILL_LOGO_ARTWORK[kind].viewBox}
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden
            dangerouslySetInnerHTML={{ __html: SKILL_LOGO_ARTWORK[kind].markup.replaceAll('__ID__', instanceId) }}
          />
        )
    }
  }
  return (
    <span
      className={css.icon}
      data-skill-file-icon={mark}
      {...showArtwork ? { 'data-skill-artwork': 'package' } : brandAsset !== undefined ? { 'data-skill-brand': brand } : {}}
      style={{ width: size, height: size }}
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
    >
      {body}
    </span>
  )
}