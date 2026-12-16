import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { staleDistributionDependencies } from '../src/profile.ts'

const distribution = fileURLToPath(new URL('..', import.meta.url))

describe('profile dependency prune', () => {
  it('names distribution-owned packages the projection does not install', () => {
    const stale = staleDistributionDependencies(distribution, new Set(['@sparkelf/dsh-wechat']))
    expect(stale).toContain('@sparkelf/dsh-dataops-im')
    expect(stale).not.toContain('@sparkelf/dsh-wechat')
  })

  it('keeps official packages out of the prune list', () => {
    const stale = staleDistributionDependencies(distribution, new Set())
    expect(stale.some(name => name.startsWith('@deepseek-ai/'))).toBe(false)
  })
})
