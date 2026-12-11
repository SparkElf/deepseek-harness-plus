// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BackLink } from '@deepseek-ai/dsh-client-ui-primitives/client'

afterEach(cleanup)

describe('BackLink', () => {
  it('renders one full-width row with the arrow and label left-aligned', () => {
    const { container } = render(<BackLink label="返回" onClick={() => {}} />)
    const row = screen.getByRole('button', { name: '返回' })
    expect(row).toBe(container.firstElementChild)
    expect(row.textContent).toBe('返回')
    expect(row.querySelector('svg')).not.toBeNull()
  })

  it('returns to the list when clicked', () => {
    const onClick = vi.fn()
    render(<BackLink label="Back" onClick={onClick} />)
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(onClick).toHaveBeenCalledOnce()
  })
})
