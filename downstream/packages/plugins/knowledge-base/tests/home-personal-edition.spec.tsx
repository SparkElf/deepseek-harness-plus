// @ts-nocheck
// @vitest-environment jsdom
/**
 * The Home table on the personal edition.
 *
 * Three rules, one owner: the table lists only the caller's own documents (the
 * same root rule the tree paints), the Owner column is not drawn because there is
 * one operator, and the Location cell prints the personal bucket instead of the
 * owner slug or a shared bucket. The team edition keeps the three-bucket walk and
 * the Owner column. Mounts the real component; the loader test stubs fetch so the
 * owner-directory read is proven, not just the display filter. Assertions read the
 * table itself: the primitive stand-ins render closed dialogs' children too.
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { zh } from '../src/client/locales.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', () => {
  const passthrough = (name: string) => {
    const Component = (props: Record<string, unknown>): React.ReactElement => {
      const { children } = props as { children?: React.ReactNode }
      return <div data-stub={name}>{children}</div>
    }
    Component.displayName = name
    return Component
  }
  const names = [
    'Button', 'Input', 'Modal', 'Tag', 'Tooltip', 'SegmentedTabs', 'Menu', 'MenuItemButton', 'FileTypeIcon',
    'IconCheckOutlineRegular', 'IconChevronDownOutlineRegular', 'IconChevronUpOutlineRegular',
    'IconDeliverDocRegular', 'IconFolderOpenOutlineRegular', 'IconListPenOutlineRegular',
    'IconPanelLeftOutlineRegular', 'IconPlusOutlineRegular', 'IconRightUpOutlineRegular',
    'IconSearchOutlineRegular', 'IconSlidersTwoOutlineRegular',
  ]
  const exports: Record<string, unknown> = { __esModule: true }
  for (const name of names) exports[name] = passthrough(name)
  return exports
})

const { KnowledgeHome } = await import('../src/client/KnowledgeHome.tsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ unmount: () => void }> = []

afterEach(() => {
  for (const entry of mounted.splice(0)) entry.unmount()
  vi.unstubAllGlobals()
})

const t = (key: string): string => (zh as Record<string, string>)[key] ?? key

const bucketLabels = { global: '全局', department: '部门', personal: '个人' }

const ownerRow = {
  relPath: 'personal/local/note.md',
  name: 'note.md',
  location: 'personal/local',
  mtimeMs: Date.UTC(2026, 10, 20),
}
const ownerSubfolderRow = {
  relPath: 'personal/local/notes/deep.md',
  name: 'deep.md',
  location: 'personal/local/notes',
  mtimeMs: Date.UTC(2026, 10, 19),
}
const globalRow = {
  relPath: 'global/制度.md',
  name: '制度.md',
  location: 'global',
  mtimeMs: Date.UTC(2026, 10, 21),
}

async function mount(props: Record<string, unknown>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(<KnowledgeHome t={t} mountPoint="/workspace/kb" onOpen={() => undefined} {...props} />)
  })
  mounted.push({
    unmount: () => {
      act(() => { root.unmount() })
      container.remove()
    },
  })
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
  return container
}

/** The document table (the first table on the Home surface). */
function tableOf(container: HTMLElement): HTMLTableElement {
  const table = container.querySelector('table')
  expect(table).toBeTruthy()
  return table as HTMLTableElement
}

describe('the personal edition Home table', () => {
  it('draws no Owner column and lists only the owner\'s documents', async () => {
    const container = await mount({
      personalEdition: true,
      callerId: 'local',
      bucketLabels,
      readHomeRows: async () => [ownerRow, globalRow],
    })
    const table = tableOf(container)
    const headers = [...table.querySelectorAll('thead th')].map(th => th.textContent)
    expect(headers).toEqual(['标题', '位置', '创建时间', '最近访问', '状态', '操作'])
    expect(table.textContent).toContain('note.md')
    // The shared-bucket row is outside the owner root and never surfaces.
    expect(table.textContent).not.toContain('制度.md')
    expect(table.textContent).not.toContain('全局')
  })

  it('prints the personal bucket in Location, never the owner slug', async () => {
    const container = await mount({
      personalEdition: true,
      callerId: 'local',
      bucketLabels,
      readHomeRows: async () => [ownerRow, ownerSubfolderRow],
    })
    const table = tableOf(container)
    const rows = [...table.querySelectorAll('tbody tr')]
    const noteRow = rows.find(tr => tr.textContent?.includes('note.md'))
    const deepRow = rows.find(tr => tr.textContent?.includes('deep.md'))
    expect(noteRow?.querySelectorAll('td')[1]?.textContent).toBe('个人')
    expect(deepRow?.querySelectorAll('td')[1]?.textContent).toBe('个人/notes')
    expect(table.textContent).not.toContain('local')
  })

  it('reads the owner directory instead of walking the buckets', async () => {
    const listPaths: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      const target = String(url)
      // The Host client reads bodies through response.text(), not response.json().
      const answer = (payload: unknown) => ({
        ok: true,
        text: async () => JSON.stringify(payload),
        json: async () => payload,
      })
      if (target.endsWith('/knowledge-base/api/list')) {
        const path = JSON.parse(init?.body ?? '{}').path as string
        listPaths.push(path)
        const entries = path === 'personal/local'
          ? [{ relPath: 'personal/local/note.md', name: 'note.md', isDir: false, mtimeMs: Date.UTC(2026, 10, 20) }]
          : [{ relPath: 'global/制度.md', name: '制度.md', isDir: false }]
        return answer({ entries })
      }
      return answer({ found: false })
    }))
    const container = await mount({ personalEdition: true, callerId: 'local', bucketLabels })
    const table = tableOf(container)
    expect(listPaths).toContain('personal/local')
    // The generic bucket walk starts at the root; the personal edition never asks.
    expect(listPaths).not.toContain('')
    expect(table.textContent).toContain('note.md')
    expect(table.textContent).not.toContain('制度.md')
  })

  it('keeps the Owner column and the shared rows on the team edition', async () => {
    const container = await mount({
      callerId: 'local',
      bucketLabels,
      readHomeRows: async () => [ownerRow, globalRow],
    })
    const table = tableOf(container)
    const headers = [...table.querySelectorAll('thead th')].map(th => th.textContent)
    expect(headers).toEqual(['标题', '位置', '所有者', '创建时间', '最近访问', '状态', '操作'])
    expect(table.textContent).toContain('制度.md')
    expect(table.textContent).toContain('全局')
  })
})