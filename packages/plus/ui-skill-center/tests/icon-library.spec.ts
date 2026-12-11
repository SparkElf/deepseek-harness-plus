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
describe('icon-library tight content viewBoxes', () => {
  /**
   * Frozen canvas-measured content bounds (strokes included): every asset's viewBox
   * equals its visible content box so a contain-fit mark touches a baseline edge.
   * The office document trio (excel ships as gradients/officecli-xlsx through the
   * reuse plan) is cropped to the same document content box: its rendered size at
   * the baseline box stays the user-approved 35.40x40 at edge 40.
   */
  const EXPECTED: Record<string, string> = {
  'brands:deepseek': '0 3 24 17.75',
  'brands:dingtalk': '9.5 5 17 26',
  'brands:docker': '0 3.25 24 17.5',
  'brands:ego-lite': '36 125.5 439.5 262',
  'brands:feishu': '5 7.5 26 21',
  'brands:github': '0 0.25 24 23.5',
  'brands:linear': '4.75 4.75 26.5 26.5',
  'brands:notion': '4.25 4 27.25 28',
  'brands:obsidian': '3 0 18.75 24',
  'brands:python': '5.5 6.25 111.25 112.75',
  'brands:tencent-docs': '6 7.25 24 21.5',
  'brands:tencent-meeting': '5 11 25.75 14',
  'brands:wechat': '0 2 24 20',
  'brands:wecom': '5.5 7.5 24.75 20.75',
  'gradients:agent-experience': '6 5 26.5 24',
  'gradients:architecture-planning': '5 4 26 28',
  'gradients:baseline-worktree-failure-set-diff': '4.5 8.5 27 19',
  'gradients:chroma-key-cutout': '3.5 3.5 28 29',
  'gradients:code-review': '4.25 6.25 27.5 23.5',
  'gradients:cordis-styling-nitpicking': '5.5 5.5 25.25 25.25',
  'gradients:data-dashboard': '5 5 26 26',
  'gradients:data-insight-analysis': '4 5 30.5 26',
  'gradients:dataops-box-operations': '5.75 5 24.25 27',
  'gradients:dataops-intranet-transfer': '5.5 4.5 25 28',
  'gradients:dataops-portal-theme': '5 5 26 27.5',
  'gradients:dataops-push': '5 5 25 26',
  'gradients:dataops-web-frontend': '5 5 26 26',
  'gradients:dataops-workspace-image-customization': '6 4 24 27',
  'gradients:design-md-spec': '6 7.5 22.5 22.5',
  'gradients:design-taste-frontend': '6 7.5 22.5 22.5',
  'gradients:dsh-archive-agent-notes': '4 5 28 27',
  'gradients:dsh-base-upgrade': '7 3 22 29',
  'gradients:dsh-ci-test-reliability': '6 3 24 28.5',
  'gradients:dsh-client-ui-ux': '5 4 26 28',
  'gradients:dsh-code-review': '4.25 6.25 27.5 23.5',
  'gradients:dsh-create-upgrade-guide': '6 4 22 30',
  'gradients:dsh-cua-macos-signing': '4 4 27.5 25.5',
  'gradients:dsh-doc-writing': '6 4 22 30',
  'gradients:dsh-doc': '6 4 22 30',
  'gradients:dsh-error-handling': '6 3 24 28.5',
  'gradients:dsh-find-simplifications': '3.5 3.5 28 29',
  'gradients:dsh-merging-stacked-prs': '5 5 25 26',
  'gradients:dsh-official-plugin-artwork': '6 7.5 22.5 22.5',
  'gradients:dsh-plugin-ownership-and-distribution': '10 2.5 16 29.25',
  'gradients:dsh-pr-description': '5 5 25 26',
  'gradients:dsh-pre-push-checks': '5 5 25 26',
  'gradients:dsh-promote-deployment': '7 3 22 29',
  'gradients:dsh-prose-standard': '6 4 22 30',
  'gradients:dsh-repo-release-pr': '5 5 25 26',
  'gradients:dsh-responsive-ui': '5 4 26 28',
  'gradients:dsh-session-projection': '4.5 5 27 25.5',
  'gradients:dsh-skill-discovery-links': '2.5 9.5 31 17',
  'gradients:dsh-speed-up-perf': '4.25 11 27.5 17.75',
  'gradients:dsh-supervisor-restart': '6.25 4.25 23.5 25.5',
  'gradients:dsh-translate-docs': '4.75 4.75 25.5 26.5',
  'gradients:dsh-trim-cot-leakage': '3.5 3.5 28 29',
  'gradients:extract-design-md': '5.5 5.5 25.25 25.25',
  'gradients:fanout-timeboxed-closeout': '4.5 4.5 27 27',
  'gradients:guardian-send-verify': '6 3 24 28.5',
  'gradients:implementation': '4.25 6.25 27.5 23.5',
  'gradients:knowledge-base': '7 8.5 22 19.25',
  'gradients:memory': '3.25 6.5 29.5 21.75',
  'gradients:modern-web-guidance': '5 5 26 26',
  'gradients:office-monthly-progress-report': '6 4 22 30',
  'gradients:officecli-xlsx': '1.60913 0 24.78177 28',
  'gradients:officecli': '5.75 6 24.25 24',
  'gradients:online-course-automation': '5 6 26 25.25',
  'gradients:online-exam-automation': '6 3 24 28.5',
  'gradients:parallel-dev-subagents-lead-deploys': '6 5 21 24',
  'gradients:pptx': '1.60913 0 24.78177 28',
  'gradients:product-design': '6 7.5 22.5 22.5',
  'gradients:record-browser-gif': '5 7 26 22',
  'gradients:research-growth-signals': '5.75 4.75 26.5 25.25',
  'gradients:restart-recovery-check-concurrency': '6.25 4.25 23.5 25.5',
  'gradients:session-bridge': '2.5 9.5 31 17',
  'gradients:skill-authoring': '6 3 26.5 30',
  'gradients:test-governance': '6 3 24 28.5',
  'gradients:triad-design-loop': '6.25 4.25 23.5 25.5',
  'gradients:verification': '6 3 24 28.5',
  'gradients:wanxiang-closeout': '7.5 2.5 19.5 31',
  'gradients:word': '1.60913 0 24.78177 28',
  'gradients:wsl-disk-reclaim': '5.25 5 25.5 26',
  }

  it('crops every asset viewBox to its content bounds, baseline documents included', () => {
    for (const a of manifest.assets) {
      const svg = readFileSync(join(LIB, a.file), 'utf8')
      const vb = /viewBox="([^"]+)"/.exec(svg)?.[1]
      expect(vb, a.file).toBe(EXPECTED[a.id])
    }
    expect(EXPECTED['gradients:officecli-xlsx']).toBe('1.60913 0 24.78177 28')
    expect(EXPECTED['gradients:word']).toBe('1.60913 0 24.78177 28')
    expect(EXPECTED['gradients:pptx']).toBe('1.60913 0 24.78177 28')
  })
})
