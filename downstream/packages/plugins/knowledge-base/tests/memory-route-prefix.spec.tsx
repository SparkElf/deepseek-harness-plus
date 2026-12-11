// @ts-nocheck
// @vitest-environment jsdom
/**
 * The memory page's routes must survive a portal path prefix.
 *
 * The team deployment serves DSH under `/dsh/t/<token>/`; a client that fetches
 * the origin-absolute `/knowledge-base/api/...` loses the prefix and the gateway
 * answers 404, which the page renders as "memory read failed". This mounts the
 * real stateful page with a prefixed document base and a fetch stub, and asserts
 * every memory call carries the prefix (the kbApiPath contract).
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', () => {
  const passthrough = (name: string) => {
    const Component = (props: Record<string, unknown>): React.ReactElement => {
      const { children } = props as { children?: React.ReactNode }
      return <div data-stub={name}>{children}</div>
    }
    Component.displayName = name
    return Component
  }
  const exports: Record<string, unknown> = { __esModule: true }
  for (const name of ['Button', 'Input', 'Modal', 'Switch']) exports[name] = passthrough(name)
  return exports
})

const { KnowledgeMemory } = await import('../src/client/KnowledgeMemory.tsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ unmount: () => void }> = []
afterEach(() => {
  for (const entry of mounted.splice(0)) entry.unmount()
  vi.unstubAllGlobals()
})

describe('memory routes under a portal prefix', () => {
  it('resolves every memory call against the document base, not the origin root', async () => {
    Object.defineProperty(document, 'baseURI', {
      value: 'http://localhost:3000/dsh/t/tok123/',
      configurable: true,
    })
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(String(url))
      const payload = { entries: [], enabled: false, promotions: [], reviewQueue: [], shared: [] }
      return { ok: true, text: async () => JSON.stringify(payload), json: async () => payload }
    }))
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(<KnowledgeMemory t={(key: string) => key} quickConfig={{}} />)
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
    const memoryCalls = calls.filter(url => url.includes('memory.'))
    expect(memoryCalls.length).toBeGreaterThan(0)
    for (const url of memoryCalls) {
      expect(url.startsWith('/dsh/t/tok123/knowledge-base/api/memory.')).toBe(true)
    }
    expect(calls.some(url => url.startsWith('/knowledge-base/api/'))).toBe(false)
  })
})