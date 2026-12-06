/**
 * Category color table: explicit frontmatter wins, keyword classification covers
 * the name and every routing language, counts drop empty categories and sort
 * descending, and the GitHub URL parser only accepts github.com repositories.
 */
import { describe, expect, it } from 'vitest'
import {
  CATEGORY_META, CATEGORY_ORDER, categoryCounts, classifySkill, isSkillCategory, parseGitHubRepo, sourceLabelKey,
} from '../src/client/categories.ts'

describe('classifySkill', () => {
  it('honours an explicit valid category over keywords', () => {
    expect(classifySkill({ name: 'code-review', category: 'security' })).toBe('security')
  })

  it('falls back to keywords when the explicit category is unknown', () => {
    expect(classifySkill({ name: 'git-helper', category: 'bogus' })).toBe('git')
  })

  it('classifies by name and routing text across languages', () => {
    expect(classifySkill({ name: 'code-review' })).toBe('coding')
    expect(classifySkill({ name: 'data-dashboard' })).toBe('data')
    expect(classifySkill({ name: 'pitch-deck' })).toBe('design')
    expect(classifySkill({ name: 'knowledge-base' })).toBe('search')
    expect(classifySkill({ name: 'wsl-disk-reclaim' })).toBe('devops')
    expect(classifySkill({ name: 'excel-tools' })).toBe('data')
    expect(classifySkill({ name: 'word-form' })).toBe('writing')
    expect(classifySkill({ name: 'browser-cdp-automation' })).toBe('browser')
    expect(classifySkill({ name: 'mystery-thing' })).toBe('general')
    expect(classifySkill({ name: 'foo', summary: '代码审查与重构' })).toBe('coding')
    expect(classifySkill({ name: 'foo', whenToUse: 'Use for git branch hygiene' })).toBe('git')
  })
})

describe('categoryCounts', () => {
  it('sorts descending by count and drops empty categories', () => {
    const counts = categoryCounts(['coding', 'coding', 'data', 'general'])
    expect(counts[0]).toEqual({ category: 'coding', count: 2 })
    expect(counts.map(row => row.category)).not.toContain('ai')
    expect(counts.reduce((sum, row) => sum + row.count, 0)).toBe(4)
  })

  it('breaks count ties by display order', () => {
    const counts = categoryCounts(['general', 'ai'])
    expect(counts.map(row => row.category)).toEqual(['ai', 'general'])
  })
})

describe('color table', () => {
  it('gives every category a hue and a glyph, and slate for general', () => {
    for (const category of CATEGORY_ORDER) {
      expect(CATEGORY_META[category].glyph.length).toBeGreaterThan(0)
      expect(typeof CATEGORY_META[category].hue).toBe('number')
    }
    expect(CATEGORY_META.general.sat).toBeLessThan(30)
    expect(isSkillCategory('coding')).toBe(true)
    expect(isSkillCategory('nope')).toBe(false)
  })
})

describe('parseGitHubRepo', () => {
  it('accepts a github.com repository URL and normalises it', () => {
    expect(parseGitHubRepo('https://github.com/acme/skills')).toEqual({ owner: 'acme', repo: 'skills', url: 'https://github.com/acme/skills' })
    expect(parseGitHubRepo('https://www.github.com/acme/skills.git')).toEqual({ owner: 'acme', repo: 'skills', url: 'https://github.com/acme/skills' })
    expect(parseGitHubRepo('  https://github.com/acme/skills/tree/main  ')).toEqual({ owner: 'acme', repo: 'skills', url: 'https://github.com/acme/skills' })
  })

  it('rejects non-repository text', () => {
    expect(parseGitHubRepo('coding')).toBeUndefined()
    expect(parseGitHubRepo('https://gitlab.com/acme/skills')).toBeUndefined()
    expect(parseGitHubRepo('https://github.com/acme')).toBeUndefined()
    expect(parseGitHubRepo('not a url')).toBeUndefined()
    expect(parseGitHubRepo('https://github.com/')).toBeUndefined()
  })
})

describe('sourceLabelKey', () => {
  it('names every host source group for readers', () => {
    expect(sourceLabelKey('bundled')).toBe('detail.sourceBundled')
    expect(sourceLabelKey('user-dsh')).toBe('detail.sourceUser')
    expect(sourceLabelKey('user-agents')).toBe('detail.sourceUser')
    expect(sourceLabelKey('project-dsh')).toBe('detail.sourceProject')
    expect(sourceLabelKey('project-agents')).toBe('detail.sourceRepository')
    expect(sourceLabelKey('custom')).toBe('detail.sourceCustom')
    expect(sourceLabelKey('runtime')).toBe('detail.sourceRuntime')
  })

  it('reads unrecognized levels as custom', () => {
    expect(sourceLabelKey('somewhere-else')).toBe('detail.sourceCustom')
  })
})
