import type { UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import { waitUntil } from './_shared.ts'

export interface RightSidebarState {
  readonly sessionId: string | null
  readonly mode: 'push' | 'fullscreen' | null
  readonly open: boolean
  readonly tabCount: number
  readonly hasExpandTrigger: boolean
  readonly hasModeToggle: boolean
  readonly persistedLayout: unknown
}

/** Expand the right sidebar if collapsed and wait until its docked panel opens. */
export async function openRightSidebar(ui: UiFlowSession): Promise<RightSidebarState> {
  const alreadyOpen = await ui.evaluate(() => {
    const panel = document.querySelector('[data-sidebar-right-panel]')
    return panel?.hasAttribute('data-sidebar-right-open') ?? false
  })

  if (!alreadyOpen) {
    const expanded = await ui.evaluate(() => {
      const trigger = (document.querySelector('[data-sidebar-right-expand]')
        ?? document.querySelector('[data-sidebar-right-toggle]')) as HTMLElement | null
      if (!trigger) return false
      trigger.click()
      return true
    })
    if (!expanded) {
      throw new Error('Right sidebar expand/toggle button not found')
    }
    await waitUntil('right sidebar opened', async () => {
      return ui.evaluate(() => {
        const panel = document.querySelector('[data-sidebar-right-panel]')
        return Boolean(panel?.hasAttribute('data-sidebar-right-open'))
      })
    })
  }

  return readRightSidebarState(ui)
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
    const modeBtn = document.querySelector('[data-sidebar-right-mode]') as HTMLElement | null
    if (!modeBtn) return false
    modeBtn.click()
    return true
  })
  if (!clicked) {
    throw new Error('Right sidebar mode toggle [data-sidebar-right-mode] not found')
  }

  await waitUntil(`right sidebar mode '${desiredMode}'`, async () => {
    const current = await ui.evaluate(() => {
      return document.querySelector('[data-sidebar-right-panel]')?.getAttribute('data-sidebar-right-panel') ?? null
    })
    return current === desiredMode
  })

  return readRightSidebarState(ui)
}

/** Read current right sidebar panel attributes, tab count, and persisted localStorage layout snapshot. */
export async function readRightSidebarState(ui: UiFlowSession): Promise<RightSidebarState> {
  return ui.evaluate(() => {
    const panel = document.querySelector('[data-sidebar-right-panel]')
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
    return {
      sessionId,
      mode,
      open,
      tabCount,
      hasExpandTrigger: Boolean(document.querySelector('[data-sidebar-right-expand]')),
      hasModeToggle: Boolean(document.querySelector('[data-sidebar-right-mode]')),
      persistedLayout,
    }
  })
}
