/**
 * One skill's semantic icon, rendered as the colored logo body itself on a
 * transparent ground — no outer tile, border, or background block. Document
 * kinds (markdown, spreadsheet, pdf, slides, Word, web) and the TypeScript /
 * JavaScript brand squares delegate to the shared primitives file artwork;
 * the remaining kinds (docker, python, shell, git, chart, cloud, search,
 * shield, pen, office, form, book, plugin, layout, memory) are logo-style
 * marks whose graphic body carries the colors. An explicit ordered needle
 * table over the skill name, then its description, then the category resolves
 * the kind, so a spreadsheet never stands in for a layout or knowledge-base
 * skill.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillFileIcon
 */
import { useId, type ReactNode } from 'react'
import { FileTypeIcon } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SkillCategory } from './categories.ts'
import { SKILL_LOGO_ARTWORK } from './skill-icon-artwork.ts'
import css from './SkillFileIcon.module.css'

/** The semantic icon kinds a skill row can show. */
export type SkillFileKind =
  | 'excel' | 'markdown' | 'pdf' | 'ppt' | 'word' | 'code' | 'git' | 'html'
  | 'docker' | 'python' | 'typescript' | 'javascript' | 'shell'
  | 'chart' | 'cloud' | 'search' | 'shield' | 'design'
  | 'office' | 'form' | 'book' | 'plugin' | 'layout' | 'memory' | 'component'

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
  ['component', ['genui', '组件']],
  ['layout', ['layout', 'personalized', 'pages', '布局']],
  ['book', ['knowledge', '知识库', 'kb', 'book']],
  ['plugin', ['plugin', '插件']],
  ['memory', ['memory', '记忆', 'guardian']],
  ['markdown', ['academic', 'paper', '论文']],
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
 * @returns the colored file artwork or logo body on a transparent ground, with no outer tile.
 */
export function SkillFileIcon({ name, category, description, size, label }: SkillFileIconProps): ReactNode {
  const kind = skillFileKind(name, category, description)
  const instanceId = `ski${useId().replace(/[^\w-]/g, '')}`
  let body: ReactNode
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
  return (
    <span
      className={css.icon}
      data-skill-file-icon={kind}
      style={{ width: size, height: size }}
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
    >
      {body}
    </span>
  )
}
