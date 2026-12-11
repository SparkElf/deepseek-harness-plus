import { describe, expect, it, vi } from 'vitest'
import { alertGuardianOnStorageError, isStorageRootError } from '../src/memoryHeal.ts'

describe('isStorageRootError', () => {
  it('recognizes filesystem codes the guardian could repair', () => {
    for (const code of ['ENOENT', 'ENOTDIR', 'EACCES', 'ESTALE', 'EIO', 'EROFS']) {
      expect(isStorageRootError(Object.assign(new Error('x'), { code }))).toBe(true)
    }
  })
  it('rejects logic errors and non-fs values', () => {
    expect(isStorageRootError(new Error('plain'))).toBe(false)
    expect(isStorageRootError(Object.assign(new Error('x'), { code: 'duplicate-id' }))).toBe(false)
    expect(isStorageRootError(null)).toBe(false)
    expect(isStorageRootError('ENOENT')).toBe(false)
  })
})

describe('alertGuardianOnStorageError', () => {
  it('returns the result without alerting on success', async () => {
    const alert = vi.fn()
    const out = await alertGuardianOnStorageError(async () => 42, alert)
    expect(out).toBe(42)
    expect(alert).not.toHaveBeenCalled()
  })

  it('alerts the guardian and rethrows on a storage-root failure', async () => {
    const alert = vi.fn()
    const err = Object.assign(new Error('unmounted'), { code: 'ESTALE' })
    await expect(alertGuardianOnStorageError(async () => { throw err }, alert)).rejects.toBe(err)
    expect(alert).toHaveBeenCalledTimes(1)
    expect(alert).toHaveBeenCalledWith(err)
  })

  it('does not alert on non-storage errors', async () => {
    const alert = vi.fn()
    const err = new Error('logic')
    await expect(alertGuardianOnStorageError(async () => { throw err }, alert)).rejects.toBe(err)
    expect(alert).not.toHaveBeenCalled()
  })

  it('an alert failure does not mask the original error', async () => {
    const alert = vi.fn(() => { throw new Error('alert broke') })
    const err = Object.assign(new Error('unmounted'), { code: 'EIO' })
    await expect(alertGuardianOnStorageError(async () => { throw err }, alert)).rejects.toBe(err)
  })
})
