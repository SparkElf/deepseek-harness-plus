/**
 * Cockpit 3D/2.5D digital-twin dashboard skill carrier.
 *
 * One bundled skill travels with this package so the visual-style references, the
 * offline GeoJSON assets, the vendor-inlined self-contained examples, the engineering
 * audit, and the intranet fusion profile are versioned together. The plugin owns only
 * the skill registration; every resource resolves relative to the skill directory
 * through `resourceBase`, and `path` lets the skill center open the detail panel from
 * the published package.
 *
 * @module @sparkelf/dsh-cockpit-3d-generator
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { BUNDLED_SKILL_RANK } from '@deepseek-ai/dsh-skill'

export const name = 'cockpit-3d-generator'
export const inject = ['skills']

/** The skill directory name under `skills/`, equal to the skill name. */
const SKILL_DIR = 'cockpit-3d-generator'

/** Catalog trigger text; repeats the SKILL.md frontmatter description. */
const DESCRIPTION = 'Design and generate single-file, interactive 100vh 3D and 2.5D digital twin cockpit dashboards (HTML/Three.js/Parallax/ECharts) with scenario-categorized visual styles (General + Policing), offline bundled GeoJSON assets, optional map surface textures, flexible information density, and an Agent intranet/offline fusion protocol. Use when the user asks to create a 3D or 2D dashboard, command center cockpit, digital twin big screen, spatial situation awareness screen, or data visualization cockpit (驾驶舱, 数字孪生大屏, 3D态势大屏, 2D视差驾驶舱, 指挥中心大屏). In team/intranet mode read references/intranet-local-profile.md first and follow the artifact-app-authoring publish contract; for non-spatial metric report pages use data-dashboard instead.'

/** One-line card introduction; repeats the SKILL.md frontmatter summary. */
const SUMMARY = '生成 3D/2.5D 数字孪生驾驶舱大屏（离线自包含单文件，内网融合就绪）'

/** The catalog entry for the bundled skill, resolved against the published package. */
function skillEntry() {
  const locator = new URL(`../skills/${SKILL_DIR}/SKILL.md`, import.meta.url)
  return {
    name: SKILL_DIR,
    description: DESCRIPTION,
    summary: SUMMARY,
    invocation: { modelInvocable: true, userInvocable: true },
    provider: SKILL_DIR,
    source: 'bundled',
    resourceBase: { kind: 'directory', path: fileURLToPath(new URL(`../skills/${SKILL_DIR}/`, import.meta.url)) },
    rank: BUNDLED_SKILL_RANK,
    locator,
    path: fileURLToPath(locator),
  } as const
}

/**
 * Register the cockpit skill as a bundled provider.
 * @param ctx - DSH Host context with the skill registry.
 */
export function apply(ctx: Context): void {
  const entry = skillEntry()
  ctx.skills.registerProvider(() => ({
    name: SKILL_DIR,
    list: () => Promise.resolve([entry]),
    async get() {
      return { ...entry, content: await readFile(entry.locator, 'utf8') }
    },
  }))
}