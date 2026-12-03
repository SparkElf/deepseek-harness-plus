// @vitest-environment jsdom
/**
 * Mobile framework: one tablist in the DOM across breakpoints, a safe-area
 * wrapper, and a burger drawer whose scrim and expanded state follow the open
 * prop. The narrow-screen positioning itself is asserted in the styles spec.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Burger, SafeArea, TabBar } from '../src/client/mobile.tsx'

afterEach(() => { cleanup() })

describe('TabBar', () => {
  it('renders one tablist with the active tab selected and reports selection', () => {
    const onSelect = vi.fn()
    render(
      <TabBar
        label="技能分类"
        active="builtin"
        onSelect={onSelect}
        items={[
          { value: 'builtin', label: '内置', count: 3 },
          { value: 'personal', label: '个人', count: 0 },
        ]}
      />,
    )
    const tabs = screen.getAllByRole('tab')
    expect(tabs.length).toBe(2)
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('false')
    expect(tabs[0]?.textContent).toContain('3')
    fireEvent.click(tabs[1] as HTMLElement)
    expect(onSelect).toHaveBeenCalledWith('personal')
  })
})

describe('SafeArea', () => {
  it('wraps its children', () => {
    render(<SafeArea><span>content</span></SafeArea>)
    expect(screen.getByText('content')).toBeTruthy()
  })
})

describe('Burger', () => {
  it('shows no scrim while closed and reflects the open state on the trigger', () => {
    const onToggle = vi.fn()
    const { rerender } = render(
      <Burger open={false} onToggle={onToggle} label="筛选"><div>pills</div></Burger>,
    )
    expect(document.querySelector('[data-filter-scrim]')).toBeNull()
    const trigger = screen.getByRole('button', { name: '筛选' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(trigger)
    expect(onToggle).toHaveBeenCalledTimes(1)
    rerender(<Burger open onToggle={onToggle} label="筛选"><div>pills</div></Burger>)
    expect(document.querySelector('[data-filter-scrim]')).not.toBeNull()
    expect(screen.getByRole('button', { name: '筛选' }).getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(document.querySelector('[data-filter-scrim]') as HTMLElement)
    expect(onToggle).toHaveBeenCalledTimes(2)
  })
})
