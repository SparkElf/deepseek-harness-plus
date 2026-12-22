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

export const name = 'cockpit-generator'
export const inject = ['skills']

/** The skill directory name under `skills/`, equal to the skill name. */
const SKILL_DIR = 'cockpit-generator'

/** Catalog trigger text; repeats the SKILL.md frontmatter description. */
const DESCRIPTION = "Design and generate single-file, interactive, 100vh 2D, 2.5D and 3D digital twin cockpit dashboards (HTML/Canvas/SVG/Three.js/ECharts), with scenario-categorized visual styles (General G1\u2013G5 + Policing P1\u2013P4), offline bundled GeoJSON assets and reusable cockpit UI components (a default Nanning municipal basemap CockpitUI.nanningMap over Leaflet with EPSG:4490 and auto-refreshed token, 2D/3D administrative maps, a four-engine zoomable map facade MapLibre/Leaflet/esri-leaflet/@arcgis/core for intranet ArcGIS tile services with POI overlay, and a particle-flow standby screen with Three.js+GLSL / Canvas 2D dual tiers), optional map surface textures, flexible information density, and an Agent intranet/offline fusion protocol. Use when the user asks to create or present any map-related display \u2014 a 2D or 3D map, map dashboard/big screen, map visualization, base/administrative/GIS map, or an intranet ArcGIS tile basemap \u2014 as well as any 2D/3D dashboard, command center cockpit, digital twin big screen, spatial situation awareness screen, data visualization cockpit, or cockpit standby/idle particle animation (\u5730\u56fe\u5c55\u793a, \u5730\u56fe\u5927\u5c4f, \u5730\u56fe\u53ef\u89c6\u5316, 2D\u5730\u56fe, 3D\u5730\u56fe, \u5357\u5b81\u5730\u56fe, \u5357\u5b81\u5e95\u56fe, \u5185\u7f51\u5730\u56fe, \u8b66\u52a1\u5730\u56fe, \u884c\u653f\u533a\u5212\u5730\u56fe, \u5e95\u56fe, \u9a7e\u9a76\u8231, \u9a7e\u9a76\u8231\u751f\u6210, \u6570\u5b57\u5b6a\u751f\u5927\u5c4f, 3D\u6001\u52bf\u5927\u5c4f, 2D\u89c6\u5dee\u9a7e\u9a76\u8231, 2D\u6570\u636e\u770b\u677f, \u6307\u6325\u4e2d\u5fc3\u5927\u5c4f, \u7c92\u5b50\u5f85\u673a, \u5f85\u673a\u52a8\u753b, \u9a7e\u9a76\u8231\u7ec4\u4ef6, ArcGIS \u74e6\u7247\u5e95\u56fe, \u5185\u7f51\u5730\u56fe\u670d\u52a1, \u5168\u7403\u5b89\u5168\u6001\u52bf, \u6df1\u7a7a\u54e8\u5175, \u4ee3\u7406\u4e4b\u57ce, \u504f\u5fc3\u5e03\u5c40, Agent City, \u70ad\u9ed1\u6781\u7b80). In team/intranet mode read references/intranet-local-profile.md first and follow the artifact-app-authoring publish contract; for non-spatial metric report pages use data-dashboard instead."

/** One-line card introduction; repeats the SKILL.md frontmatter summary. */
const SUMMARY = '生成 2D/3D/2.5D 数字孪生驾驶舱大屏（离线单文件、可复用组件、内网融合就绪）'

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
