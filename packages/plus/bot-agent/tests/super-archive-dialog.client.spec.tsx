// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { SuperSessionArchiveDialog, type SuperSessionArchiveDialogProps } from '../src/client/SuperSessionArchiveDialog.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof zh): string => zh[key]
const sid = (id: string) => id as SessionId

function props(request: SessionId | null, over: Partial<SuperSessionArchiveDialogProps> = {}): SuperSessionArchiveDialogProps {
  return {
    t,
    useArchiveGuardRequest: (selector: (state: SessionId | null) => unknown) => selector(request),
    settleArchiveGuard: vi.fn(),
    reinitSuperSession: vi.fn(async () => {}),
    ...over,
  } as unknown as SuperSessionArchiveDialogProps
}

describe('super session archive guard dialog', () => {
  it('renders nothing while no protected session is pending', () => {
    const view = render(<SuperSessionArchiveDialog {...props(null)} />)
    expect(view.container.firstChild).toBeNull()
  })

  it('names the protection and offers reinitialize and cancel', () => {
    render(<SuperSessionArchiveDialog {...props(sid('super-1'))} />)
    expect(screen.getByText(zh.archiveGuardTitle)).toBeTruthy()
    expect(screen.getByText(zh.archiveGuardDesc)).toBeTruthy()
    expect(screen.getByRole('button', { name: zh.archiveGuardReinit })).toBeTruthy()
    expect(screen.getByRole('button', { name: zh.cancel })).toBeTruthy()
  })

  it('cancel settles without reinitializing', () => {
    const p = props(sid('super-1'))
    render(<SuperSessionArchiveDialog {...p} />)
    fireEvent.click(screen.getByRole('button', { name: zh.cancel }))
    expect(p.settleArchiveGuard).toHaveBeenCalled()
    expect(p.reinitSuperSession).not.toHaveBeenCalled()
  })

  it('reinitialize runs the hop and settles on success', async () => {
    const p = props(sid('super-1'))
    render(<SuperSessionArchiveDialog {...p} />)
    fireEvent.click(screen.getByRole('button', { name: zh.archiveGuardReinit }))
    expect(p.reinitSuperSession).toHaveBeenCalled()
    await vi.waitFor(() => { expect(p.settleArchiveGuard).toHaveBeenCalled() })
  })

  it('a failed reinitialization keeps the dialog open with the failure visible', async () => {
    const p = props(sid('super-1'), { reinitSuperSession: vi.fn(async () => { throw new Error('reinit exploded') }) })
    render(<SuperSessionArchiveDialog {...p} />)
    fireEvent.click(screen.getByRole('button', { name: zh.archiveGuardReinit }))
    await vi.waitFor(() => { expect(screen.getByRole('alert').textContent).toBe('reinit exploded') })
    expect(p.settleArchiveGuard).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: zh.archiveGuardReinit })).toBeTruthy()
  })
})
