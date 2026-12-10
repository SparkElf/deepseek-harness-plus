/**
 * Icon-library manifest and asset integrity: every asset records its source,
 * license, and SHA-256; the committed file matches the recorded hash; brand
 * assets carry the trademark policy; the skill mapping covers the skill-center
 * inventory; and the package publishes the library and the client brand assets.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const PKG = dirname(dirname(fileURLToPath(import.meta.url)))
const LIB = join(PKG, 'icon-library')
const manifest = JSON.parse(readFileSync(join(LIB, 'manifest.json'), 'utf8'))
const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex')

describe('icon-library manifest', () => {
  it('records source, license, hash, and byte size for every asset', () => {
    expect(manifest.assets.length).toBeGreaterThan(0)
    for (const a of manifest.assets) {
      expect(a.file, a.id).toBeTruthy()
      expect(a.source, a.file).toBeTruthy()
      expect(a.license, a.file).toBeTruthy()
      expect(a.sha256, a.file).toMatch(/^[0-9a-f]{64}$/)
      expect(a.bytes, a.file).toBeGreaterThan(0)
      expect(manifest.sources[a.source], a.source).toBeTruthy()
    }
  })

  it('matches every committed asset file to its recorded hash and size', () => {
    for (const a of manifest.assets) {
      const p = join(LIB, a.file)
      expect(existsSync(p), a.file).toBe(true)
      expect(sha(p), a.file).toBe(a.sha256)
      expect(readFileSync(p).length, a.file).toBe(a.bytes)
    }
  })

  it('lists every brands/ and gradients/ file in the manifest exactly once', () => {
    const files = [
      ...readdirSync(join(LIB, 'brands')).map(f => `brands/${f}`),
      ...readdirSync(join(LIB, 'gradients')).map(f => `gradients/${f}`),
    ]
    const listed = manifest.assets.map((a: { file: string }) => a.file)
    expect(new Set(listed).size).toBe(listed.length)
    expect([...listed].sort()).toEqual([...files].sort())
  })

  it('keeps brand assets self-contained SVG geometry under the icon cap', () => {
    for (const a of manifest.assets) {
      const svg = readFileSync(join(LIB, a.file), 'utf8')
      expect(svg.startsWith('<svg'), a.file).toBe(true)
      expect(svg, a.file).not.toMatch(/<script|<image|foreignObject|<style|onload=/i)
      expect(a.bytes, a.file).toBeLessThanOrEqual(256 * 1024)
    }
  })

  it('discloses the trademark nominative-use policy and per-brand provenance', () => {
    expect(manifest.trademarkPolicy).toMatch(/nominative/i)
    const brands = manifest.assets.filter((a: { kind: string }) => a.kind === 'brand')
    expect(brands.length).toBeGreaterThan(0)
    for (const b of brands) {
      expect(b.brand, b.file).toBeTruthy()
      expect(b.url, b.file).toBeTruthy()
      if (b.license === 'trademark-nominative') expect(b.note || b.adaptation, b.file).toBeTruthy()
    }
  })

  it('maps the connector and ego brand skills to their brand logos', () => {
    const bySkill = new Map<string, string>()
    for (const a of manifest.assets) for (const s of a.skills ?? []) bySkill.set(s, a.file)
    expect(bySkill.get('dingtalk')).toBe('brands/dingtalk.svg')
    expect(bySkill.get('feishu')).toBe('brands/feishu.svg')
    expect(bySkill.get('wecom')).toBe('brands/wecom.svg')
    expect(bySkill.get('tencent-meeting')).toBe('brands/tencent-meeting.svg')
    expect(bySkill.get('ego-browser')).toBe('brands/ego-lite.svg')
  })
})

describe('icon-library publication', () => {
  const pkg = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'))

  it('publishes the library and the client brand assets in files', () => {
    expect(pkg.files).toContain('icon-library/**')
    expect(pkg.files).toContain('lib/assets')
    expect(pkg.exports['./assets/*']).toBe('./lib/assets/*')
  })

  it('keeps the client brand assets in sync with the library brands', () => {
    const clientBrands = join(PKG, 'src/client/assets/brands')
    for (const a of manifest.assets.filter((x: { kind: string }) => x.kind === 'brand')) {
      const name = a.file.split('/')[1]
      const client = join(clientBrands, name)
      expect(existsSync(client), name).toBe(true)
      expect(sha(client), name).toBe(a.sha256)
    }
  })

  it('places a per-skill icon for every package skill in the mapping', () => {
    const pkgSkills = [
      ['packages/connector/dingtalk/skills/dingtalk', 'brands/dingtalk.svg'],
      ['packages/connector/feishu/skills/feishu', 'brands/feishu.svg'],
      ['packages/connector/wecom/skills/wecom', 'brands/wecom.svg'],
      ['packages/connector/tencent-meeting/skills/tencent-meeting', 'brands/tencent-meeting.svg'],
      ['downstream/packages/plugins/officecli/skills/data-dashboard', 'gradients/data-dashboard.svg'],
      ['downstream/packages/plugins/data-insight/skills/data-insight-analysis', 'gradients/data-insight-analysis.svg'],
      ['downstream/packages/plugins/frontend-dev-skills/skills/design-md-spec', 'gradients/design-md-spec.svg'],
      ['downstream/packages/plugins/frontend-dev-skills/skills/extract-design-md', 'gradients/extract-design-md.svg'],
      ['downstream/packages/plugins/frontend-dev-skills/skills/modern-web-guidance', 'gradients/modern-web-guidance.svg'],
    ] as const
    const repo = dirname(dirname(dirname(PKG)))
    for (const [rel, asset] of pkgSkills) {
      const icon = join(repo, rel, 'icon.svg')
      expect(existsSync(icon), rel).toBe(true)
      expect(sha(icon), rel).toBe(sha(join(LIB, asset)))
    }
  })
})