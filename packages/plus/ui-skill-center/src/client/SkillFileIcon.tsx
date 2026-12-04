/**
 * One skill's semantic icon, drawn from the DSH icon families instead of a
 * creature avatar: document kinds (markdown, spreadsheet, pdf, slides, code,
 * git, web) delegate to the shared primitives file artwork (rounded body,
 * white fold, white type mark); functional kinds (chart, cloud, search,
 * shield, pen) stroke a white lucide-style glyph over the dark hairline tile
 * the row avatars used. The glyph paths for the functional kinds come from the
 * category color table; the chart bars are drawn here.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillFileIcon
 */
import type { ReactNode } from 'react'
import { FileTypeIcon } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { CATEGORY_META, type SkillCategory } from './categories.ts'

/** The semantic icon kinds a skill row can show. */
export type SkillFileKind =
  | 'excel' | 'markdown' | 'pdf' | 'ppt' | 'code' | 'git' | 'html'
  | 'chart' | 'cloud' | 'search' | 'shield' | 'design'

/** Functional kinds stroke their glyph over the dark tile instead of a document body. */
type FunctionalKind = 'chart' | 'cloud' | 'search' | 'shield' | 'design'

const FUNCTIONAL_GLYPHS: Record<FunctionalKind, string> = {
  chart: 'M7 17h10M9.5 17v-4M12.5 17v-7M15.5 17v-5',
  cloud: CATEGORY_META.devops.glyph,
  search: CATEGORY_META.search.glyph,
  shield: CATEGORY_META.security.glyph,
  design: CATEGORY_META.design.glyph,
}

/**
 * Resolve one skill's semantic icon kind. Name tokens win over the category so
 * a spreadsheet or pdf skill keeps its document mark in any category; the
 * category covers the rest, and an unclassified skill is a Markdown document.
 * @param name - the skill name; matching is lowercase substring.
 * @param category - the skill's resolved market category.
 * @returns the icon kind for the row and detail head.
 */
export function skillFileKind(name: string, category: SkillCategory): SkillFileKind {
  const n = name.toLowerCase()
  if (n.includes('pdf')) return 'pdf'
  if (n.includes('excel') || n.includes('xlsx') || n.includes('csv') || n.includes('spreadsheet') || n.includes('表格')) return 'excel'
  if (n.includes('chart') || n.includes('dashboard') || n.includes('看板')) return 'chart'
  if (n.includes('ppt') || n.includes('slide') || n.includes('deck') || n.includes('pitch') || n.includes('morph') || n.includes('幻灯')) return 'ppt'
  if (n.includes('git')) return 'git'
  if (n.includes('cloud')) return 'cloud'
  switch (category) {
    case 'data': return 'excel'
    case 'coding': return 'code'
    case 'devops': return 'cloud'
    case 'search': return 'search'
    case 'security': return 'shield'
    case 'design': return 'design'
    case 'browser': return 'html'
    case 'git': return 'git'
    default: return 'markdown'
  }
}

/** Props of one skill-icon render. */
export interface SkillFileIconProps {
  /** Skill name; drives the name-token overrides. */
  name: string
  /** Resolved market category; drives the remaining kinds. */
  category: SkillCategory
  /** Edge length in pixels. */
  size: number
  /** Accessible name; omitted renders a decorative mark. */
  label?: string | undefined
}

/**
 * Render the skill's semantic icon.
 * @param props - name, category, edge size, and optional accessible name.
 * @returns the file artwork for document kinds, the glyph tile for functional kinds.
 */
export function SkillFileIcon({ name, category, size, label }: SkillFileIconProps): ReactNode {
  const kind = skillFileKind(name, category)
  switch (kind) {
    case 'excel':
    case 'markdown':
    case 'pdf':
    case 'ppt':
    case 'code':
    case 'git':
    case 'html':
      return <FileTypeIcon kind={kind} size={size} />
    default:
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          role={label === undefined ? undefined : 'img'}
          aria-label={label}
          aria-hidden={label === undefined ? true : undefined}
          style={{ display: 'block', flex: 'none' }}
          data-skill-file-icon={kind}
        >
          <rect
            x="0.5"
            y="0.5"
            width="23"
            height="23"
            rx="6"
            style={{ fill: 'var(--dsw-alias-bg-layer-2)', stroke: 'var(--dsw-alias-border-l2)' }}
            strokeWidth={24 / size}
          />
          <g transform="translate(12 12) scale(0.78) translate(-12 -12)">
            <path
              d={FUNCTIONAL_GLYPHS[kind]}
              fill="none"
              stroke="var(--dsw-static-neutral-00)"
              strokeOpacity="0.96"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </svg>
      )
  }
}
