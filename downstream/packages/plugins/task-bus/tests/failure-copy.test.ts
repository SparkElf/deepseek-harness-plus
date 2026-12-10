import { describe, expect, it } from 'vitest'
import { PANEL_COPY, credentialFailureMessage, isCredentialStatus } from '../src/client/failure-copy.ts'

describe('task center credential failure copy', () => {
  it('treats 401 and 403 as a refused credential, not a transport failure', () => {
    expect(isCredentialStatus(401)).toBe(true)
    expect(isCredentialStatus(403)).toBe(true)
    expect(isCredentialStatus(404)).toBe(false)
    expect(isCredentialStatus(502)).toBe(false)
    expect(isCredentialStatus(200)).toBe(false)
  })

  it('falls back to the Chinese guidance before the locale is registered', () => {
    expect(credentialFailureMessage(null)).toBe(PANEL_COPY.zh.credentialRejected)
    expect(credentialFailureMessage(null)).toContain('重新登录')
  })

  it('renders the registered language instead of the gateway internal text', () => {
    const en = (key: keyof typeof PANEL_COPY.en) => PANEL_COPY.en[key]
    expect(credentialFailureMessage(en)).toBe(PANEL_COPY.en.credentialRejected)
    const zh = (key: keyof typeof PANEL_COPY.zh) => PANEL_COPY.zh[key]
    expect(credentialFailureMessage(zh)).toBe(PANEL_COPY.zh.credentialRejected)
    expect(credentialFailureMessage(en)).not.toContain('route token')
  })
})
