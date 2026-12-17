import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { SkillCandidate, SkillProviderObservation } from '@deepseek-ai/dsh-skill'
import {
  BUNDLED_SKILLS,
  GENRE_REFERENCES,
  bundledSkillText,
  createSkillProviders,
  genreReferenceFile,
  parseSkillSections,
  skillFile,
  type GenreReferenceName,
} from '../src/skills.js'

/** provider.list answers with the array shorthand or an explicit observation. */
function candidatesOf(listed: readonly SkillCandidate[] | SkillProviderObservation): readonly SkillCandidate[] {
  return 'candidates' in listed ? listed.candidates : listed
}

/** One carrier's genre trigger words that must survive the exposure consolidation. */
const MERGED_TRIGGERS: Record<string, string[]> = {
  word: ['APA', 'fillable form', 'content controls', 'mail-merge', 'thesis', '月报'],
  excel: ['DCF', '3-statement model', 'LBO', 'sensitivity table', 'unit economics'],
  pptx: ['pitch deck', 'Series A deck', 'morph', 'smooth transition', 'Keynote-style'],
}

/** One rule marker each retired genre reference must still carry. */
const GENRE_MARKERS: Record<GenreReferenceName, string> = {
  'academic-paper': 'APA',
  'word-form': 'sdt',
  'financial-model': 'DCF',
  'pitch-deck': 'Series A',
  'morph-ppt': 'morph',
}

describe('exposed carrier skills', () => {
  it('exposes exactly word / excel / pptx / data-dashboard', () => {
    expect([...BUNDLED_SKILLS]).toEqual(['word', 'excel', 'pptx', 'data-dashboard'])
    const providers = createSkillProviders()
    expect(providers.map(provider => provider.name)).toEqual([
      'officecli-word', 'officecli-excel', 'officecli-pptx', 'officecli-data-dashboard',
    ])
  })

  it('lists candidates with the routing description and the frontmatter summary', async () => {
    for (const provider of createSkillProviders()) {
      const [candidate] = candidatesOf(await provider.list({}))
      expect(candidate).toBeDefined()
      expect(candidate!.description.length).toBeGreaterThan(30)
      const raw = readFileSync(skillFile(candidate!.name as (typeof BUNDLED_SKILLS)[number]), 'utf8')
      const front = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(raw)?.[1] ?? ''
      const summary = /^\s*summary\s*:\s*(.+?)\s*$/mu.exec(front)?.[1]?.replace(/^['"]|['"]$/gu, '')
      expect(summary).toBeDefined()
      expect((candidate as { summary?: string }).summary).toBe(summary)
      expect(candidate!.source).toBe('bundled')
      const base = candidate!.resourceBase
      if (base?.kind !== 'directory') throw new Error('expected a directory resource base')
      expect(path.resolve(base.path)).toBe(path.dirname(skillFile(candidate!.name as (typeof BUNDLED_SKILLS)[number])))
    }
  })

  it('loads the body without frontmatter and carries the summary', async () => {
    for (const provider of createSkillProviders()) {
      const [candidate] = candidatesOf(await provider.list({}))
      const definition = await provider.get(candidate!, {})
      expect(definition).toBeDefined()
      expect(definition!.content.startsWith('---')).toBe(false)
      expect(definition!.content.length).toBeGreaterThan(100)
      expect((definition as { summary?: string }).summary).toBe((candidate as { summary?: string }).summary)
      expect(definition!.description).toBe(candidate!.description)
    }
  })

  it('exposes the frontmatter sections binding the officecli group to its tool reference', async () => {
    for (const provider of createSkillProviders()) {
      const [candidate] = candidatesOf(await provider.list({}))
      const definition = await provider.get(candidate!, {})
      if (candidate!.name === 'data-dashboard') {
        expect(candidate!.metadata?.sections).toBeUndefined()
        expect(definition!.metadata?.sections).toBeUndefined()
        continue
      }
      expect(candidate!.metadata?.sections).toEqual([
        { ref: 'references/officecli-tools.md', tools: ['officecli'] },
      ])
      expect(definition!.metadata?.sections).toEqual(candidate!.metadata?.sections)
    }
    expect(parseSkillSections('name: x\nsections:\n  - ref: ../escape.md\n    tools: [officecli]')).toBeUndefined()
  })

  it('keeps every retired genre trigger word in the carrier description', () => {
    for (const [carrier, triggers] of Object.entries(MERGED_TRIGGERS)) {
      const raw = readFileSync(skillFile(carrier as (typeof BUNDLED_SKILLS)[number]), 'utf8')
      const description = /^\s*description\s*:\s*(.+?)\s*$/mu.exec(raw)?.[1] ?? ''
      for (const trigger of triggers) {
        expect(description, `${carrier} description must keep trigger "${trigger}"`).toContain(trigger)
      }
    }
  })
})

describe('retired genre references', () => {
  it('maps every genre to an existing carrier reference that keeps its rules', () => {
    for (const [genre, marker] of Object.entries(GENRE_MARKERS)) {
      const file = genreReferenceFile(genre as GenreReferenceName)
      expect(existsSync(file), `${genre} reference must exist`).toBe(true)
      expect(GENRE_REFERENCES[genre as GenreReferenceName]).toContain('/references/')
      const text = readFileSync(file, 'utf8')
      expect(text.toLowerCase(), `${genre} reference must keep its rules`).toContain(marker.toLowerCase())
    }
  })

  it('does not expose genres as independent catalog entries', async () => {
    const names = new Set<string>()
    for (const provider of createSkillProviders()) {
      for (const candidate of candidatesOf(await provider.list({}))) names.add(candidate.name)
    }
    for (const genre of Object.keys(GENRE_REFERENCES)) expect(names.has(genre)).toBe(false)
  })

  it('answers load_skill for carriers and retired genres alike', () => {
    for (const name of BUNDLED_SKILLS) {
      expect(bundledSkillText(['load_skill', name])).toBe(readFileSync(skillFile(name), 'utf8').trim())
    }
    for (const genre of Object.keys(GENRE_REFERENCES)) {
      const text = bundledSkillText(['load_skill', genre])
      expect(text).toBe(readFileSync(genreReferenceFile(genre as GenreReferenceName), 'utf8').trim())
    }
    expect(bundledSkillText(['load_skill', 'no-such-skill'])).toBeUndefined()
    expect(bundledSkillText(['load_skill'])).toBeUndefined()
    expect(bundledSkillText(['help', 'word'])).toBeUndefined()
    expect(bundledSkillText([])).toBeUndefined()
  })
})

describe('carrier routing links', () => {
  it('resolves every relative Markdown link in the three mains and the shared layer', () => {
    for (const carrier of ['word', 'excel', 'pptx'] as const) {
      const file = skillFile(carrier)
      const text = readFileSync(file, 'utf8')
      const links = [...text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/gu)].map(match => match[1]!)
      expect(links.length, `${carrier} must route to references and _shared`).toBeGreaterThan(0)
      for (const link of links) {
        if (/^(?:[a-z]+:|#)/iu.test(link)) continue
        const target = link.split('#')[0]!
        if (target === '' || !target.endsWith('.md')) continue
        const resolved = path.resolve(path.dirname(file), target)
        expect(existsSync(resolved), `${carrier} link ${link} must resolve`).toBe(true)
      }
    }
    for (const shared of ['officecli-cli.md', 'chinese-typography.md', 'validation-gate.md', 'delivery-gate.md']) {
      const file = path.resolve(path.dirname(skillFile('word')), '../_shared', shared)
      expect(existsSync(file), `_shared/${shared} must exist`).toBe(true)
    }
  })
})
