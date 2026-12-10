/**
 * Build-freshness regression: the per-skill host resolution and the git-workflow
 * client override must survive the build. A stale `lib/` left by a pre-rebase
 * build dropped `readSkillIcon` from the published host bundle (alpha.149). The
 * source must declare the symbols, and when `lib/` is built the bundles must
 * carry them at the occurrence counts the publish gate enforces. The hard
 * refuse-to-publish assertion lives in scripts/assert-publish-freshness.mjs
 * (prepublishOnly); this spec catches a source or artifact regression in CI.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const PKG = dirname(dirname(fileURLToPath(import.meta.url)))
const occurrences = (text: string, needle: string) => text.split(needle).length - 1

describe('skill-center build freshness', () => {
  it('declares readSkillIcon in the host source with its call sites', () => {
    const src = readFileSync(join(PKG, 'src/index.ts'), 'utf8')
    expect(occurrences(src, 'readSkillIcon')).toBeGreaterThanOrEqual(3)
  })

  it('declares the git-workflow override and brand resolution in the client source', () => {
    const icon = readFileSync(join(PKG, 'src/client/SkillFileIcon.tsx'), 'utf8')
    expect(occurrences(icon, 'SKILL_KIND_OVERRIDES')).toBeGreaterThanOrEqual(2)
    const brand = readFileSync(join(PKG, 'src/client/skill-brand.ts'), 'utf8')
    expect(brand).toContain('BRAND_NEEDLES')
    expect(brand).toContain('skillBrand')
  })

  it('carries the symbols in the built bundles when lib is present', () => {
    const host = join(PKG, 'lib/index.js')
    const client = join(PKG, 'lib/client.js')
    if (!existsSync(host) || !existsSync(client)) {
      // Source-only run: the publish gate (prepublishOnly) asserts the built artifacts.
      expect(existsSync(join(PKG, 'scripts/assert-publish-freshness.mjs'))).toBe(true)
      return
    }
    expect(occurrences(readFileSync(host, 'utf8'), 'readSkillIcon')).toBeGreaterThanOrEqual(3)
    expect(occurrences(readFileSync(client, 'utf8'), 'SKILL_KIND_OVERRIDES')).toBeGreaterThanOrEqual(2)
    expect(occurrences(readFileSync(client, 'utf8'), 'skillBrand')).toBeGreaterThanOrEqual(1)
  })

  it('wires the publish freshness gate as prepublishOnly', () => {
    const manifest = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'))
    expect(manifest.scripts.prepublishOnly).toContain('assert-publish-freshness')
  })
})