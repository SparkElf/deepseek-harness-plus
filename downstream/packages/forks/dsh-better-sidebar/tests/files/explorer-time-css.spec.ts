import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync('src/client/explorer/explorer.module.css', 'utf8')

describe('explorer row modified-time label', () => {
  it('keeps the right-aligned time style the FileTree renders', () => {
    expect(css).toMatch(/\.explorerTime\s*\{[^}]*margin-left:\s*auto;/)
    expect(css).toMatch(/\.explorerRow:hover \.explorerTime,[^{]*\.explorerRow:focus-within \.explorerTime\s*\{[^}]*margin-left:\s*0;/)
  })
})
