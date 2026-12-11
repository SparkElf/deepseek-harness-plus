/**
 * Cockpit copilot core: hover indicator, anchored popover, preset chips, AI
 * recommendations and streaming answers over one cockpit iframe.
 *
 * Pure DOM + fetch, no framework: the React client mounts it through
 * CockpitCopilot.tsx and the share shell loads the standalone IIFE build, so both
 * carriers run one implementation. The overlay renders in the parent document;
 * the core only reads the iframe's provenance attributes and the runtime's
 * window.__provenance registry, injecting nothing into the iframe. Mounting is
 * gated by the artifact's `artifact-app-ai-copilot` meta: with the switch off,
 * no listener, indicator or popover is ever created.
 *
 * @module client/copilot/core
 */

import { avatarSvg } from './avatar.ts'

/** One query source declared by a block. */
export interface CopilotSource {
  resourceRef: string
  alias: string
}

/** Unified popover context: the sql variant (self-authored) or pivot variant (managed Wyn). */
export type CopilotContext =
  | { kind: 'sql'; resourceRef: string; sql: string; aggKey?: string; asOf?: string; label?: string; sources?: CopilotSource[] }
  | { kind: 'pivot'; dashboardId: string; datasetId: string; scenarioId?: string; chartType?: string; aggKey?: string; caliber?: string }

/** Options for mounting the copilot over one cockpit iframe. */
export interface CopilotMountOptions {
  /** The cockpit iframe (same-origin render route). */
  frame: HTMLIFrameElement
  /** Positioned ancestor the overlay lives in; the core sets position:relative when static. */
  container: HTMLElement
  /** Cockpit id sent with every ask. */
  artifactId: string
  /** Ask endpoint URL, relative to the parent document base. */
  askUrl: string
  /** Register the WebMCP ask-metric tool; default false. */
  webMcp?: boolean
  /** Avatar catalog key for the indicator; default `super`. */
  avatarKey?: string
}

/** Blocks the copilot treats as semantic: provenance, registry key or pivot coordinates. */
const BLOCK_SELECTOR = '[data-provenance],[data-query-key],[data-pivot]'
const META_SELECTOR = 'meta[name="artifact-app-ai-copilot"]'
const POPOVER_WIDTH = 320
const LONG_PRESS_MS = 500
/** Window after a long-press touchend during which compatibility pointerdown is ignored. */
const LONG_PRESS_COMPAT_SUPPRESS_MS = 500
const HIDE_DELAY_MS = 250

/** Preset question chips generated from the block's caliber (口径/环比/下钻 top3). */
export function presetQuestions(context: CopilotContext): string[] {
  if (context.kind === 'pivot') {
    const label = context.aggKey ?? '该指标'
    return [`「${label}」的统计口径是什么？`, `「${label}」环比上一周期变化多少？`, `按维度下钻，看「${label}」的 Top3 构成`]
  }
  const label = context.label ?? context.aggKey ?? '该指标'
  return [`「${label}」的统计口径是什么？`, `「${label}」环比上一周期变化多少？`, `按维度下钻，看「${label}」的 Top3 构成`]
}

/** Read a non-empty string field. */
function str(record: Record<string, unknown>, field: string): string | undefined {
  const value = record[field]
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

/**
 * Narrow one event target to an Element by nodeType, not instanceof: iframe
 * documents live in another realm, so their nodes fail the parent's constructors.
 */
function asElement(value: EventTarget | null): Element | null {
  return value !== null && (value as Node).nodeType === 1 ? value as Element : null
}

/** Parse one JSON attribute; invalid JSON yields undefined. */
function parseJsonAttr(raw: string | null): Record<string, unknown> | undefined {
  if (raw === null || raw.trim() === '') return undefined
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined
  } catch { return undefined }
}

/**
 * Resolve one block's unified context: data-provenance attribute first, with the
 * runtime registry (window.__provenance[key]) overriding sources/sql/asOf when the
 * block carries a data-query-key the runtime recorded.
 * @param block - the semantic block element.
 * @param registry - the iframe runtime's provenance registry, when readable.
 */
