import type { UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import { sleep, waitUntil } from './_shared.ts'

export interface RightSidebarState {
  readonly sessionId: string | null
  readonly mode: 'push' | 'fullscreen' | null
  readonly open: boolean
  readonly tabCount: number
  readonly hasExpandTrigger: boolean
  readonly hasModeToggle: boolean
  readonly persistedLayout: unknown
}

/** Expand the right sidebar if collapsed and wait until its docked panel is stably open. */
export async function openRightSidebar(ui: UiFlowSession): Promise<RightSidebarState> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const state = await readRightSidebarState(ui)
    if (!state.open) {
      const expanded = await ui.evaluate(() => {
        const isShown = (button: Element): boolean => button.getClientRects().length > 0 && button.closest('[hidden]') === null
        const expands = [...document.querySelectorAll('[data-sidebar-right-expand]')].filter(isShown) as HTMLElement[]
        const toggles = [...document.querySelectorAll('[data-sidebar-right-toggle]')].filter(isShown) as HTMLElement[]
        const visible = expands[0] ?? toggles[0] ?? (document.querySelector('[data-sidebar-right-expand], [data-sidebar-right-toggle]') as HTMLElement | null)
        if (!visible) return false
        visible.click()
        return true
      })
      if (!expanded) {
        throw new Error('Right sidebar expand/toggle button not found')
      }
      await waitUntil('right sidebar opened', async () => {
        const opened = await readRightSidebarState(ui)
        return opened.open ? opened : false
      })
    }
    // A session whose surface materializes after the click can collapse the first expand;
    // wait one layout settle window before treating the panel as open.
    await sleep(250)
    if ((await readRightSidebarState(ui)).open) {
      return readRightSidebarState(ui)
    }
  }
  throw new Error('Right sidebar failed to stay open after expand attempts')
}

/** Switch right sidebar docking mode between push (docked) and fullscreen and wait for DOM update. */
export async function toggleRightSidebarDock(
  ui: UiFlowSession,
  targetMode?: 'push' | 'fullscreen',
): Promise<RightSidebarState> {
  await openRightSidebar(ui)
  const before = await readRightSidebarState(ui)
  if (targetMode && before.mode === targetMode) {
    return before
  }

  const desiredMode = targetMode ?? (before.mode === 'fullscreen' ? 'push' : 'fullscreen')
  const clicked = await ui.evaluate(() => {
    const panels = [...document.querySelectorAll('[data-sidebar-right-panel]')]
    const selected = document.querySelector('[data-row-key^="session:"][aria-selected="true"]')?.getAttribute('data-row-key')?.replace(/^session:/u, '')
    const panel = panels.find((node) => node.getAttribute('data-sidebar-right-session') === selected)
      ?? panels.find((node) => node.getAttribute('aria-hidden') !== 'true')
      ?? panels[0]
    const modeBtn = (panel?.querySelector('[data-sidebar-right-mode]') ?? document.querySelector('[data-sidebar-right-mode]')) as HTMLElement | null
    if (!modeBtn) return false
    modeBtn.click()
    return true
  })
  if (!clicked) {
    throw new Error('Right sidebar mode toggle [data-sidebar-right-mode] not found')
  }

  await waitUntil(`right sidebar mode '${desiredMode}'`, async () => {
    const state = await readRightSidebarState(ui)
    return state.open && state.mode === desiredMode
  })

  return readRightSidebarState(ui)
}

/** Read current right sidebar panel attributes, tab count, and persisted localStorage layout snapshot. */
export async function readRightSidebarState(ui: UiFlowSession): Promise<RightSidebarState> {
  return ui.evaluate(() => {
    const panels = [...document.querySelectorAll('[data-sidebar-right-panel]')]
    const selected = document.querySelector('[data-row-key^="session:"][aria-selected="true"]')?.getAttribute('data-row-key')?.replace(/^session:/u, '')
    const panel = panels.find((node) => node.getAttribute('data-sidebar-right-session') === selected)
      ?? panels.find((node) => node.getAttribute('aria-hidden') !== 'true')
      ?? panels[0]
    const sessionId = panel?.getAttribute('data-sidebar-right-session') ?? null
    const rawMode = panel?.getAttribute('data-sidebar-right-panel')
    const mode = rawMode === 'push' || rawMode === 'fullscreen' ? rawMode : null
    const open = panel?.hasAttribute('data-sidebar-right-open') ?? false
    const tabCount = panel ? panel.querySelectorAll('[data-sidebar-right-tab]').length : 0
    let persistedLayout: unknown = null
    if (sessionId) {
      const raw = window.localStorage?.getItem(`dsh.sidebar-right.v1.${sessionId}`)
      if (raw) {
        try {
          persistedLayout = JSON.parse(raw)
        } catch {
          persistedLayout = raw
        }
      }
    }
    const buttons = [...document.querySelectorAll('[data-sidebar-right-expand], [data-sidebar-right-toggle]')]
    const hasExpandTrigger = buttons.some((button) => button.getClientRects().length > 0 && button.closest('[hidden]') === null)
    return {
      sessionId,
      mode,
      open,
      tabCount,
      hasExpandTrigger,
      hasModeToggle: Boolean(panel?.querySelector('[data-sidebar-right-mode]')),
      persistedLayout,
    }
  })
}
