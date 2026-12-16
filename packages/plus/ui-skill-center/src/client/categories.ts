/**
 * Skill category color table: each category owns a hue and a lucide-style
 * 24×24 stroke glyph drawn white over a gradient tile. Self-written and
 * offline-safe; the classification palette behind the skill center's market
 * rows, following the Plus design reference (category → hue + icon).
 *
 * A skill's category comes from its explicit `category` frontmatter when it
 * declares one, otherwise from keyword classification over the name and the
 * routing text, otherwise `general` (slate). No LobeHub application code is
 * copied; the hues and glyph paths here are original.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/categories
 */

import type { SkillCenterLocaleKey } from './locales.ts'

/**
 * The reader-facing source label key for a host source level. The panel shows
 * a source name, never the raw level or the discovery root path; group headers
 * reuse the same mapping because the host keys groups by level.
 * @param level - the skill's source level as the list route served it.
 * @returns the locale key naming the source; unrecognized levels read as custom.
 */
export function sourceLabelKey(level: string): SkillCenterLocaleKey {
  if (level === 'bundled') return 'detail.sourceBundled'
  if (level === 'user-dsh' || level === 'user-agents') return 'detail.sourceUser'
  if (level === 'project-dsh') return 'detail.sourceProject'
  if (level === 'project-agents') return 'detail.sourceRepository'
  if (level === 'runtime') return 'detail.sourceRuntime'
  return 'detail.sourceCustom'
}

/**
 * The discovery-root path hint shown beside a group title so two user roots
 * (and the two project roots) stay distinguishable. Absent for bundled/runtime.
 * @param level - the group key / source level.
 * @returns the locale key for the path hint, or undefined when the group has no path.
 */
export function sourcePathKey(level: string): SkillCenterLocaleKey | undefined {
  if (level === 'user-dsh') return 'group.pathUserDsh'
  if (level === 'user-agents') return 'group.pathUserAgents'
  if (level === 'project-dsh') return 'group.pathProjectDsh'
  if (level === 'project-agents') return 'group.pathProjectAgents'
  if (level === 'custom') return 'group.pathCustom'
  return undefined
}

/** The market categories, each owning a hue and a glyph in the color table. */
export type SkillCategory =
  | 'ai' | 'coding' | 'git' | 'devops' | 'search'
  | 'security' | 'data' | 'writing' | 'design' | 'browser' | 'general'

/** One category's tile appearance: a hue, a saturation, and a 24×24 white stroke glyph. */
export interface CategoryMeta {
  /** Tile hue in degrees. */
  hue: number
  /** Tile saturation percent; `general` drops it to read as slate. */
  sat: number
  /** SVG path data stroked white over the tile in a 24×24 viewBox. */
  glyph: string
}

/**
 * Category → hue + glyph color table (ai purple, coding indigo, git orange,
 * devops cyan, search blue, security green, data teal, writing amber, design
 * magenta, browser sky, general slate). Glyphs are self-written lucide-style
 * stroke paths.
 */
