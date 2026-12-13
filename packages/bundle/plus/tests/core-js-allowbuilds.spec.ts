/**
 * Negative-control coverage for the core-js allowBuilds residual patch. The official source
 * install fails pnpm 11 strictDepBuilds on core-js's unlisted funding postinstall; the patch
 * explicitly reviews core-js as denied while keeping the deny-by-default guard for every other
 * unlisted install script. A global strictDepBuilds disable would silently run any unlisted
 * postinstall and is rejected.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const patch = readFileSync(new URL('../patches/residual-pnpm-workspace-core-js-allowbuilds.patch', import.meta.url), 'utf8')
const added = patch.split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++')).map(line => line.slice(1)).join('\n')

describe('core-js allowBuilds residual patch', () => {
  it('explicitly reviews core-js as a denied build under allowBuilds', () => {
    expect(added).toMatch(/^\s*core-js:\s*false\s*$/m)
    expect(patch).toContain('allowBuilds:')
  })
  it('negative control: does not globally disable the strictDepBuilds supply-chain guard', () => {
    expect(added).not.toMatch(/strictDepBuilds:\s*false/)
    expect(added).not.toMatch(/strict-dep-builds/)
  })
  it('negative control: adds only core-js, leaving every other unlisted install script denied', () => {
    const addedBuildKeys = [...added.matchAll(/^\s*'?([@a-z0-9/._-]+)'?:\s*(true|false)\s*$/gm)].map(m => m[1])
    expect(addedBuildKeys).toEqual(['core-js'])
  })
})