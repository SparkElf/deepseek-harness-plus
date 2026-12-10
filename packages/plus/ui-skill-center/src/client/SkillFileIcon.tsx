/**
 * One skill's icon: the served package artwork when the host provides one,
 * otherwise the semantic mark. The kind resolver and the gradient logo artwork
 * are shared with the bot scope selector through ui-primitives' SemanticFileIcon
 * source, so the same name wears the same mark on every surface; this wrapper
 * keeps the skill center's own row data attribute and icon ground. A package
 * image that fails to load returns the position to the semantic mark.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillFileIcon
 */
import { useId, useState, type ReactNode } from 'react'
import { FileTypeIcon, semanticFileKind, type SemanticFileKind } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SkillCategory } from './categories.ts'
import { SKILL_LOGO_ARTWORK } from './skill-icon-artwork.ts'
import css from './SkillFileIcon.module.css'

/** The semantic icon kinds a skill row can show; shared with the primitives resolver. */
export type SkillFileKind = SemanticFileKind

/**
 * Resolve one skill's semantic icon kind through the shared needle table.
 * @param name - the skill name; matching is lowercase substring.
 * @param category - the skill's resolved market category.
 * @param description - optional routing description for the second pass.
 * @returns the icon kind for the row and detail head.
 */
export function skillFileKind(name: string, category: SkillCategory, description?: string): SkillFileKind {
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
 * @param props - name, category, description, edge size, optional accessible name, and optional package artwork.
 * @returns the package artwork or the colored file/logo body on a transparent ground, with no outer tile.
 */
export function SkillFileIcon({ name, category, description, size, label, artwork }: SkillFileIconProps): ReactNode {
  const kind = skillFileKind(name, category, description)
  const instanceId = `ski${useId().replace(/[^\w-]/g, '')}`
  const [failedArtwork, setFailedArtwork] = useState<string>()
  const showArtwork = artwork !== undefined && artwork !== '' && artwork !== failedArtwork
  let body: ReactNode
  if (showArtwork) {
    body = <img className={css.artwork} src={artwork} width={size} height={size} alt="" onError={() => { setFailedArtwork(artwork) }} />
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
            width={size}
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
      data-skill-file-icon={kind}
      {...showArtwork ? { 'data-skill-artwork': 'package' } : {}}
      style={{ width: size, height: size }}
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
    >
      {body}
    </span>
  )
}
