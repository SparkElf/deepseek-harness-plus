// @vitest-environment jsdom
/**
 * The deletion-failure notice: one source the panel reports into, and one
 * `shell.overlay` component that shows the current failure as the app-wide
 * warning banner and clears it when the banner's cycle completes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { createDeleteNoticeSource, SkillDeleteNotice, type SkillDeleteNoticeProps } from '../src/client/DeleteNotice.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const t = (key: keyof typeof zh): string => zh[key]

function props(source: ReturnType<typeof createDeleteNoticeSource>): SkillDeleteNoticeProps {
  return {
    t,
    useNotice: (selector: (state: ReturnType<typeof source.hooks.notice.getSnapshot>) => unknown) => selector(source.hooks.notice.getSnapshot()),
    dismiss: source.dismiss,
  } as unknown as SkillDeleteNoticeProps
}

describe('delete notice source', () => {
  it('publishes each failure with a fresh sequence and clears on dismiss', () => {
    const source = createDeleteNoticeSource()
    expect(source.hooks.notice.getSnapshot()).toBeNull()
    const seen: unknown[] = []
    const unsubscribe = source.hooks.notice.subscribe(() => { seen.push(source.hooks.notice.getSnapshot()) })
    source.report('one')
    expect(source.hooks.notice.getSnapshot()).toEqual({ seq: 1, message: 'one' })
    source.report('two')
    expect(source.hooks.notice.getSnapshot()).toEqual({ seq: 2, message: 'two' })
    source.dismiss()
    expect(source.hooks.notice.getSnapshot()).toBeNull()
    unsubscribe()
    source.report('three')
    expect(seen.length).toBe(3)
  })
})

describe('skill delete notice overlay', () => {
  it('renders nothing while no failure is reported', () => {
    const source = createDeleteNoticeSource()
    const view = render(<SkillDeleteNotice {...props(source)} />)
    expect(view.container.firstChild).toBeNull()
  })

  it('shows the failure with the host message and dismisses when the banner completes', () => {
    vi.useFakeTimers()
    const source = createDeleteNoticeSource()
    source.report('trash is full')
    render(<SkillDeleteNotice {...props(source)} />)
    const banner = screen.getByRole('alert')
    expect(banner.textContent).toContain(zh['delete.failed'])
    expect(banner.textContent).toContain('trash is full')
    // The shared Toast holds 3000ms and fades 1000ms before reporting done.
    vi.advanceTimersByTime(4000)
    expect(source.hooks.notice.getSnapshot()).toBeNull()
  })
})