export function resolveBlockContext(block: Element, registry: Record<string, unknown> | undefined): CopilotContext | undefined {
  const pivot = parseJsonAttr(block.getAttribute('data-pivot'))
  if (pivot !== undefined) {
    const dashboardId = str(pivot, 'dashboardId')
    const datasetId = str(pivot, 'datasetId')
    if (dashboardId !== undefined && datasetId !== undefined) {
      return {
        kind: 'pivot', dashboardId, datasetId,
        ...(str(pivot, 'scenarioId') !== undefined ? { scenarioId: str(pivot, 'scenarioId') } : {}),
        ...(str(pivot, 'chartType') !== undefined ? { chartType: str(pivot, 'chartType') } : {}),
        ...(str(pivot, 'aggKey') !== undefined ? { aggKey: str(pivot, 'aggKey') } : {}),
        ...(str(pivot, 'caliber') !== undefined ? { caliber: str(pivot, 'caliber') } : {}),
      }
    }
  }
  const attr = parseJsonAttr(block.getAttribute('data-provenance'))
  const key = block.getAttribute('data-query-key') ?? (attr !== undefined ? str(attr, 'key') : undefined)
  const entry = key !== undefined && key !== null && registry !== undefined ? parseJsonAttr(JSON.stringify(registry[key] ?? null)) : undefined
  const entrySources = entry !== undefined && Array.isArray(entry.sources)
    ? (entry.sources as unknown[]).flatMap((item) => {
      if (item === null || typeof item !== 'object') return []
      const source = item as Record<string, unknown>
      const resourceRef = str(source, 'resourceRef')
      const alias = str(source, 'alias')
      return resourceRef !== undefined && alias !== undefined ? [{ resourceRef, alias }] : []
    })
    : undefined
  const sql = entry !== undefined ? str(entry, 'sql') : attr !== undefined ? str(attr, 'sql') : undefined
  const resourceRef = (attr !== undefined ? str(attr, 'resourceRef') : undefined)
    ?? (entrySources !== undefined && entrySources.length > 0 ? entrySources[0]!.resourceRef : undefined)
  if (sql === undefined || resourceRef === undefined) return undefined
  const attrSources = attr !== undefined && Array.isArray(attr.sources)
    ? (attr.sources as unknown[]).flatMap((item) => {
      if (item === null || typeof item !== 'object') return []
      const source = item as Record<string, unknown>
      const ref = str(source, 'resourceRef')
      const alias = str(source, 'alias')
      return ref !== undefined && alias !== undefined ? [{ resourceRef: ref, alias }] : []
    })
    : undefined
  const sources = entrySources ?? attrSources
  return {
    kind: 'sql', resourceRef, sql,
    ...(attr !== undefined && str(attr, 'aggKey') !== undefined ? { aggKey: str(attr, 'aggKey') } : {}),
    ...(entry !== undefined && str(entry, 'asOf') !== undefined ? { asOf: str(entry, 'asOf') } : attr !== undefined && str(attr, 'asOf') !== undefined ? { asOf: str(attr, 'asOf') } : {}),
    ...(attr !== undefined && str(attr, 'label') !== undefined ? { label: str(attr, 'label') } : {}),
    ...(sources !== undefined && sources.length > 0 ? { sources } : {}),
  }
}

/** Create one element with inline styles and text children. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, styles: Partial<CSSStyleDeclaration>, attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  Object.assign(node.style, styles)
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value)
  return node
}

/** One SSE frame handler. */
type SseHandler = (event: string, data: Record<string, unknown>) => void

