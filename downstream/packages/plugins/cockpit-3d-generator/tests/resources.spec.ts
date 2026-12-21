/**
 * Fused resource-set integrity: the shipped references, offline GeoJSON, audit
 * script, fusion profile, vendor-inlined examples, and pinned vendor manifest.
 * These checks read package files only (no Host runtime import), so they run on a
 * clean checkout without built workspace libs.
 */

import { readFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SKILL_DIR = fileURLToPath(new URL('../skills/cockpit-generator/', import.meta.url))

async function filesUnder(directory: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const path = prefix === '' ? entry.name : prefix + '/' + entry.name
    if (entry.isDirectory()) files.push(...await filesUnder(join(directory, entry.name), path))
    else files.push(path)
  }
  return files
}

describe('fused resource set completeness', () => {
  it('ships the references, offline GeoJSON, audit script, and fusion profile', async () => {
    const files = await filesUnder(SKILL_DIR)
    expect(files).toContain('SKILL.md')
    expect(files).toContain('INSTALL.md')
    expect(files).toContain('icon.svg')
    expect(files).toContain('i18n/zh.json')
    expect(files).toContain('references/intranet-local-profile.md')
    expect(files).toContain('references/install-and-intranet-fusion.md')
    expect(files).toContain('references/stage-3d-engine.md')
    expect(files).toContain('references/ui-layout-charts.md')
    expect(files).toContain('scripts/audit_cockpit.py')
    expect(files).toContain('assets/README.md')
    for (const geo of ['450100_nanning_full.geojson', '450000_guangxi_full.geojson', '100000_china_full.geojson', 'world_countries.geojson']) {
      expect(files).toContain(`assets/geojson/${geo}`)
    }
    for (const style of ['general/neo-chinese-ink', 'general/gemini-aurora-dark', 'general/celadon-ink-relief-dark', 'general/sentinel-globe-dark', 'general/agent-city-charcoal', 'policing/daylight-tactical', 'policing/palantir-monochrome', 'policing/tactical-blueprint', 'policing/satellite-ar-hud']) {
      expect(files).toContain(`references/styles/${style}.md`)
    }
  })

  it('ships 11 host-contract cockpit examples plus offline-only preview pages', async () => {
    const examplesDir = join(SKILL_DIR, 'examples')
    const all = (await readdir(examplesDir)).filter(f => f.endsWith('.html')).sort()
    const previews = ['agent_city_charcoal.html', 'component_preview.html', 'map_preview.html', 'nanning_default_map_preview.html', 'sentinel_globe_dark.html', 'tile_map_preview.html']
    expect(all).toEqual([...all.filter(f => !previews.includes(f)).sort(), ...previews].sort())
    const files = all.filter(f => !previews.includes(f)).sort()
    expect(files).toHaveLength(11)
    expect(await filesUnder(examplesDir)).toContain('README.md')
    const cdn = ['cdn.tailwindcss.com', 'cdnjs.cloudflare.com/ajax/libs/three', 'cdn.jsdelivr.net/npm/echarts', 'cdn.jsdelivr.net/npm/chart.js', 'unpkg.com/deck.gl', 'unpkg.com/lucide', 'geo.datav.aliyun.com', 'geojson.c']
    const externalTag = /<script[^>]+src\s*=\s*["']\s*(?:https?:)?\/\/|<link[^>]+href\s*=\s*["']\s*(?:https?:)?\/\/|<img[^>]+src\s*=\s*["']\s*(?:https?:)?\/\//iu
    for (const file of files) {
      const html = await readFile(join(examplesDir, file), 'utf8')
      for (const source of cdn) expect(html, `${file} leaks ${source}`).not.toContain(source)
      expect(externalTag.test(html), `${file} has an external resource tag`).toBe(false)
    }
    for (const file of previews) {
      const html = await readFile(join(examplesDir, file), 'utf8')
      expect(externalTag.test(html), `${file} has an external resource tag`).toBe(false)
    }
    for (const file of files) {
      const html = await readFile(join(examplesDir, file), 'utf8')
      expect(html, `${file} missing artifactApp marker`).toContain('window.artifactApp')
      expect(html, `${file} missing ready()`).toMatch(/artifactApp\.ready\s*\(/u)
      expect(html, `${file} missing data-slot`).toContain('data-slot="charts"')
    }
  })

  it('ships the pinned vendor manifest whose sha256 matches the committed bytes', async () => {
    const vendorDir = join(SKILL_DIR, 'vendor')
    const manifest = JSON.parse(await readFile(join(vendorDir, 'manifest.json'), 'utf8')) as {
      libs: Record<string, { version: string, dir: string, files: Record<string, { bytes: number, sha256: string }> }>
    }
    expect(Object.keys(manifest.libs).sort()).toEqual(['chart.js', 'deck.gl', 'echarts', 'echarts-gl', 'esri-leaflet', 'leaflet', 'lucide', 'maplibre-gl', 'proj4', 'proj4leaflet', 'three'])
    for (const [lib, entry] of Object.entries(manifest.libs)) {
      expect(entry.dir).toBe(`${lib}@${entry.version}`)
      for (const [target, meta] of Object.entries(entry.files)) {
        const bytes = await readFile(join(vendorDir, entry.dir, target))
        expect(bytes.length, `${lib}/${target} size`).toBe(meta.bytes)
        expect(createHash('sha256').update(bytes).digest('hex'), `${lib}/${target} sha256`).toBe(meta.sha256)
      }
    }
  })
})