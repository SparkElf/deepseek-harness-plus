// @vitest-environment jsdom
/** The shared catalog picker: search, checkable rows, and selection chips. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CatalogPicker, type CatalogItem } from '../src/client/CatalogPicker.tsx'

afterEach(cleanup)

const items: CatalogItem[] = [
  { id: 'bash', title: 'bash', description: 'Run a shell command' },
  { id: 'kb_file_write', title: 'kb_file_write', description: 'Write a knowledge file' },
  { id: 'excel', title: 'excel', description: 'Spreadsheets' },
]

function mount(over: Partial<Parameters<typeof CatalogPicker>[0]> = {}) {
  const props = {
    items,
    selected: [] as string[],
    onToggle: vi.fn(),
    onClear: vi.fn(),
    searchLabel: '搜索工具',
    listLabel: '工具',
    noMatches: '没有匹配项',
    removeLabel: '移除',
    clearLabel: '清空',
    ...over,
  }
  render(<CatalogPicker {...props} />)
  return props
}

it('renders a checkable row per item with its description', () => {
  mount()
  expect(screen.getByRole('checkbox', { name: 'bash' })).toBeTruthy()
  expect(screen.getByText('Run a shell command')).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: 'kb_file_write' })).toBeTruthy()
})

it('filters rows through the search field by name and description', () => {
  mount()
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索工具' }), { target: { value: 'kb_file' } })
  expect(screen.getByRole('checkbox', { name: 'kb_file_write' })).toBeTruthy()
  expect(screen.queryByRole('checkbox', { name: 'bash' })).toBeNull()
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索工具' }), { target: { value: 'shell' } })
  expect(screen.getByRole('checkbox', { name: 'bash' })).toBeTruthy()
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索工具' }), { target: { value: 'zzz' } })
  expect(screen.getByText('没有匹配项')).toBeTruthy()
})

it('requests selection changes and reflects the owner selection', () => {
  const props = mount()
  fireEvent.click(screen.getByRole('checkbox', { name: 'bash' }))
  expect(props.onToggle).toHaveBeenLastCalledWith('bash', true)
  cleanup()
  mount({ selected: ['excel'] })
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'excel' }).checked).toBe(true)
})

it('shows selected chips with removal and clear', () => {
  const props = mount({ selected: ['bash', 'excel'] })
  const chips = document.querySelector('[data-catalog-chips]') as HTMLElement
  expect(within(chips).getByText('bash')).toBeTruthy()
  fireEvent.click(within(chips).getByRole('button', { name: '移除 bash' }))
  expect(props.onToggle).toHaveBeenLastCalledWith('bash', false)
  fireEvent.click(within(chips).getByRole('button', { name: '清空' }))
  expect(props.onClear).toHaveBeenCalled()
})

it('renders an optional icon node at the row head', () => {
  mount({ items: [{ id: 'x', title: 'x', icon: <span data-testid="icon">I</span> }] })
  expect(screen.getByTestId('icon')).toBeTruthy()
})