/** Stream one ask POST, dispatching AG-UI subset frames; throws on HTTP or RUN_ERROR. */
async function streamAsk(askUrl: string, body: Record<string, unknown>, onEvent: SseHandler, signal: AbortSignal): Promise<void> {
  const response = await fetch(askUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: unknown }
    const error = new Error(typeof payload.error === 'string' ? payload.error : 'HTTP ' + String(response.status)) as Error & { status?: number }
    error.status = response.status
    throw error
  }
  const reader = response.body?.getReader()
  if (reader === undefined) throw new Error('浏览器不支持流式回答')
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let split = buffer.indexOf('\n\n')
    while (split >= 0) {
      const frame = buffer.slice(0, split)
      buffer = buffer.slice(split + 2)
      let event = 'message'
      let data = ''
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) data += line.slice(5).trim()
      }
      if (data !== '') {
        const parsed = JSON.parse(data) as Record<string, unknown>
        if (event === 'RUN_ERROR') throw new Error(typeof parsed.message === 'string' ? parsed.message : '回答失败')
        onEvent(event, parsed)
      }
      split = buffer.indexOf('\n\n')
    }
  }
}

/** Read the runtime registry from the iframe window; cross-origin reads yield undefined. */
function readRegistry(frame: HTMLIFrameElement): Record<string, unknown> | undefined {
  try {
    const registry = (frame.contentWindow as unknown as { __provenance?: unknown } | null)?.__provenance
    return registry !== null && typeof registry === 'object' ? registry as Record<string, unknown> : undefined
  } catch { return undefined }
}

/** Whether the iframe document carries the copilot meta switch in the on position. */
function copilotMetaOn(frame: HTMLIFrameElement): boolean {
  try {
    const meta = frame.contentDocument?.querySelector(META_SELECTOR)
    return meta?.getAttribute('content') === 'true'
  } catch { return false }
}

/**
 * Mount the copilot over one cockpit iframe; returns the disposer.
 * With the meta switch off the disposer only removes the load probe: no overlay,
 * listener or WebMCP tool is created.
 * @param options - frame, container, artifact id, ask URL and optional switches.
 */
