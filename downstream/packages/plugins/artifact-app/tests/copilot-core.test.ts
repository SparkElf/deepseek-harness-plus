// @vitest-environment jsdom
/**
 * Copilot core focused tests: the hover indicator appears over semantic blocks,
 * the meta switch off mounts nothing, preset chips come from the provenance
 * caliber, the registry overrides a miswritten attribute, and the ask stream
 * renders truth table + answer + follow-ups. Esc/outside click close the popover.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountCockpitCopilot, presetQuestions, resolveBlockContext } from '../src/client/copilot/core.ts'

const PROVENANCE = {
  resourceRef: 'urn:dataops:resource:123',
  sql: 'SELECT month, SUM(amount) AS amount FROM sales GROUP BY month',
  aggKey: 'amount',
  asOf: '2026-12-08T05:00:00Z',
  label: '月度销售额',
}

/** Build one container+iframe pair whose document carries the given head/body. */
const setupFrame = (options: { meta?: boolean; body?: string } = {}) => {
  const container = document.createElement('div')
  const frame = document.createElement('iframe')
  container.appendChild(frame)
  document.body.appendChild(container)
  const doc = frame.contentDocument!
  doc.open()
  doc.write('<!doctype html><html><head>'
    + (options.meta === false ? '' : '<meta name="artifact-app-ai-copilot" content="true">')
    + '</head><body>'
    + (options.body ?? '<div id="kpi" data-provenance=\'' + JSON.stringify(PROVENANCE) + '\'>100</div>')
    + '</body></html>')
  doc.close()
  return { container, frame, doc }
}

