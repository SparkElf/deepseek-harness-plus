// @vitest-environment jsdom
// Input-lag contract: typing is local-first.
// 1) per-keystroke edits fire NO action; blur/Enter deliver exactly once;
// 2) durable persistence stays debounced (no per-keystroke storage write);
// 3) computed resolution preserves node identity when nothing changed, so
//    keystrokes in an unrelated field cannot re-run node-identity effects
//    (chart setOption, mermaid render) — the measured per-keystroke cost;
// 4) submit still collects the latest keystroke value without waiting.
import './setup.ts'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GenuiActionContext } from '../src/client/action-context.ts'
import { GenuiBlock } from '../src/client/GenuiBlock.tsx'
import { evaluateComputed, resolveComputedSpec } from '../src/client/computed.ts'
import { loadBlockState } from '../src/client/interaction-store.ts'
import { resolveFence } from '../src/shared/fence-resolve.ts'

const SAVE_MS = 300

function renderBlock(spec: unknown, stateKey: string | undefined, onAction?: (a: string, p: Record<string, unknown>) => void) {
  return render(
    <GenuiActionContext.Provider value={onAction ?? (() => {})}>
      <GenuiBlock spec={spec as never} stateKey={stateKey} />
    </GenuiActionContext.Provider>,
  )
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.useRealTimers()
})
beforeEach(() => {
  vi.useFakeTimers()
})

describe('per-keystroke action silence', () => {
  const spec = { items: [
    { type: 'input', id: 'note', label: '说明', action: 'note' },
    { type: 'textarea', id: 'detail', label: '详细', action: 'detail' },
  ] }

  it('input: five keystrokes fire no action; blur delivers the final value once', () => {
    const actions: Array<[string, Record<string, unknown>]> = []
    const view = renderBlock(spec, undefined, (a, p) => actions.push([a, p]))
    const input = view.container.querySelector('input') as HTMLInputElement
    for (const value of ['h', 'he', 'hel', 'hell', 'hello']) {
      fireEvent.change(input, { target: { value } })
    }
    expect(actions).toHaveLength(0)
    fireEvent.blur(input)
    expect(actions).toEqual([['note', { type: 'input', value: 'hello', id: 'note' }]])
    // An unedited focus-out stays silent.
    fireEvent.blur(input)
    expect(actions).toHaveLength(1)
  })

  it('input: Enter after keystrokes submits immediately with submit:true', () => {
    const actions: Array<[string, Record<string, unknown>]> = []
    const view = renderBlock(spec, undefined, (a, p) => actions.push([a, p]))
    const input = view.container.querySelector('input') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.change(input, { target: { value: 'abcd' } })
    expect(actions).toHaveLength(0)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(actions).toEqual([['note', { type: 'input', value: 'abcd', id: 'note', submit: true }]])
  })

  it('textarea: keystrokes fire no action; Ctrl+Enter delivers once', () => {
    const actions: Array<[string, Record<string, unknown>]> = []
    const view = renderBlock(spec, undefined, (a, p) => actions.push([a, p]))
    const ta = view.container.querySelector('textarea') as HTMLTextAreaElement
    fireEvent.change(ta, { target: { value: 'x' } })
    fireEvent.change(ta, { target: { value: 'xy' } })
    expect(actions).toHaveLength(0)
    fireEvent.keyDown(ta, { key: 'Enter', ctrlKey: true })
    expect(actions).toEqual([['detail', { type: 'textarea', value: 'xy', id: 'detail', submit: true }]])
  })
})

describe('per-keystroke persistence stays debounced', () => {
  it('a burst of edits writes storage once, after the trailing window', () => {
    const KEY = 't:lag:1'
    const spec = { items: [{ type: 'input', id: 'note', label: '说明' }] }
    const view = renderBlock(spec, KEY)
    const input = view.container.querySelector('input') as HTMLInputElement
    for (const value of ['h', 'he', 'hel', 'hell', 'hello']) {
      fireEvent.change(input, { target: { value } })
      act(() => { vi.advanceTimersByTime(50) })
    }
    expect(loadBlockState(KEY)).toBeNull()
    act(() => { vi.advanceTimersByTime(SAVE_MS) })
    expect(loadBlockState(KEY)?.fields?.['note']).toBe('hello')
  })
})

describe('computed resolution preserves identity', () => {
  const raw = JSON.stringify({
    computed: [{ id: 'total', expr: 'people*30' }],
    items: [
      { type: 'input', id: 'people', inputType: 'number', value: '2' },
      { type: 'input', id: 'note', label: '说明' },
      { type: 'stat', label: '合计', value: '{{total}}' },
      { type: 'table', columns: ['方案', '成本'], rows: [['A', '低'], ['B', '中']] },
    ],
  })
  const spec = resolveFence(raw, { settled: true }).spec!

  it('keeps every unaffected node identical when field edits change no computed value', () => {
    const base = evaluateComputed(spec, { people: '2', note: '' })
    const resolved = resolveComputedSpec(spec, base)
    // Typing in the unrelated `note` field: identical evaluation inputs for the
    // computed refs, so every node without a computed reference keeps identity.
    const again = resolveComputedSpec(spec, evaluateComputed(spec, { people: '2', note: 'hello' }))
    expect(again.items[3]).toBe(resolved.items[3])
    expect(again.items[0]).toBe(resolved.items[0])
    expect(again.items[1]).toBe(resolved.items[1])
    expect(again.items[2]).toEqual(resolved.items[2])
  })

  it('a changed computed value replaces only the affected nodes', () => {
    const before = resolveComputedSpec(spec, evaluateComputed(spec, { people: '2' }))
    const after = resolveComputedSpec(spec, evaluateComputed(spec, { people: '3' }))
    expect(after).not.toBe(before)
    expect(after.items[2]).not.toBe(before.items[2]) // stat carries {{total}}
    expect(after.items[3]).toBe(before.items[3]) // static table untouched
    expect(after.items[0]).toBe(before.items[0]) // inputs untouched
  })

  it('a spec without computed references resolves to itself', () => {
    const staticSpec = resolveFence(JSON.stringify({ items: [
      { type: 'table', columns: ['方案', '成本'], rows: [['A', '低']] },
      { type: 'input', id: 'note', label: '说明' },
    ] }), { settled: true }).spec!
    expect(resolveComputedSpec(staticSpec, evaluateComputed(staticSpec, { note: 'hello' }))).toBe(staticSpec)
  })
})

describe('submit collects the latest keystroke value', () => {
  it('submit clicked right after typing carries the final draft (no debounce wait)', () => {
    const actions: Array<[string, Record<string, unknown>]> = []
    const spec = { items: [
      { type: 'input', id: 'note', label: '说明' },
      { type: 'submit', label: '提交', action: 'go', groups: ['note'] },
    ] }
    const view = renderBlock(spec, undefined, (a, p) => actions.push([a, p]))
    const input = view.container.querySelector('input') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'draft' } })
    fireEvent.change(input, { target: { value: 'final draft' } })
    const button = view.container.querySelector('[class*="submitRow"] button') as HTMLButtonElement
    expect(button.disabled).toBe(false)
    fireEvent.click(button)
    expect(actions).toHaveLength(1)
    expect(actions[0]![1]).toMatchObject({ type: 'submit', fields: { note: 'final draft' } })
  })
})