export function mountCockpitCopilot(options: CopilotMountOptions): () => void {
  const { frame, container, artifactId, askUrl } = options
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative'

  let overlay: HTMLDivElement | null = null
  let indicator: HTMLButtonElement | null = null
  let popover: HTMLDivElement | null = null
  let input: HTMLInputElement | null = null
  let answerBox: HTMLDivElement | null = null
  let chipBox: HTMLDivElement | null = null
  let suggestBox: HTMLDivElement | null = null
  let errorLine: HTMLDivElement | null = null
  let headerLabel: HTMLDivElement | null = null
  let headerCaliber: HTMLDivElement | null = null

  let currentBlock: Element | null = null
  let currentContext: CopilotContext | undefined
  let open = false
  let busy = false
  let conversationId: string | undefined
  let runController: AbortController | null = null
  let hideTimer: number | undefined
  let pressTimer: number | undefined
  let pressStart: { x: number; y: number } | null = null
  let longPressOpened = false
  let suppressPointerUntil = 0
  let disposed = false
  let docCleanups: Array<() => void> = []
  let webMcpRegistered = false

  const clearHide = (): void => { if (hideTimer !== undefined) { window.clearTimeout(hideTimer); hideTimer = undefined } }
  const scheduleHide = (): void => {
    clearHide()
    if (open) return
    hideTimer = window.setTimeout(() => { if (indicator !== null) indicator.style.display = 'none'; currentBlock = null }, HIDE_DELAY_MS)
  }

  /** Container-relative anchor of one iframe block, or null when it scrolled out of view. */
  const blockAnchor = (block: Element): { left: number; top: number; right: number; bottom: number } | null => {
    const doc = frame.contentDocument
    if (doc === null || !block.isConnected) return null
    const rect = block.getBoundingClientRect()
    const view = doc.documentElement
    if (rect.bottom < 0 || rect.top > view.clientHeight || rect.right < 0 || rect.left > view.clientWidth) return null
    const frameRect = frame.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    const dx = frameRect.left - containerRect.left
    const dy = frameRect.top - containerRect.top
    return { left: dx + rect.left, top: dy + rect.top, right: dx + rect.right, bottom: dy + rect.bottom }
  }

  const positionIndicator = (): void => {
    if (indicator === null || currentBlock === null) return
    const anchor = blockAnchor(currentBlock)
    if (anchor === null) { indicator.style.display = 'none'; return }
    const width = container.clientWidth
    indicator.style.display = 'flex'
    const indicatorWidth = indicator.offsetWidth || 92
    let left = anchor.right + 8
    if (left + indicatorWidth > width - 4) left = Math.max(4, anchor.left - indicatorWidth - 8)
    indicator.style.left = String(Math.max(4, left)) + 'px'
    indicator.style.top = String(Math.max(4, anchor.top)) + 'px'
  }

  const positionPopover = (): void => {
    if (popover === null || currentBlock === null) return
    const anchor = blockAnchor(currentBlock)
    if (anchor === null) { closePopover(); return }
    const width = container.clientWidth
    const height = container.clientHeight
    popover.style.maxHeight = String(Math.max(200, Math.floor(height * 0.7))) + 'px'
    let left = anchor.right + 12
    if (left + POPOVER_WIDTH > width - 8) left = anchor.left - POPOVER_WIDTH - 12
    if (left < 8) left = Math.min(Math.max(8, anchor.left), Math.max(8, width - POPOVER_WIDTH - 8))
    let top = anchor.top
    const popoverHeight = popover.offsetHeight || 300
    if (top + popoverHeight > height - 8) top = Math.max(8, height - popoverHeight - 8)
    popover.style.left = String(left) + 'px'
    popover.style.top = String(top) + 'px'
  }

  const setError = (message: string | null): void => {
    if (errorLine === null) return
    errorLine.textContent = message ?? ''
    errorLine.style.display = message === null ? 'none' : 'block'
  }

  const setBusy = (value: boolean): void => {
    busy = value
    if (input !== null) input.disabled = value
    if (popover !== null) popover.setAttribute('data-busy', value ? 'true' : 'false')
  }

  const abortRun = (): void => {
    runController?.abort()
    runController = null
  }

  /** Render one truth-table event as an expandable table with the executed SQL. */
  const renderTruthTable = (value: Record<string, unknown>): void => {
    if (answerBox === null) return
    const columns = Array.isArray(value.columns) ? value.columns.map((column) => String(column)) : []
    const rows = Array.isArray(value.rows) ? value.rows as unknown[][] : []
    const details = el('details', { margin: '6px 0', fontSize: '11px', color: '#9aa4b8' }, { 'data-copilot-truth': '' })
    const summary = el('summary', { cursor: 'pointer', color: '#7aaaff' })
    summary.textContent = '真值表 · ' + String(rows.length) + ' 行（execute_sql）'
    details.appendChild(summary)
    const sql = el('code', { display: 'block', whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: '6px 0', padding: '6px 8px', background: '#0b101c', borderRadius: '6px', color: '#8ea0c8', fontSize: '10px' })
    sql.textContent = typeof value.sql === 'string' ? value.sql : ''
    details.appendChild(sql)
    const table = el('table', { borderCollapse: 'collapse', width: '100%', fontSize: '11px', color: '#e6edf7' })
    const thead = el('thead', {})
    const headRow = el('tr', {})
    for (const column of columns) {
      const th = el('th', { textAlign: 'left', padding: '3px 6px', borderBottom: '1px solid rgba(255,255,255,.14)', color: '#9aa4b8', fontWeight: '600' })
      th.textContent = column
      headRow.appendChild(th)
    }
    thead.appendChild(headRow)
    table.appendChild(thead)
    const tbody = el('tbody', {})
    for (const row of rows) {
      const tr = el('tr', {})
      for (const cell of Array.isArray(row) ? row : [row]) {
        const td = el('td', { padding: '3px 6px', borderBottom: '1px solid rgba(255,255,255,.06)' })
        td.textContent = cell === null || cell === undefined ? '' : String(cell)
        tr.appendChild(td)
      }
      tbody.appendChild(tr)
    }
    table.appendChild(tbody)
    details.appendChild(table)
    answerBox.appendChild(details)
  }

  /** Append one clickable question chip. */
  const chip = (text: string, onClick: () => void, attrs: Record<string, string> = {}): HTMLButtonElement => {
    const button = el('button', {
      border: '1px solid rgba(122,170,255,.25)', background: 'rgba(122,170,255,.12)', color: '#9cc2ff',
      borderRadius: '999px', padding: '3px 10px', fontSize: '11px', cursor: 'pointer', textAlign: 'left',
      maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    }, { type: 'button', ...attrs })
    button.textContent = text
    button.addEventListener('click', onClick)
    return button
  }

  /** Run one ask (or suggest) request and render its stream into the popover. */
  const runAsk = (question: string | null, retryOnExpired = true): void => {
    abortRun()
    const controller = new AbortController()
    runController = controller
    setError(null)
    setBusy(true)
    if (question !== null && answerBox !== null) {
      answerBox.textContent = ''
      const asked = el('div', { fontSize: '11px', color: '#7aaaff', margin: '2px 0 6px' }, { 'data-copilot-asked': '' })
      asked.textContent = '问：' + question
      answerBox.appendChild(asked)
    }
    const body: Record<string, unknown> = {
      artifactId,
      provenance: currentContext,
      mode: question === null ? 'suggest' : 'ask',
      ...(question === null ? {} : { question }),
      ...(conversationId === undefined ? {} : { conversationId }),
    }
    let text: HTMLDivElement | null = null
    void streamAsk(askUrl, body, (event, data) => {
      if (disposed) return
      if (event === 'CUSTOM') {
        const name = data.name
        const value = (data.value ?? {}) as Record<string, unknown>
        const questions = Array.isArray(value.questions) ? value.questions.filter((item): item is string => typeof item === 'string') : []
        if (name === 'suggestions' && suggestBox !== null) {
          suggestBox.textContent = ''
          for (const item of questions) {
            suggestBox.appendChild(chip(item, () => { void runAsk(item) }, { 'data-copilot-suggestion': '' }))
          }
          suggestBox.style.display = questions.length > 0 ? 'flex' : 'none'
        }
        if (name === 'truth-table') renderTruthTable(value)
        if (name === 'follow-ups' && answerBox !== null) {
          if (typeof value.conversationId === 'string') conversationId = value.conversationId
          const row = el('div', { display: 'flex', flexWrap: 'wrap', gap: '6px', margin: '8px 0 2px' }, { 'data-copilot-followups': '' })
          for (const item of questions) row.appendChild(chip(item, () => { void runAsk(item) }, { 'data-copilot-followup': '' }))
          if (questions.length > 0) answerBox.appendChild(row)
        }
      }
      if (event === 'TEXT_MESSAGE_START' && answerBox !== null) {
        text = el('div', { fontSize: '12px', lineHeight: '1.7', color: '#e6edf7', whiteSpace: 'pre-wrap', margin: '6px 0' }, { 'data-copilot-answer': '' })
        answerBox.appendChild(text)
      }
      if (event === 'TEXT_MESSAGE_CONTENT' && text !== null && typeof data.delta === 'string') {
        text.textContent += data.delta
        if (popover !== null) popover.scrollTop = popover.scrollHeight
      }
      if (event === 'RUN_FINISHED' && typeof data.threadId === 'string' && question !== null) conversationId = data.threadId
    }, controller.signal).then(() => {
      if (!disposed) setBusy(false)
    }, (error: unknown) => {
      if (disposed || controller.signal.aborted) return
      const status = (error as { status?: number }).status
      if (status === 404 && retryOnExpired && question !== null) {
        conversationId = undefined
        runAsk(question, false)
        return
      }
      setBusy(false)
      setError(error instanceof Error ? error.message : String(error))
    })
  }

  const closePopover = (): void => {
    if (!open) return
    open = false
    abortRun()
    setBusy(false)
    conversationId = undefined
    if (popover !== null) popover.style.display = 'none'
    positionIndicator()
  }

  const openPopover = (block: Element): void => {
    const context = resolveBlockContext(block, readRegistry(frame))
    if (context === undefined || popover === null) return
    abortRun()
    longPressOpened = false
    currentBlock = block
    currentContext = context
    open = true
    conversationId = undefined
    setError(null)
    if (answerBox !== null) answerBox.textContent = ''
    if (suggestBox !== null) { suggestBox.textContent = ''; suggestBox.style.display = 'none' }
    if (headerLabel !== null) headerLabel.textContent = context.kind === 'sql' ? (context.label ?? context.aggKey ?? '该指标') : (context.aggKey ?? '托管指标')
    if (headerCaliber !== null) {
      headerCaliber.textContent = context.kind === 'sql'
        ? '口径：' + (context.aggKey ?? '未标注') + ' · ' + (context.asOf ?? '实时')
        : '托管 pivot · dataset ' + context.datasetId
    }
    if (chipBox !== null) {
      chipBox.textContent = ''
      for (const question of presetQuestions(context)) {
        chipBox.appendChild(chip(question, () => { void runAsk(question) }, { 'data-copilot-preset': '' }))
      }
    }
    popover.style.display = 'flex'
    positionIndicator()
    positionPopover()
    input?.focus()
    runAsk(null)
  }

  /** Build the overlay DOM once the meta switch is confirmed on. */
  const buildOverlay = (): void => {
    if (overlay !== null) return
    overlay = el('div', { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '5' }, { 'data-copilot-overlay': '' })
    indicator = el('button', {
      position: 'absolute', display: 'none', alignItems: 'center', gap: '5px', pointerEvents: 'auto',
      border: '1px solid rgba(122,170,255,.35)', background: 'rgba(13,18,30,.94)', color: '#9cc2ff',
      borderRadius: '999px', padding: '3px 9px 3px 4px', fontSize: '11px', cursor: 'pointer',
      boxShadow: '0 4px 14px rgba(0,0,0,.4)', whiteSpace: 'nowrap',
    }, { type: 'button', 'data-copilot-indicator': '', 'aria-label': '问一问这个指标' })
    const avatarSlot = el('span', { display: 'flex' })
    avatarSlot.innerHTML = avatarSvg(options.avatarKey ?? 'super', 18)
    indicator.appendChild(avatarSlot)
    const indicatorText = el('span', {})
    indicatorText.textContent = '问一问'
    indicator.appendChild(indicatorText)
    indicator.addEventListener('mouseenter', clearHide)
    indicator.addEventListener('mouseleave', scheduleHide)
    indicator.addEventListener('click', (event) => {
      event.stopPropagation()
      if (currentBlock !== null) openPopover(currentBlock)
    })
    overlay.appendChild(indicator)

    popover = el('div', {
      position: 'absolute', display: 'none', flexDirection: 'column', gap: '8px', pointerEvents: 'auto',
      width: String(POPOVER_WIDTH) + 'px', boxSizing: 'border-box', padding: '12px',
      background: '#101625', border: '1px solid rgba(255,255,255,.12)', borderRadius: '12px',
      boxShadow: '0 16px 48px rgba(0,0,0,.5)', overflowY: 'auto', color: '#e6edf7',
      fontFamily: 'Inter,"PingFang SC","Microsoft YaHei",system-ui,sans-serif',
    }, { 'data-copilot-popover': '', role: 'dialog', 'aria-label': '问一问' })
    headerLabel = el('div', { fontSize: '12px', fontWeight: '600' }, { 'data-copilot-label': '' })
    headerCaliber = el('div', { fontSize: '10px', color: '#9aa4b8' }, { 'data-copilot-caliber': '' })
    popover.appendChild(headerLabel)
    popover.appendChild(headerCaliber)
    chipBox = el('div', { display: 'flex', flexWrap: 'wrap', gap: '6px' }, { 'data-copilot-presets': '' })
    popover.appendChild(chipBox)
    suggestBox = el('div', { display: 'none', flexWrap: 'wrap', gap: '6px' }, { 'data-copilot-suggestions': '' })
    popover.appendChild(suggestBox)
    answerBox = el('div', {}, { 'data-copilot-answers': '' })
    popover.appendChild(answerBox)
    errorLine = el('div', { display: 'none', fontSize: '11px', color: '#ff8f8f' }, { 'data-copilot-error': '', role: 'alert' })
    popover.appendChild(errorLine)
    input = el('input', {
      width: '100%', boxSizing: 'border-box', padding: '7px 10px', borderRadius: '8px',
      border: '1px solid rgba(255,255,255,.14)', background: '#0b101c', color: '#e6edf7',
      fontSize: '12px', outline: 'none',
    }, { type: 'text', placeholder: '追问这个指标…（回车提交）', 'data-copilot-input': '' })
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !busy && input !== null && input.value.trim() !== '') {
        event.preventDefault()
        void runAsk(input.value.trim())
        input.value = ''
      }
    })
    popover.appendChild(input)
    overlay.appendChild(popover)
    container.appendChild(overlay)
  }

  /** Attach the iframe-document listeners for one loaded document. */
  const attachDocListeners = (): void => {
    const doc = frame.contentDocument
    if (doc === null) return
    const onOver = (event: Event): void => {
      const block = asElement(event.target)?.closest(BLOCK_SELECTOR)
      if (block === null || block === undefined) return
      clearHide()
      currentBlock = block
      positionIndicator()
    }
    const onOut = (event: Event): void => {
      const mouse = event as MouseEvent
      const block = asElement(mouse.target)?.closest(BLOCK_SELECTOR)
      if (block === null || block === undefined) return
      const related = mouse.relatedTarget as Node | null
      if (related !== null && (block.contains(related) || indicator?.contains(related) === true)) return
      scheduleHide()
    }
    const onPointerDown = (): void => {
      // A long-press opens the popover while the finger is down; the browser then emits a
      // compatibility pointerdown on release. Ignore it so the popover stays open.
      if (Date.now() < suppressPointerUntil) return
      closePopover()
    }
    const onKeyDown = (event: Event): void => { if ((event as KeyboardEvent).key === 'Escape') closePopover() }
    const onScroll = (): void => { if (open) positionPopover(); positionIndicator() }
    const onTouchStart = (event: Event): void => {
      const touch = event as TouchEvent
      const block = asElement(touch.target)?.closest(BLOCK_SELECTOR)
      if (block === null || block === undefined || touch.touches.length !== 1) return
      const point = touch.touches[0]!
      pressStart = { x: point.clientX, y: point.clientY }
      if (pressTimer !== undefined) window.clearTimeout(pressTimer)
      pressTimer = window.setTimeout(() => { pressTimer = undefined; openPopover(block); longPressOpened = true }, LONG_PRESS_MS)
    }
    const onTouchMove = (event: Event): void => {
      if (pressTimer === undefined || pressStart === null) return
      const point = (event as TouchEvent).touches[0]
      if (point === undefined) return
      if (Math.abs(point.clientX - pressStart.x) > 10 || Math.abs(point.clientY - pressStart.y) > 10) {
        window.clearTimeout(pressTimer)
        pressTimer = undefined
      }
    }
    const onTouchEnd = (): void => {
      if (pressTimer !== undefined) { window.clearTimeout(pressTimer); pressTimer = undefined }
      if (longPressOpened) { suppressPointerUntil = Date.now() + LONG_PRESS_COMPAT_SUPPRESS_MS; longPressOpened = false }
    }
    doc.addEventListener('mouseover', onOver)
    doc.addEventListener('mouseout', onOut)
    doc.addEventListener('pointerdown', onPointerDown)
    doc.addEventListener('keydown', onKeyDown)
    doc.addEventListener('scroll', onScroll, true)
    doc.addEventListener('touchstart', onTouchStart, { passive: true })
    doc.addEventListener('touchmove', onTouchMove, { passive: true })
    doc.addEventListener('touchend', onTouchEnd)
    doc.addEventListener('touchcancel', onTouchEnd)
    docCleanups.push(() => {
      doc.removeEventListener('mouseover', onOver)
      doc.removeEventListener('mouseout', onOut)
      doc.removeEventListener('pointerdown', onPointerDown)
      doc.removeEventListener('keydown', onKeyDown)
      doc.removeEventListener('scroll', onScroll, true)
      doc.removeEventListener('touchstart', onTouchStart)
      doc.removeEventListener('touchmove', onTouchMove)
      doc.removeEventListener('touchend', onTouchEnd)
      doc.removeEventListener('touchcancel', onTouchEnd)
    })
  }

  const detachDocListeners = (): void => {
    for (const cleanup of docCleanups) cleanup()
    docCleanups = []
  }

  /** One iframe (re)load: re-read the meta switch and re-attach document listeners. */
  const onFrameLoad = (): void => {
    if (disposed) return
    detachDocListeners()
    closePopover()
    if (!copilotMetaOn(frame)) {
      if (overlay !== null) { overlay.remove(); overlay = null; indicator = null; popover = null }
      return
    }
    buildOverlay()
    attachDocListeners()
  }

  const onParentPointerDown = (event: Event): void => {
    const target = event.target as Node | null
    if (target === null) return
    if (popover?.contains(target) === true || indicator?.contains(target) === true) return
    closePopover()
  }
  const onParentKeyDown = (event: Event): void => { if ((event as KeyboardEvent).key === 'Escape') closePopover() }
  const onResize = (): void => { if (open) positionPopover(); positionIndicator() }

  frame.addEventListener('load', onFrameLoad)
  document.addEventListener('pointerdown', onParentPointerDown)
  document.addEventListener('keydown', onParentKeyDown)
  window.addEventListener('resize', onResize)

  if (options.webMcp === true) {
    const modelContext = (navigator as unknown as {
      modelContext?: { registerTool?: (tool: unknown) => unknown; unregisterTool?: (name: string) => unknown }
    }).modelContext
    if (modelContext?.registerTool !== undefined) {
      try {
        void modelContext.registerTool({
          name: 'ask-metric',
          description: '问一问驾驶舱指标：以块声明的 SQL 口径为种子改参重跑，真值表+解释。',
          inputSchema: { type: 'object', properties: { question: { type: 'string', description: '要问的问题' } }, required: ['question'] },
          execute: async (args: { question?: string }) => {
            const doc = frame.contentDocument
            const block = doc?.querySelector(BLOCK_SELECTOR)
            if (block === null || block === undefined || typeof args.question !== 'string') return { opened: false }
            openPopover(block)
            runAsk(args.question)
            return { opened: true }
          },
        })
        webMcpRegistered = true
      } catch { /* WebMCP 不可用不影响浮窗 */ }
    }
  }

  // The frame may already be loaded (React mounts after load, or a reload raced).
  if (frame.contentDocument?.readyState === 'complete') onFrameLoad()

  return () => {
    disposed = true
    abortRun()
    clearHide()
    if (pressTimer !== undefined) window.clearTimeout(pressTimer)
    detachDocListeners()
    frame.removeEventListener('load', onFrameLoad)
    document.removeEventListener('pointerdown', onParentPointerDown)
    document.removeEventListener('keydown', onParentKeyDown)
    window.removeEventListener('resize', onResize)
    if (webMcpRegistered) {
      const modelContext = (navigator as unknown as { modelContext?: { unregisterTool?: (name: string) => unknown } }).modelContext
      try { void modelContext?.unregisterTool?.('ask-metric') } catch { /* already gone */ }
    }
    overlay?.remove()
    overlay = null
    indicator = null
    popover = null
  }
}