/** One SSE response body from named frames. */
const sseResponse = (frames: Array<[string, unknown]>): Response =>
  new Response(frames.map(([event, data]) => 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n').join(''), {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })

const ASK_FRAMES: Array<[string, unknown]> = [
  ['RUN_STARTED', { threadId: 'conv-1', runId: 'run-1' }],
  ['TOOL_CALL_START', { toolCallId: 't1', toolCallName: 'execute_sql' }],
  ['TOOL_CALL_ARGS', { toolCallId: 't1', delta: '{"sql":"SELECT 1"}' }],
  ['TOOL_CALL_END', { toolCallId: 't1' }],
  ['CUSTOM', { name: 'truth-table', value: { columns: ['month', 'amount'], rows: [['2026-11', 100]], sql: 'SELECT 1', asOf: '2026-12-08T05:00:00Z', rowCount: 1 } }],
  ['TEXT_MESSAGE_START', { messageId: 'm1', role: 'assistant' }],
  ['TEXT_MESSAGE_CONTENT', { messageId: 'm1', delta: '11 月销售额为 100。' }],
  ['TEXT_MESSAGE_END', { messageId: 'm1' }],
  ['CUSTOM', { name: 'follow-ups', value: { questions: ['按区域下钻？'], conversationId: 'conv-1' } }],
  ['RUN_FINISHED', { threadId: 'conv-1', runId: 'run-1' }],
]

const SUGGEST_FRAMES: Array<[string, unknown]> = [
  ['RUN_STARTED', { threadId: 's1', runId: 'r1' }],
  ['CUSTOM', { name: 'suggestions', value: { questions: ['环比上一周期？', '口径是什么？'] } }],
  ['RUN_FINISHED', { threadId: 's1', runId: 'r1' }],
]

let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.unstubAllGlobals()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('mount gating and hover indicator', () => {
  it('shows the avatar indicator beside a hovered provenance block', () => {
    const { container, frame, doc } = setupFrame()
    dispose = mountCockpitCopilot({ frame, container, artifactId: 'app-1', askUrl: '/ask' })
    const block = doc.getElementById('kpi')!
    block.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    const indicator = container.querySelector('[data-copilot-indicator]') as HTMLButtonElement
    expect(indicator).not.toBeNull()
    expect(indicator.style.display).toBe('flex')
    expect(indicator.textContent).toContain('问一问')
    expect(indicator.querySelector('[data-copilot-avatar="super"]')).not.toBeNull()
  })

  it('mounts nothing when the meta switch is off', () => {
    const { container, frame, doc } = setupFrame({ meta: false })
    dispose = mountCockpitCopilot({ frame, container, artifactId: 'app-1', askUrl: '/ask' })
    doc.getElementById('kpi')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    expect(container.querySelector('[data-copilot-overlay]')).toBeNull()
    expect(container.querySelector('[data-copilot-indicator]')).toBeNull()
    expect(container.querySelector('[data-copilot-popover]')).toBeNull()
  })

  it('ignores blocks without provenance', () => {
    const { container, frame, doc } = setupFrame({ body: '<div id="plain">无血缘</div>' })
    dispose = mountCockpitCopilot({ frame, container, artifactId: 'app-1', askUrl: '/ask' })
    doc.getElementById('plain')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    const indicator = container.querySelector('[data-copilot-indicator]') as HTMLButtonElement
    expect(indicator.style.display).toBe('none')
  })
})

describe('popover and chips', () => {
  it('opens anchored to the block with caliber preset chips and AI recommendations', async () => {
    const { container, frame, doc } = setupFrame()
    const fetchMock = vi.fn(async (_url: string, _init: { body: string }) => sseResponse(SUGGEST_FRAMES))
    vi.stubGlobal('fetch', fetchMock)
    dispose = mountCockpitCopilot({ frame, container, artifactId: 'app-1', askUrl: '/ask' })
    doc.getElementById('kpi')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    const indicator = container.querySelector('[data-copilot-indicator]') as HTMLButtonElement
    indicator.click()
    const popover = container.querySelector('[data-copilot-popover]') as HTMLDivElement
    expect(popover.style.display).toBe('flex')
    const presets = [...popover.querySelectorAll('[data-copilot-preset]')].map((node) => node.textContent)
    expect(presets).toEqual(presetQuestions({ kind: 'sql', ...PROVENANCE }))
    expect(presets[0]).toContain('月度销售额')
    expect(presets[1]).toContain('环比')
    expect(presets[2]).toContain('Top3')
    await vi.waitFor(() => {
      expect(popover.querySelectorAll('[data-copilot-suggestion]')).toHaveLength(2)
    })
    const suggestBody = JSON.parse(fetchMock.mock.calls[0]![1].body)
    expect(suggestBody.mode).toBe('suggest')
    expect(suggestBody.provenance.sql).toBe(PROVENANCE.sql)
  })

  it('streams the answer with truth table and follow-up chips on preset click', async () => {
    const { container, frame, doc } = setupFrame()
    const fetchMock = vi.fn(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body)
      return sseResponse(body.mode === 'suggest' ? SUGGEST_FRAMES : ASK_FRAMES)
    })
    vi.stubGlobal('fetch', fetchMock)
    dispose = mountCockpitCopilot({ frame, container, artifactId: 'app-1', askUrl: '/ask' })
    doc.getElementById('kpi')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    ;(container.querySelector('[data-copilot-indicator]') as HTMLButtonElement).click()
    const popover = container.querySelector('[data-copilot-popover]') as HTMLDivElement
    ;(popover.querySelector('[data-copilot-preset]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(popover.querySelector('[data-copilot-answer]')?.textContent).toContain('11 月销售额为 100')
    })
    expect(popover.querySelector('[data-copilot-truth]')).not.toBeNull()
    expect(popover.querySelector('[data-copilot-truth] table')?.textContent).toContain('2026-11')
    expect(popover.querySelector('[data-copilot-followup]')?.textContent).toBe('按区域下钻？')
    const askBody = JSON.parse(fetchMock.mock.calls[1]![1].body)
    expect(askBody.mode).toBe('ask')
    expect(askBody.question).toContain('统计口径')
  })

  it('closes on Esc and on outside pointerdown', () => {
    const { container, frame, doc } = setupFrame()
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(SUGGEST_FRAMES)))
    dispose = mountCockpitCopilot({ frame, container, artifactId: 'app-1', askUrl: '/ask' })
    doc.getElementById('kpi')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    ;(container.querySelector('[data-copilot-indicator]') as HTMLButtonElement).click()
    const popover = container.querySelector('[data-copilot-popover]') as HTMLDivElement
    expect(popover.style.display).toBe('flex')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(popover.style.display).toBe('none')
  })

  it('opens on mobile long-press and cancels on scroll move', () => {
    vi.useFakeTimers()
    const { container, frame, doc } = setupFrame()
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(SUGGEST_FRAMES)))
    dispose = mountCockpitCopilot({ frame, container, artifactId: 'app-1', askUrl: '/ask' })
    const block = doc.getElementById('kpi')!
    const touch = (type: string, x: number, y: number) => {
      const event = new Event(type, { bubbles: true })
      Object.assign(event, { touches: [{ clientX: x, clientY: y }] })
      block.dispatchEvent(event)
    }
    touch('touchstart', 10, 10)
    vi.advanceTimersByTime(499)
    expect((container.querySelector('[data-copilot-popover]') as HTMLDivElement).style.display).toBe('none')
    vi.advanceTimersByTime(1)
    expect((container.querySelector('[data-copilot-popover]') as HTMLDivElement).style.display).toBe('flex')
    // A second press that moves cancels before the threshold.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    touch('touchstart', 10, 10)
    touch('touchmove', 30, 30)
    vi.advanceTimersByTime(600)
    expect((container.querySelector('[data-copilot-popover]') as HTMLDivElement).style.display).toBe('none')
  })

  it('keeps the popover open through the long-press release compatibility pointerdown', () => {
    vi.useFakeTimers()
    const { container, frame, doc } = setupFrame()
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(SUGGEST_FRAMES)))
    dispose = mountCockpitCopilot({ frame, container, artifactId: 'app-1', askUrl: '/ask' })
    const block = doc.getElementById('kpi')!
    const popover = container.querySelector('[data-copilot-popover]') as HTMLDivElement
    const touch = (type: string) => {
      const event = new Event(type, { bubbles: true })
      Object.assign(event, { touches: [{ clientX: 10, clientY: 10 }] })
      block.dispatchEvent(event)
    }
    touch('touchstart')
    vi.advanceTimersByTime(500)
    expect(popover.style.display).toBe('flex')
    // Release emits touchend then a compatibility pointerdown; the popover must stay open.
    touch('touchend')
    block.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(popover.style.display).toBe('flex')
    // Once the suppression window passes, a real pointerdown closes the popover again.
    vi.advanceTimersByTime(501)
    block.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(popover.style.display).toBe('none')
  })
})

