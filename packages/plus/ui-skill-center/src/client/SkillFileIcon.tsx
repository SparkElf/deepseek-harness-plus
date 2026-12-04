/**
 * One skill's semantic icon, all in the colored square-icon family: document
 * and tool kinds (markdown, spreadsheet, pdf, slides, Word, code languages,
 * git, docker, web) delegate to the shared primitives file artwork (colored
 * body or square mark, white fold/type mark); the remaining functional kinds
 * (chart, cloud, search, shield, pen, office, form, book, plugin, layout) draw
 * a white lucide-style glyph over a saturated hue tile, the same recipe the
 * category tiles used. An explicit ordered needle table over the skill name,
 * then its description, then the category resolves the kind, so a spreadsheet
 * never stands in for a layout or knowledge-base skill.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillFileIcon
 */
import type { ReactNode } from 'react'
import { FileTypeIcon } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { CATEGORY_META, type SkillCategory } from './categories.ts'
import { HueTile } from './HueTile.tsx'

/** The semantic icon kinds a skill row can show. */
export type SkillFileKind =
  | 'excel' | 'markdown' | 'pdf' | 'ppt' | 'word' | 'code' | 'git' | 'html'
  | 'docker' | 'python' | 'typescript' | 'javascript' | 'shell'
  | 'chart' | 'cloud' | 'search' | 'shield' | 'design'
  | 'office' | 'form' | 'book' | 'plugin' | 'layout'

/** Functional kinds stroke their glyph over a saturated hue tile. */
type FunctionalKind = Exclude<SkillFileKind,
  'excel' | 'markdown' | 'pdf' | 'ppt' | 'word' | 'code' | 'git' | 'html'
  | 'docker' | 'python' | 'typescript' | 'javascript' | 'shell'>

const FUNCTIONAL_GLYPHS: Record<FunctionalKind, string> = {
  chart: 'M7 17h10M9.5 17v-4M12.5 17v-7M15.5 17v-5',
  cloud: CATEGORY_META.devops.glyph,
  search: CATEGORY_META.search.glyph,
  shield: CATEGORY_META.security.glyph,
  design: CATEGORY_META.design.glyph,
  office: 'M8 8h3.5v3.5H8ZM12.5 8H16v3.5h-3.5ZM8 12.5h3.5V16H8ZM12.5 12.5H16V16h-3.5Z',
  form: 'M7.5 7h9v10h-9ZM9.5 10h5M9.5 13h3',
  book: 'M12 6.5C10 5 7.5 4.5 4.5 4.5v13c3 0 5.5.5 7.5 2 2-1.5 4.5-2 7.5-2v-13c-3 0-5.5.5-7.5 2ZM12 6.5v13',
  plugin: 'M9.5 7V3.5M14.5 7V3.5M7.5 7h9v3.5a4.5 4.5 0 0 1-9 0V7ZM12 15v5.5',
  layout: 'M7 7h10v10H7ZM7 10.5h10M10.5 10.5V17',
}

/** The category whose hue and saturation each functional tile wears. */
const FUNCTIONAL_CATEGORY: Record<FunctionalKind, SkillCategory> = {
  chart: 'data',
  cloud: 'devops',
  search: 'search',
  shield: 'security',
  design: 'design',
  office: 'coding',
  form: 'writing',
  book: 'search',
  plugin: 'ai',
  layout: 'coding',
}

/**
 * The explicit skill→icon needle table, first match wins. Order resolves
 * overlap: a fillable Word form is a form, a Word document is the W mark, the
 * Office suite keeps its own four-square mark, and cloudflare stays a cloud
 * while docker/wsl/deploy take the docker square mark.
 */
const NEEDLE_RULES: readonly (readonly [SkillFileKind, readonly string[]])[] = [
  ['pdf', ['pdf']],
  ['form', ['word-form', '表单', 'fillable']],
  ['excel', ['excel', 'xlsx', 'csv', 'spreadsheet', '表格', 'financial']],
  ['word', ['word', 'docx', '公文']],
  ['office', ['office']],
  ['ppt', ['ppt', 'slide', 'deck', 'pitch', 'morph', '幻灯']],
  ['chart', ['chart', 'dashboard', '看板']],
  ['git', ['git', 'github', 'branch']],
  ['cloud', ['cloud', 'cloudflare']],
  ['docker', ['docker', 'wsl', 'deploy', 'devops', '运维', '部署', '容器']],
  ['python', ['python']],
  ['typescript', ['typescript']],
  ['javascript', ['javascript']],
  ['shell', ['shell', 'bash']],
  ['layout', ['genui', '组件', 'layout', 'personalized', 'pages', '布局']],
  ['book', ['knowledge', '知识库', 'kb', 'book']],
  ['plugin', ['plugin', '插件']],
  ['markdown', ['memory', '记忆', 'academic', 'paper', '论文']],
  ['search', ['search', '检索', '搜索', 'rag', 'retrieval']],
  ['shield', ['security', '安全', '权限', 'credential', 'guard', 'secret']],
  ['design', ['design', '设计', '美化', 'pen', 'theme']],
  ['html', ['browser', '浏览器', 'cdp', 'playwright']],
  ['code', ['code', 'coding', '编程', '代码', 'refactor', 'debug', 'terminal']],
]

function matchNeedles(text: string): SkillFileKind | null {
  for (const [kind, needles] of NEEDLE_RULES) {
    if (needles.some(needle => text.includes(needle))) return kind
  }
  return null
}

/**
 * Resolve one skill's semantic icon kind: name needles first, then description
 * needles, then the category, then the Markdown document every skill ships as.
 * @param name - the skill name; matching is lowercase substring.
 * @param category - the skill's resolved market category.
 * @param description - optional routing description for the second pass.
 * @returns the icon kind for the row and detail head.
 */
export function skillFileKind(name: string, category: SkillCategory, description?: string): SkillFileKind {
  const byName = matchNeedles(name.toLowerCase())
  if (byName !== null) return byName
  if (description !== undefined) {
    const byDescription = matchNeedles(description.toLowerCase())
    if (byDescription !== null) return byDescription
  }
  switch (category) {
    case 'data': return 'excel'
    case 'coding': return 'code'
    case 'devops': return 'docker'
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
}

/**
 * Render the skill's semantic icon in the colored square-icon family.
 * @param props - name, category, description, edge size, and optional accessible name.
 * @returns the colored file artwork for document/tool kinds, the hue tile for functional kinds.
 */
export function SkillFileIcon({ name, category, description, size, label }: SkillFileIconProps): ReactNode {
  const kind = skillFileKind(name, category, description)
  switch (kind) {
    case 'excel':
    case 'markdown':
    case 'pdf':
    case 'ppt':
    case 'word':
    case 'code':
    case 'git':
    case 'html':
    case 'docker':
    case 'python':
    case 'typescript':
    case 'javascript':
    case 'shell':
      return <FileTypeIcon kind={kind} size={size} />
    default: {
      const meta = CATEGORY_META[FUNCTIONAL_CATEGORY[kind]]
      return (
        <span data-skill-file-icon={kind} style={{ display: 'block', flex: 'none' }}>
          <HueTile hue={meta.hue} sat={meta.sat} glyph={FUNCTIONAL_GLYPHS[kind]} size={size} label={label} />
        </span>
      )
    }
  }
}