export const CATEGORY_META: Record<SkillCategory, CategoryMeta> = {
  ai: { hue: 270, sat: 70, glyph: 'M12 4l1.9 5.6L19.5 12l-5.6 1.9L12 19.5l-1.9-5.6L4.5 12l5.6-1.9L12 4ZM18.5 4.5v3M17 6h3' },
  coding: { hue: 222, sat: 72, glyph: 'M9 7l-5 5 5 5M15 7l5 5-5 5' },
  git: { hue: 28, sat: 78, glyph: 'M6 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM6 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM18 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM6 8v8M18 8c0 4.5-4.5 4-9 6.5' },
  devops: { hue: 190, sat: 72, glyph: 'M7 18a4 4 0 0 1-.6-8 5.5 5.5 0 0 1 10.6-1.4A3.5 3.5 0 0 1 17 18H7Z' },
  search: { hue: 210, sat: 74, glyph: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16.5 16.5L21 21' },
  security: { hue: 140, sat: 66, glyph: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3ZM9 12l2 2 4-4' },
  data: { hue: 175, sat: 68, glyph: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3ZM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3' },
  writing: { hue: 45, sat: 80, glyph: 'M6 3h8l4 4v14H6V3ZM14 3v4h4M9 12h6M9 16h6' },
  design: { hue: 300, sat: 68, glyph: 'M4 20l4-1 11-11-3-3L5 16l-1 4ZM14 6l3 3' },
  browser: { hue: 200, sat: 74, glyph: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.5 2.5 3.5 6 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-6-3.5-9s1-6.5 3.5-9Z' },
  general: { hue: 215, sat: 12, glyph: 'M12 3l9 5-9 5-9-5 9-5ZM3 13l9 5 9-5' },
}

/** Every category in display order, for the filter pill row. */
export const CATEGORY_ORDER: readonly SkillCategory[] = [
  'ai', 'coding', 'git', 'devops', 'search', 'security', 'data', 'writing', 'design', 'browser', 'general',
]

/** Whether a string is a known category key (frontmatter values are untrusted text). */
export function isSkillCategory(value: string): value is SkillCategory {
  return Object.hasOwn(CATEGORY_META, value)
}

/**
 * Keyword classification, first match wins. Each entry lists lowercase needles
 * matched against the skill's name and routing text; the order resolves overlap
 * (a `code-review` skill is coding, a `data-dashboard` skill is data).
 */
const KEYWORDS: readonly { category: SkillCategory; needles: readonly string[] }[] = [
  { category: 'git', needles: ['git', 'github', 'branch', 'commit', 'pull request', 'merge', 'stacked-pr'] },
  { category: 'security', needles: ['security', 'credential', 'permission', 'guard', 'secret', 'sandbox', '安全', '权限', '凭据'] },
  { category: 'data', needles: ['data', 'sql', 'database', 'excel', 'xlsx', 'csv', 'dashboard', 'financial', 'analytics', 'spreadsheet', '数据', '表格', '财务'] },
  { category: 'writing', needles: ['word', 'docx', 'writing', 'paper', 'academic', 'report', 'prose', '文档', '写作', '论文', '公文', '月报'] },
  { category: 'design', needles: ['design', 'ui', 'ux', 'frontend', 'css', 'theme', 'beautif', 'pptx', 'ppt', 'slide', 'deck', 'pitch', 'morph', 'genui', 'cutout', '设计', '界面', '美化', '幻灯'] },
  { category: 'browser', needles: ['browser', 'cdp', 'playwright', 'web automation', 'gif', 'record', '浏览器', '网页', '刷课', '考试', '自动化'] },
  { category: 'devops', needles: ['devops', 'deploy', 'docker', 'kubernetes', 'supervisor', 'release', 'install', 'wsl', 'disk', 'dataops', 'closeout', 'upgrade', 'promote', '运维', '部署', '容器', '发版', '重构仓库'] },
  { category: 'search', needles: ['search', 'research', 'knowledge', 'kb', 'rag', 'retrieval', '检索', '搜索', '调研', '知识库'] },
  { category: 'coding', needles: ['code', 'coding', 'refactor', 'debug', 'lint', 'typescript', 'javascript', 'python', 'review', 'implementation', 'architecture', 'test', 'verification', '编程', '代码', '重构', '审查', '测试', '架构'] },
  { category: 'ai', needles: ['ai', 'llm', 'gpt', 'prompt', 'model', 'agent', 'memory', 'guardian', '智能', '模型', '提示', '记忆', '子代理'] },
]

/** The text one skill offers to classification: its name and every routing string. */
export interface ClassifyInput {
  name: string
  description?: string | undefined
  /** One-line frontmatter introduction, classified alongside the routing text. */
  summary?: string | undefined
  whenToUse?: string | undefined
  /** Explicit frontmatter category, when the skill declares one. */
  category?: string | undefined
  /** Translated routing text, classified alongside the English values. */
  i18n?: { title?: string; description?: string } | undefined
}

/**
 * Classify one skill into a market category.
 * @param input - the skill's name, routing text, and optional explicit category.
 * @returns the explicit category when valid, else the first keyword match, else `general`.
 */
export function classifySkill(input: ClassifyInput): SkillCategory {
  if (input.category !== undefined && isSkillCategory(input.category)) return input.category
  const haystack = [
    input.name,
    input.description ?? '',
    input.summary ?? '',
    input.whenToUse ?? '',
    input.i18n?.title ?? '',
    input.i18n?.description ?? '',
  ].join(' ').toLowerCase()
  for (const { category, needles } of KEYWORDS) {
    if (needles.some(needle => haystack.includes(needle))) return category
  }
  return 'general'
}

/**
 * Count skills per category, descending by count, dropping empty categories.
 * @param categories - the classified category of each skill, in list order.
 * @returns the present categories ordered by descending count then display order.
 */
export function categoryCounts(categories: readonly SkillCategory[]): { category: SkillCategory; count: number }[] {
  const counts = new Map<SkillCategory, number>()
  for (const category of categories) counts.set(category, (counts.get(category) ?? 0) + 1)
  return CATEGORY_ORDER
    .filter(category => (counts.get(category) ?? 0) > 0)
    .map(category => ({ category, count: counts.get(category) as number }))
    .sort((a, b) => b.count - a.count || CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
}

/**
 * Parse a GitHub repository URL into its owner and repo.
 * @param text - the user's query, possibly a github.com repository URL.
 * @returns the owner/repo pair, or undefined when the text is not a GitHub repo URL.
 */
export function parseGitHubRepo(text: string): { owner: string; repo: string; url: string } | undefined {
  const trimmed = text.trim()
  if (!/^https?:\/\//iu.test(trimmed)) return undefined
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    // A malformed URL is not a repository reference; the query stays a normal search.
    return undefined
  }
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') return undefined
  const segments = url.pathname.split('/').filter(segment => segment !== '')
  if (segments.length < 2) return undefined
  const owner = segments[0] as string
  const repo = (segments[1] as string).replace(/\.git$/u, '')
  if (!/^[\w.-]+$/u.test(owner) || !/^[\w.-]+$/u.test(repo)) return undefined
  return { owner, repo, url: `https://github.com/${owner}/${repo}` }
}
