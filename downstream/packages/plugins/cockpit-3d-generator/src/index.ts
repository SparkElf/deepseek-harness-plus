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
const DESCRIPTION = 'Design and generate single-file, interactive, 100vh 2D, 2.5D and 3D digital twin cockpit dashboards (HTML/Canvas/SVG/Three.js/ECharts), with scenario-categorized visual styles (General G1–G5 + Policing P1–P4), offline bundled GeoJSON assets and reusable cockpit UI components (a default Nanning municipal basemap CockpitUI.nanningMap over Leaflet with EPSG:4490 and auto-refreshed token, 2D/3D administrative maps, a four-engine zoomable map facade MapLibre/Leaflet/esri-leaflet/@arcgis/core for intranet ArcGIS tile services with POI overlay, and a particle-flow standby screen with Three.js+GLSL / Canvas 2D dual tiers), optional map surface textures, flexible information density, and an Agent intranet/offline fusion protocol. Use when the user asks to create a 2D or 3D dashboard, command center cockpit, digital twin big screen, spatial situation awareness screen, data visualization cockpit, a cockpit standby/idle particle animation, or an intranet ArcGIS tile basemap (驾驶舱, 驾驶舱生成, 数字孪生大屏, 3D态势大屏, 2D视差驾驶舱, 2D数据看板, 指挥中心大屏, 粒子待机, 待机动画, 驾驶舱组件, ArcGIS 瓦片底图, 内网地图服务, 全球安全态势, 深空哨兵, 代理之城, 偏心布局, Agent City, 炭黑极简). In team/intranet mode read references/intranet-local-profile.md first and follow the artifact-app-authoring publish contract; for non-spatial metric report pages use data-dashboard instead.'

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
