import type { UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import { clickFirstMatchingControl, sleep, waitUntil } from './_shared.ts'

export interface WorkspaceRowInfo {
  readonly rowKey: string
  readonly label: string
  readonly expanded: boolean
  readonly sessionCount: number
}

export interface SessionRowInfo {
  readonly rowKey: string
  readonly title: string
  readonly groupLabel: string
  readonly selected: boolean
  readonly pinned: boolean
  readonly hasAvatar: boolean
  readonly hasScheduleMark: boolean
}

export interface WorkspaceRowsSnapshot {
  readonly workspaces: readonly WorkspaceRowInfo[]
  readonly sessions: readonly SessionRowInfo[]
}

const WORKSPACE_ADD_LABELS = ['添加工作区', 'Add workspace'] as const

/** Expand collapsed workspace groups in the sidebar so their child sessions become visible. */
export async function expandSidebarGroup(ui: UiFlowSession, labelPattern?: string): Promise<number> {
  const expanded = await ui.evaluate((pattern: string | undefined) => {
    const matcher = pattern ? new RegExp(pattern, 'iu') : null
    const headers = [...document.querySelectorAll('[data-row-key^="workspace:"]')]
    let clicked = 0
    for (const header of headers) {
      const text = (header.textContent ?? '').replace(/\s+/gu, ' ').trim()
      if (matcher && !matcher.test(text)) continue
      if (header.getAttribute('aria-expanded') === 'false') {
        const trigger = (header.querySelector('button') ?? header) as HTMLElement
        trigger.click()
        clicked += 1
      }
    }
    return clicked
  }, labelPattern)
  if (expanded > 0) {
    await sleep(200)
  }
  return expanded
}

/** Select and expand an existing workspace row, or open the add-workspace control when none exist. */
export async function selectOrCreateWorkspace(ui: UiFlowSession, preferredName?: string): Promise<WorkspaceRowsSnapshot> {
  await expandSidebarGroup(ui, preferredName)
  const snapshot = await readWorkspaceRows(ui)
  if (snapshot.workspaces.length > 0) {
    const target = preferredName
      ? snapshot.workspaces.find((ws) => ws.label.toLowerCase().includes(preferredName.toLowerCase()))
      : snapshot.workspaces[0]
    if (target) {
      await ui.evaluate((key: string) => {
        const row = document.querySelector(`[data-row-key="${CSS.escape(key)}"]`) as HTMLElement | null
        row?.click()
      }, target.rowKey)
      await sleep(150)
      return readWorkspaceRows(ui)
    }
  }

  const opened = await clickFirstMatchingControl(ui, WORKSPACE_ADD_LABELS, 'button')
  if (!opened) {
    throw new Error('No workspace rows present and add-workspace trigger was not found')
  }
  await waitUntil('workspace add menu or directory dialog', async () => {
    return (await ui.locator('[role="menu"], [role="dialog"]').count()) > 0
  })
  return readWorkspaceRows(ui)
}

/** Read current workspace headers and child session rows from the sidebar DOM. */
export async function readWorkspaceRows(ui: UiFlowSession): Promise<WorkspaceRowsSnapshot> {
  return ui.evaluate(() => {
    const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/gu, ' ').trim()
    const workspaceEls = [...document.querySelectorAll('[data-row-key^="workspace:"]')]
    const workspaces = workspaceEls.map((header) => {
      const group = header.nextElementSibling?.getAttribute('role') === 'group'
        ? header.nextElementSibling
        : header.parentElement?.querySelector('[role="group"]')
      const childSessions = group ? group.querySelectorAll('[data-row-key^="session:"]').length : 0
      return {
        rowKey: header.getAttribute('data-row-key') ?? '',
        label: clean(header.textContent),
        expanded: header.getAttribute('aria-expanded') === 'true',
        sessionCount: childSessions,
      }
    })

    const sessionEls = [...document.querySelectorAll('[data-row-key^="session:"]')]
    const sessions = sessionEls.map((row) => {
      const group = row.closest('[role="group"]')
      let header = group?.previousElementSibling ?? null
      while (header && !header.getAttribute('data-row-key')?.startsWith('workspace:')) {
        header = header.previousElementSibling
      }
      return {
        rowKey: row.getAttribute('data-row-key') ?? '',
        title: clean(row.textContent),
        groupLabel: header ? clean(header.textContent) : '(ungrouped)',
        selected: row.getAttribute('aria-selected') === 'true',
        pinned: Boolean(row.querySelector('span[role="img"][aria-label="已置顶"], span[role="img"][aria-label="Pinned"]')),
        hasAvatar: Boolean(row.querySelector('[data-bot-avatar]')),
        hasScheduleMark: Boolean(row.querySelector('[data-session-schedule-mark]')),
      }
    })

    return { workspaces, sessions }
  })
}
