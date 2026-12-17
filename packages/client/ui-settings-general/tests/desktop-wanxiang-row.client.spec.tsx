// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DesktopWanxiangRow } from '../src/client/DesktopWanxiangRow.tsx'
import type { DesktopWanxiangLoginResult, DesktopWanxiangStatus } from '../src/types.ts'
import { zh } from '../src/client/locales.ts'

const t = (key: keyof typeof zh) => zh[key]
afterEach(cleanup)

type SignIn = (address: string) => Promise<DesktopWanxiangLoginResult>

function mountRow(status: DesktopWanxiangStatus,
  signIn: ReturnType<typeof vi.fn<SignIn>> = vi.fn<SignIn>(async () => ({ ok: true }))) {
  const openPortal = vi.fn(async () => {})
  render(<DesktopWanxiangRow {...({
    status: async () => status, signIn, openPortal, t,
  } as unknown as Parameters<typeof DesktopWanxiangRow>[0])} />)
  return { openPortal, signIn }
}

describe('DesktopWanxiangRow', () => {
  it('prefills the saved address, shows the connected state, and starts sign-in', async () => {
    const { signIn } = mountRow({
      configured: true, baseUrl: 'https://wanxiang.example.test', webBaseUrl: 'https://wanxiang.example.test',
      connected: true, state: 'valid', mode: 'standalone',
    })
    const input = await waitFor(() => {
      const field = document.querySelector<HTMLInputElement>('#desktop-wanxiang-address')
      expect(field?.value).toBe('https://wanxiang.example.test')
      return field!
    })
    expect(document.body.textContent).toContain('已连接万相')
    fireEvent.change(input, { target: { value: 'https://other.example.test' } })
    fireEvent.click(document.querySelector<HTMLButtonElement>('button[type="submit"]')!)
    await waitFor(() => { expect(signIn).toHaveBeenCalledExactlyOnceWith('https://other.example.test') })
  })

  it('shows the not-connected state and reports an invalid address from the shell', async () => {
    const signIn = vi.fn<SignIn>(async () => ({ ok: false, reason: 'invalid' }))
    mountRow({
      configured: false, baseUrl: '', webBaseUrl: '', connected: false, state: 'unknown',
    }, signIn)
    await waitFor(() => { expect(document.body.textContent).toContain('未连接万相') })
    fireEvent.change(document.querySelector<HTMLInputElement>('#desktop-wanxiang-address')!, { target: { value: 'not a url' } })
    fireEvent.click(document.querySelector<HTMLButtonElement>('button[type="submit"]')!)
    await waitFor(() => { expect(signIn).toHaveBeenCalledWith('not a url') })
    await waitFor(() => { expect(document.body.textContent).toContain('请输入有效的 HTTP(S) 地址') })
  })
})
