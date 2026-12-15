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
const DIRECTORY_EDIT_PATH_LABELS = ['编辑路径', 'Edit path'] as const
const DIRECTORY_OPEN_LABELS = ['打开', 'Open'] as const

/** Complete the directory picker dialog by typing the workspace directory and opening it. */
export async function pickWorkspaceDirectory(ui: UiFlowSession, directory: string): Promise<WorkspaceRowsSnapshot> {
  const labels = { editPath: DIRECTORY_EDIT_PATH_LABELS, open: DIRECTORY_OPEN_LABELS }
  await waitUntil('workspace directory picker', async () => {
    return (await ui.locator('[role="dialog"]').count()) > 0
  })
  const openedEditor = await ui.evaluate((names: readonly string[]) => {
    const button = [...document.querySelectorAll('button[aria-label]')].find((node) => {
      const aria = (node.getAttribute('aria-label') ?? '').trim()
      return names.includes(aria)
    }) as HTMLButtonElement | undefined
    if (!button) return false
    button.click()
    return true
  }, labels.editPath)
  if (!openedEditor) {
    throw new Error('Directory picker path editor button was not found')
  }
  await waitUntil('directory picker path input', async () => {
    return ui.evaluate((names: readonly string[]) => {
      return [...document.querySelectorAll('input[aria-label]')].some((node) => names.includes((node.getAttribute('aria-label') ?? '').trim()))
    }, labels.editPath)
  })
  await ui.evaluate(({ names, value }: { names: readonly string[]; value: string }) => {
    const input = [...document.querySelectorAll('input[aria-label]')].find((node) => names.includes((node.getAttribute('aria-label') ?? '').trim())) as HTMLInputElement | undefined
    if (!input) return
    input.focus()
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, { names: labels.editPath, value: directory })
  await ui.keyboardPress('Enter')
  await waitUntil('directory picker navigated to workspace', async () => {
    const text = await ui.evaluate(() => document.querySelector('[role="dialog"]')?.textContent ?? '')
    return text.includes(directory) || text.includes(directory.split('/').filter(Boolean).pop() ?? directory)
  }).catch(() => undefined)
  const clickedOpen = await ui.evaluate((names: readonly string[]) => {
    const buttons = [...document.querySelectorAll('[role="dialog"] button')] as HTMLButtonElement[]
    const button = buttons.find((node) => {
      const text = (node.textContent ?? '').replace(/\s+/gu, ' ').trim()
      return names.includes(text) && !node.disabled
    })
    if (!button) return false
    button.click()
    return true
  }, labels.open)
  if (!clickedOpen) {
    throw new Error('Directory picker Open button was not found or still disabled')
  }
  await waitUntil('workspace directory dialog closed', async () => {
    return (await ui.locator('[role="dialog"]').count()) === 0
  })
  await waitUntil('workspace row created', async () => {
    return (await ui.locator('[data-row-key^="workspace:"]').count()) > 0
  })
  return readWorkspaceRows(ui)
}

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
export async function selectOrCreateWorkspace(
  ui: UiFlowSession,
  preferredName?: string,
  directory?: string,
): Promise<WorkspaceRowsSnapshot> {
  await expandSidebarGroup(ui, preferredName)
  const snapshot = await readWorkspaceRows(ui)
  if (snapshot.workspaces.length > 0) {
    const target = preferredName
      ? snapshot.workspaces.find((ws) => ws.label.toLowerCase().includes(preferredName.toLowerCase()))
      : snapshot.workspaces[0]
    if (target) {
      await expandSidebarGroup(ui, preferredName)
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
  if (directory !== undefined) {
    return pickWorkspaceDirectory(ui, directory)
  }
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
