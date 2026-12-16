import { describe, expect, it } from 'vitest'
import { parsePluginUpdate } from '../src/cli.ts'

describe('dsh-plus plugin update arguments', () => {
  it('splits a scoped package name from its specifier', () => {
    expect(parsePluginUpdate(['update', '@sparkelf/dsh-wechat@0.1.1'])).toEqual({
      name: '@sparkelf/dsh-wechat',
      specifier: '0.1.1',
    })
  })

  it('accepts a bare name and a separate profile option', () => {
    expect(parsePluginUpdate(['update', '@sparkelf/dsh-wechat', '--profile', 'plus'])).toEqual({
      name: '@sparkelf/dsh-wechat',
      profile: 'plus',
    })
  })

  it('accepts an attached profile option', () => {
    expect(parsePluginUpdate(['update', 'dshmarket@1.85.1', '--profile=my'])).toEqual({
      name: 'dshmarket',
      specifier: '1.85.1',
      profile: 'my',
    })
  })

  it('rejects a missing target and an unknown action', () => {
    expect(() => parsePluginUpdate(['update'])).toThrow(/usage/u)
    expect(() => parsePluginUpdate(['remove', 'x'])).toThrow(/usage/u)
  })

  it('rejects unknown options and empty specifiers', () => {
    expect(() => parsePluginUpdate(['update', 'x@1.0.0', '--nope'])).toThrow(/unknown option/u)
    expect(() => parsePluginUpdate(['update', 'x@'])).toThrow(/empty/u)
  })
})
