/**
 * Frontend development skill pack carrier.
 *
 * Four bundled skills travel with this package so the guidance corpus, the
 * extraction script, the format spec, and the official plugin artwork rules are
 * versioned together: modern web best-practice search/retrieve with an offline
 * guides fallback, design-system extraction from source code or a live URL into
 * DESIGN.md, the DESIGN.md format specification with its CLI workflow, and the
 * drawing/review guidance for official DeepSeek Harness plugin icons and feature
 * previews.
 *
 * The plugin owns only the four skill registrations. Each skill's resources
 * (guides, references, scripts, examples, icons) resolve relative to its own
 * directory through `resourceBase`, and `path` lets the skill center open the
 * detail panel from the published package.
 *
 * @module @sparkelf/dsh-frontend-dev
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { BUNDLED_SKILL_RANK } from '@deepseek-ai/dsh-skill'

export const name = 'frontend-dev-skills'
export const inject = ['skills']

/** One skill this carrier contributes, with the catalog metadata the center renders. */
interface BundledSkill {
  /** Skill directory name under `skills/`, equal to the skill name. */
  readonly dir: string
  /** Catalog trigger text; repeats the SKILL.md frontmatter description. */
  readonly description: string
  /** One-line introduction; repeats the SKILL.md frontmatter summary. */
  readonly summary: string
}

/**
 * The four skills, in the order the skill center lists them.
 *
 * The descriptions repeat the frontmatter because a catalog listing must answer
 * whether a skill applies before its content is loaded; `tests/skill.test.ts`
 * asserts the two stay in agreement.
 */
const SKILLS: readonly BundledSkill[] = [
  {
    dir: 'modern-web-guidance',
    description: 'Search tool for modern web development best practices. MANDATORY: Execute FIRST for all HTML/CSS and clientside JS tasks. Do NOT skip — web APIs evolve rapidly and training weights contain obsolete patterns.\n'
      + 'Trigger immediately for: modals/dialogs/popovers, tables, dark mode, anchor positioning, container queries, view transitions, scroll-driven animations, parallax/reveals, forms, validation, autofill, accessibility, custom selects, scrollbars, CWV (LCP, INP, CLS), content-visibility, fetch priority, image optimization, security, passkeys, HTML sanitization, web components, dates/timezones, built-in AI, WebAssembly, standard HTML/CSS/DOM in frameworks, etc.\n'
      + 'DO NOT trigger for: backend (SQL, ORMs, API routes), infra/scripts (CI/CD, Docker, Actions, Python/Go, Git), or tooling/trivial (Vite, tsconfig, ESLint, tests, copy/renames, 3P docs), etc.',
    summary: '检索现代 Web 平台最佳实践指南（214 条，离线可用）',
  },
  {
    dir: 'extract-design-md',
    description: 'Extract a comprehensive design system (DESIGN.md) directly from frontend source code — React, Vue, Svelte, Angular, plain HTML/CSS, or any web framework. Analyzes component files, stylesheets, Tailwind configs, theme definitions, and design tokens to produce a rich, Stitch-compatible design system document. Use this skill whenever the user wants to reverse-engineer a design system from an existing codebase, audit the visual language of a project, extract design tokens from source files, or understand the styling patterns in a frontend repo — even if they just say "what does this app look like?" or "pull out the design from this code." Also use this skill when the user only has a live website URL — a client site, a reference site, or a product whose code isn\'t available — and wants its design system extracted as a DESIGN.md, even if they just give the URL and say "pull the design from this site."',
    summary: '从前端源码或线上页面提取设计系统生成 DESIGN.md',
  },
  {
    dir: 'design-md-spec',
    description: 'DESIGN.md 格式规范技能：编写、校验、对比与导出设计系统文档（视觉 identity / design tokens）。\n'
      + '触发：用户要写或改 DESIGN.md、定义设计系统规范/设计 token（colors/typography/spacing/rounded/motion/components）、把品牌视觉 identity 描述成 agent 可执行的文档、校验 DESIGN.md（lint/contrast/broken-ref）、对比两版设计系统（diff）、或把 token 导出为 Tailwind/DTCG（export）。\n'
      + 'Use for: authoring or editing a DESIGN.md, describing a visual identity as a design system, design-token schema questions, linting/diffing DESIGN.md files, and exporting tokens to Tailwind v3/v4 or W3C DTCG. Do NOT trigger for extracting a design system from existing source code or a live URL — that is the `extract-design-md` skill.',
    summary: '编写/校验/对比/导出设计系统规范文档（视觉 identity 与 design tokens）',
  },
  {
    dir: 'dsh-official-plugin-artwork',
    description: 'Draw and review official DeepSeek Harness plugin icons and optional feature previews, including experimental plugins. Use for package artwork and PluginArtwork glyphs; covers official references and palettes, feature previews, package metadata gates, and designer review, and links the shared drawing rules that the `dsh-doc` skill ships. Not for toolbar or action icons.',
    summary: '绘制与评审 DSH 官方插件图标及功能预览图（含实验插件）',
  },
]

/** The catalog entry for one bundled skill, resolved against the published package. */
function skillEntry(skill: BundledSkill) {
  const locator = new URL(`../skills/${skill.dir}/SKILL.md`, import.meta.url)
  return {
    name: skill.dir,
    description: skill.description,
    summary: skill.summary,
    invocation: { modelInvocable: true, userInvocable: true },
    provider: skill.dir,
    source: 'bundled',
    resourceBase: { kind: 'directory', path: fileURLToPath(new URL(`../skills/${skill.dir}/`, import.meta.url)) },
    rank: BUNDLED_SKILL_RANK,
    locator,
    // The skill center reads a provider skill's body and file tree from this absolute
    // path; without it a Host whose skill center lacks the composed-content fallback
    // cannot open the detail panel.
    path: fileURLToPath(locator),
  } as const
}

/**
 * Register the four skills as bundled providers.
 * @param ctx - DSH Host context with the skill registry.
 */
export function apply(ctx: Context): void {
  for (const skill of SKILLS) {
    const entry = skillEntry(skill)
    ctx.skills.registerProvider(() => ({
      name: skill.dir,
      list: () => Promise.resolve([entry]),
      async get() {
        return { ...entry, content: await readFile(entry.locator, 'utf8') }
      },
    }))
  }
}