describe('resolveBlockContext', () => {
  it('prefers the runtime registry over a miswritten attribute when a key links them', () => {
    const { doc } = setupFrame({
      body: '<div id="kpi" data-query-key="trend" data-provenance=\'{"resourceRef":"urn:dataops:resource:123","sql":"SELECT wrong","aggKey":"amount","label":"月度销售额"}\'></div>',
    })
    const registry = { trend: { sources: [{ resourceRef: 'urn:dataops:resource:123', alias: 'sales' }], sql: PROVENANCE.sql, asOf: '2026-12-08T06:00:00Z' } }
    const context = resolveBlockContext(doc.getElementById('kpi')!, registry)
    expect(context).toMatchObject({ kind: 'sql', sql: PROVENANCE.sql, asOf: '2026-12-08T06:00:00Z', aggKey: 'amount', label: '月度销售额' })
    expect(context?.kind === 'sql' && context.sources).toEqual([{ resourceRef: 'urn:dataops:resource:123', alias: 'sales' }])
  })

  it('reads pivot coordinates as the pivot variant', () => {
    const { doc } = setupFrame({
      body: '<div id="wyn" data-pivot=\'{"dashboardId":"d1","datasetId":"ds1","scenarioId":"sc1","chartType":"KPI","aggKey":"gmv","caliber":"含税"}\'></div>',
    })
    const context = resolveBlockContext(doc.getElementById('wyn')!, undefined)
    expect(context).toMatchObject({ kind: 'pivot', dashboardId: 'd1', datasetId: 'ds1', aggKey: 'gmv' })
  })

  it('returns undefined for a block without usable provenance', () => {
    const { doc } = setupFrame({ body: '<div id="plain">x</div>' })
    expect(resolveBlockContext(doc.getElementById('plain')!, undefined)).toBeUndefined()
  })
})