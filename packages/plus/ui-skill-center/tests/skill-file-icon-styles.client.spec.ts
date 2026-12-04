/**
 * The skill icon ground is a transparent layout box: the colored logo body is
 * the whole icon, with no outer tile fill, hairline, or rounded background block.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/SkillFileIcon.module.css', import.meta.url)), 'utf8')

describe('SkillFileIcon ground', () => {
  it('is a transparent layout box with no tile border or background', () => {
    const icon = /\.icon\s*\{([^}]*)\}/u.exec(css)?.[1] ?? ''
    expect(icon).not.toMatch(/border\s*:/u)
    expect(icon).not.toMatch(/background\s*:/u)
    expect(css).not.toMatch(/\.tile\b/u)
  })
})
