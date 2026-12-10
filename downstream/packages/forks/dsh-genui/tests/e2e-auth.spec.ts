import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { describe, expect, it } from 'vitest'
const PKG_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

const source = readFileSync(join(PKG_ROOT, 'scripts/e2e.mjs'), 'utf8')
const match = source.match(/function findDshWebUrl\(output\) \{[\s\S]*?\n\}/u)
if (match === null) throw new Error('e2e script must define findDshWebUrl')
const findDshWebUrl = Function(`${match[0]}; return findDshWebUrl`)() as (output: string) => string | undefined

describe('dsh web authentication', () => {
  it('extracts tokenized alpha and bare rc startup URLs', () => {
    expect(findDshWebUrl('booting\ndsh web: http://127.0.0.1:3190/?token=abc_DEF-123\n'))
      .toBe('http://127.0.0.1:3190/?token=abc_DEF-123')
    expect(findDshWebUrl('dsh web: http://127.0.0.1:3190'))
      .toBe('http://127.0.0.1:3190')
  })
})
