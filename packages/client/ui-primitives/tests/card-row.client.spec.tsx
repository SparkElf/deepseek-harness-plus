// @vitest-environment jsdom
/** The shared catalog card shell: grid list, row body, badges, trailing controls, and data hooks. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CardGrid } from '../src/client/CardGrid.tsx'
import { CardRow } from '../src/client/CardRow.tsx'

afterEach(cleanup)

describe('CardGrid', () => {
  it('renders one list element carrying its children and data attributes', () => {
    const { container } = render(
      <CardGrid dataAttributes={{ 'data-list': 'items' }}>
        <li>one</li>
        <li>two</li>
      </CardGrid>,
    )
    const list = container.firstElementChild as HTMLUListElement
    expect(list.tagName).toBe('UL')
    expect(list.querySelectorAll('li')).toHaveLength(2)
    expect(list.hasAttribute('data-list')).toBe(true)
  })
})

describe('CardRow', () => {
  it('renders icon, title with badges, summary, detail, and trailing controls', () => {
    const { container } = render(
      <ul>
        <CardRow
          icon={<span data-icon />}
          title="守护任务"
          badges={<span data-badge>内置</span>}
          summary="一句话说明"
          detail={<span data-detail>额外说明</span>}
          trailing={<button type="button">切换</button>}
          tooltip="提示"
          dataAttributes={{ 'data-row': 'guardian' }}
        />
      </ul>,
    )
    const row = container.querySelector('[data-row="guardian"]') as HTMLLIElement
    expect(row).not.toBeNull()
    expect(row.getAttribute('title')).toBe('提示')
    expect(row.querySelector('[data-icon]')).not.toBeNull()
    expect(row.querySelector('[data-badge]')?.textContent).toBe('内置')
    expect(row.textContent).toContain('守护任务')
    expect(row.textContent).toContain('一句话说明')
    expect(row.querySelector('[data-detail]')).not.toBeNull()
    expect(screen.getByRole('button', { name: '切换' })).toBeTruthy()
    // Without onOpen the body stays a non-interactive container.
    expect(row.firstElementChild?.tagName).toBe('DIV')
  })

  it('turns the body into a button when onOpen is set', () => {
    const onOpen = vi.fn()
    render(
      <ul>
        <CardRow
          icon={<span data-icon />}
          title="可打开"
          summary="说明"
          onOpen={onOpen}
        />
      </ul>,
    )
    const button = screen.getByRole('button', { name: /可打开/ })
    fireEvent.click(button)
    expect(onOpen).toHaveBeenCalledOnce()
  })
})
