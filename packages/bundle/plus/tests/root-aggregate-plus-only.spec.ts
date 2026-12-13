/**
 * Negative-control coverage for the root aggregate plus-only residual patches. The mirror profile
 * links plus-only packages to source-built lib, so the image builds them from source too; the root
 * Host aggregate and tsdown entry must carry the plus-only references the fork added, while every
 * official workspace reference stays. A scope exclusion would leave the image profile dangling.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const tsconfigPatch = readFileSync(new URL('../patches/residual-root-tsconfig-host-plus-only.patch', import.meta.url), 'utf8')
const tsdownPatch = readFileSync(new URL('../patches/residual-root-tsdown-entry-align.patch', import.meta.url), 'utf8')
const addedLines = (patch: string) => patch.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).map(l => l.slice(1))
const removedLines = (patch: string) => patch.split('\n').filter(l => l.startsWith('-') && !l.startsWith('---')).map(l => l.slice(1))

describe('root aggregate plus-only residual patches', () => {
  it('adds the plus-only package references to the Host aggregate', () => {
    const added = addedLines(tsconfigPatch).join('\n')
    for (const ref of [
      './packages/code-runtime/code-runtime',
      './packages/code-runtime/code-runtime-worker-thread',
      './packages/e2b/e2b',
      './packages/web/web-search-exa',
      './packages/web/web-search-perplexity',
      './packages/runtime-diagnostics/invariants',
    ]) {
      expect(added).toContain(ref)
    }
  })
  it('negative control: keeps the official core workspace references (no wholesale exclusion)', () => {
    const removedRefs = removedLines(tsconfigPatch).filter(l => l.includes('"path"') && l.includes('./packages/'))
    const added = addedLines(tsconfigPatch).join('\n')
    // The fork may restructure a few individual references, but the official core workspaces must
    // still be present so build:official keeps building them; plus-only is added, not substituted.
    for (const core of ['./packages/core/tools', './packages/bundle/base', './packages/core/session']) {
      expect(removedRefs.some(l => l.includes(core))).toBe(false)
    }
    expect(added).toContain('./packages/code-runtime/code-runtime')
    expect(removedRefs.length).toBeLessThan(10)
  })
  it('aligns the host tsdown entry to the fork glob', () => {
    const added = addedLines(tsdownPatch).join('\n')
    expect(added).toContain('lib/types/{index,invariant,startup}.js')
  })
})