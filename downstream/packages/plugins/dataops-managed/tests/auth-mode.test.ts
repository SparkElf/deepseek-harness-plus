/**
 * Environment detection: a managed workspace container carries the DataOps gateway markers and
 * keeps the managed transport; a standalone or desktop process has none and uses OAuth.
 *
 * @module tests/auth-mode.test
 */
import { describe, expect, it } from 'vitest'
import { detectAuthMode, MANAGED_ENV_MARKERS } from '../src/auth-mode.ts'

describe('detectAuthMode', () => {
  it('selects managed when any managed workspace marker is present', () => {
    for (const marker of MANAGED_ENV_MARKERS) {
      expect(detectAuthMode('auto', { [marker]: 'value' }), marker).toBe('managed')
    }
  })

  it('selects standalone when no managed workspace marker is present', () => {
    expect(detectAuthMode('auto', {})).toBe('standalone')
    expect(detectAuthMode(undefined, {})).toBe('standalone')
    expect(detectAuthMode('auto', { DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL: '  ' })).toBe('standalone')
  })

  it('honors an explicit mode over the environment', () => {
    expect(detectAuthMode('standalone', { DATAOPS_AI_WORKSPACE_USER_ID: 'u1' })).toBe('standalone')
    expect(detectAuthMode('managed', {})).toBe('managed')
  })
})