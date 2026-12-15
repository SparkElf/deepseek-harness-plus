import type { UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import { clickFirstMatchingControl, NEW_SESSION_LABELS, sleep, waitUntil } from './_shared.ts'
import { expandSidebarGroup } from './workspace.flow.ts'

export interface SessionChromeState {
  readonly hasHeaderCorner: boolean
  readonly hasSessionPanelToggle: boolean
  readonly panelVisible: boolean
  readonly sectionCount: number
  readonly pinnedStorage: string | null
  readonly sectionOrderStorage: string | null
}

export interface SessionExportFlowResult {
  readonly mode: 'full' | 'brief'
  readonly cancelled: boolean
  readonly dialogSeen: boolean
  readonly defaultModeFull: boolean
  readonly briefModeAvailable: boolean
  readonly successDialogSeen: boolean
}

const COMPOSER_SELECTOR = '[data-composer-seat] [data-composer-input][contenteditable="true"], [role="textbox"][contenteditable="true"]'
const SEND_LABELS = ['发送消息', 'Send message'] as const
const SENDING_LABELS = ['正在发送消息', 'Sending message', '停止生成', 'Stop generating'] as const
const MORE_ACTION_LABELS = ['更多操作', 'More actions'] as const
const DOWNLOAD_MENU_LABELS = ['下载会话日志', 'Download session log'] as const
const CONFIRM_EXPORT_LABELS = ['确认导出', 'Confirm export'] as const
const CANCEL_LABELS = ['取消', 'Cancel'] as const
const CLOSE_LABELS = ['关闭', 'Close'] as const

/** Create a new session in the target or active workspace and wait for the editable composer. */
export async function createAndOpenSession(ui: UiFlowSession, workspaceName?: string): Promise<string> {
  await expandSidebarGroup(ui, workspaceName)
  const beforeCount = await ui.locator('[data-row-key^="session:"]').count()

  const clicked = await ui.evaluate(({ targetWorkspace, globalLabels }: { targetWorkspace: string | undefined; globalLabels: readonly string[] }) => {
    const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/gu, ' ').trim()
    if (targetWorkspace) {
      const wsButtons = [...document.querySelectorAll('button[aria-label]')]
      const targetBtn = wsButtons.find((btn) => {
        const aria = btn.getAttribute('aria-label') ?? ''
        return (aria.includes('新建会话') || aria.includes('New session')) && aria.includes(targetWorkspace)
      })
      if (targetBtn) {
        ;(targetBtn as HTMLElement).click()
        return true
      }
    }
    const primaryBtn = [...document.querySelectorAll('button[aria-label]')].find((btn) =>
      globalLabels.includes(clean(btn.getAttribute('aria-label'))),
    )
    if (primaryBtn) {
      ;(primaryBtn as HTMLElement).click()
      return true
    }
    return false
  }, { targetWorkspace: workspaceName, globalLabels: NEW_SESSION_LABELS })

  if (!clicked) {
    throw new Error('Could not find new-session button in DSH sidebar')
  }

  await waitUntil('active session composer and selected session row', async () => {
    const state = await ui.evaluate((prevCount: number) => {
      const composer = document.querySelector('[data-composer-seat] [data-composer-input][contenteditable="true"]')
        ?? document.querySelector('[role="textbox"][contenteditable="true"]')
      const selected = document.querySelector('[data-row-key^="session:"][aria-selected="true"]')
      const total = document.querySelectorAll('[data-row-key^="session:"]').length
      if (!composer) return null
      const selectedKey = selected?.getAttribute('data-row-key') ?? null
      if (selectedKey || total > prevCount) {
        return selectedKey ?? 'session:active'
      }
      return null
    }, beforeCount)
    return state
  }, { timeoutMs: 20000 })

  const selectedKey = await ui.evaluate(() => {
    return document.querySelector('[data-row-key^="session:"][aria-selected="true"]')?.getAttribute('data-row-key') ?? ''
  })
  return selectedKey.replace(/^session:/u, '')
}

/** Enter prompt text into the session composer, submit it, and wait until the turn settles. */
export async function sendMessageAndWaitSettled(
  ui: UiFlowSession,
  message: string,
  timeoutMs = 30000,
): Promise<void> {
  await waitUntil('editable composer ready', async () => {
    return (await ui.locator(COMPOSER_SELECTOR).count()) > 0
  })

  await ui.locator(COMPOSER_SELECTOR).first().click()
  await ui.keyboardInsertText(message)
  await waitUntil('composer text reflected', async () => {
    const text = await ui.evaluate((sel: string) => {
      const el = document.querySelector(sel)
      return (el?.textContent ?? '').trim()
    }, COMPOSER_SELECTOR)
    return text.includes(message.trim())
  }, { timeoutMs: 5000 })

  const sentByButton = await clickFirstMatchingControl(ui, SEND_LABELS, 'button')
  if (!sentByButton) {
    await ui.keyboardPress('Enter')
  }

  await waitUntil('message rendered in conversation trajectory', async () => {
    const bodyText = await ui.snapshotText()
    return bodyText.includes(message.trim())
  }, { timeoutMs })

  await waitUntil('turn generation settled', async () => {
    const busy = await ui.evaluate((busyLabels: readonly string[]) => {
      return [...document.querySelectorAll('button[aria-label]')].some((btn) =>
        busyLabels.includes((btn.getAttribute('aria-label') ?? '').trim()),
      )
    }, SENDING_LABELS)
    return !busy
  }, { timeoutMs })
}

/** Reveal the conversation session panel and inspect header chrome and localStorage layout keys. */
export async function revealSessionChrome(ui: UiFlowSession): Promise<SessionChromeState> {
  const toggled = await ui.evaluate(() => {
    const panel = document.querySelector('[data-session-panel]')
    if (panel) return false
    const toggle = document.querySelector('[data-session-panel-toggle]') as HTMLElement | null
    if (toggle) {
      toggle.click()
      return true
    }
    return false
  })
  if (toggled) {
    await sleep(200)
  }

  return ui.evaluate(() => {
    const panel = document.querySelector('[data-session-panel]')
    const sections = panel ? panel.querySelectorAll('[data-session-panel-section]').length : 0
    return {
      hasHeaderCorner: Boolean(document.querySelector('[data-conversation-header-corner]')),
      hasSessionPanelToggle: Boolean(document.querySelector('[data-session-panel-toggle]')),
      panelVisible: Boolean(panel),
      sectionCount: sections,
      pinnedStorage: window.localStorage?.getItem('dsh.sessionPanel.pinned') ?? null,
      sectionOrderStorage: window.localStorage?.getItem('dsh.sessionPanel.sectionOrder') ?? null,
    }
  })
}

/** Open the session header overflow menu and drive the export session log picker dialog. */
export async function exportSessionViaPicker(
  ui: UiFlowSession,
  options: { readonly mode?: 'full' | 'brief'; readonly cancel?: boolean } = {},
): Promise<SessionExportFlowResult> {
  const targetMode = options.mode ?? 'full'
  const shouldCancel = options.cancel === true

  const triggerClicked = await ui.evaluate((labels: readonly string[]) => {
    const header = document.querySelector('[data-conversation-header-leading]')?.closest('header')
    const scope: ParentNode = header ?? document
    const candidates = [...scope.querySelectorAll('button[data-context-menu-trigger]')]
    const preferred = candidates.find((btn) => labels.includes((btn.getAttribute('aria-label') ?? '').trim()))
      ?? candidates[0]
    if (!preferred) return false
    ;(preferred as HTMLElement).click()
    return true
  }, MORE_ACTION_LABELS)
  if (!triggerClicked) {
    throw new Error('Conversation header more-actions trigger [data-context-menu-trigger] not found')
  }

  await waitUntil('download session log menu item', async () => {
    return ui.evaluate((labels: readonly string[]) => {
      const items = [...document.querySelectorAll('button[role="menuitem"], [role="menuitem"]')]
      const match = items.find((item) => {
        const text = (item.textContent ?? '').replace(/\s+/gu, ' ').trim()
        return labels.some((label) => text.includes(label))
      })
      if (!match) return false
      ;(match as HTMLElement).click()
      return true
    }, DOWNLOAD_MENU_LABELS)
  })

  const dialogInspection = await waitUntil('export session log picker dialog', async () => {
    return ui.evaluate(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((node) =>
        /导出会话日志|Export session log/u.test(node.textContent ?? ''),
      )
      if (!dialog) return null
      const fullRadio = dialog.querySelector('input[type="radio"][value="full"]') as HTMLInputElement | null
      const briefRadio = dialog.querySelector('input[type="radio"][value="brief"]') as HTMLInputElement | null
      return {
        defaultModeFull: Boolean(fullRadio?.checked),
        briefModeAvailable: Boolean(briefRadio),
      }
    })
  })

  if (shouldCancel) {
    const cancelled = await clickFirstMatchingControl(ui, CANCEL_LABELS, '[role="dialog"] button')
    if (!cancelled) {
      throw new Error('Cancel button missing in export session log dialog')
    }
    await waitUntil('export dialog dismissed on cancel', async () => {
      return ui.evaluate(() => {
        return ![...document.querySelectorAll('[role="dialog"]')].some((node) =>
          /导出会话日志|Export session log/u.test(node.textContent ?? ''),
        )
      })
    })
    return {
      mode: targetMode,
      cancelled: true,
      dialogSeen: true,
      defaultModeFull: dialogInspection.defaultModeFull,
      briefModeAvailable: dialogInspection.briefModeAvailable,
      successDialogSeen: false,
    }
  }

  if (targetMode === 'brief') {
    const pickedBrief = await ui.evaluate(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((node) =>
        /导出会话日志|Export session log/u.test(node.textContent ?? ''),
      )
      const radio = dialog?.querySelector('input[type="radio"][value="brief"]') as HTMLInputElement | null
      if (!radio) return false
      radio.click()
      return radio.checked
    })
    if (!pickedBrief) {
      throw new Error('Brief export radio option was not selectable')
    }
  }

  const confirmed = await clickFirstMatchingControl(ui, CONFIRM_EXPORT_LABELS, '[role="dialog"] button')
  if (!confirmed) {
    throw new Error('Confirm export button missing in export session log dialog')
  }

  const successSeen = await waitUntil('export download started confirmation', async () => {
    return ui.evaluate(() => {
      const dialogs = [...document.querySelectorAll('[role="dialog"]')]
      return dialogs.some((node) => /会话导出已开始下载|Session download started/u.test(node.textContent ?? ''))
    })
  }, { timeoutMs: 25000 }).catch(() => false)

  if (successSeen) {
    await clickFirstMatchingControl(ui, CLOSE_LABELS, '[role="dialog"] button')
  }

  return {
    mode: targetMode,
    cancelled: false,
    dialogSeen: true,
    defaultModeFull: dialogInspection.defaultModeFull,
    briefModeAvailable: dialogInspection.briefModeAvailable,
    successDialogSeen: Boolean(successSeen),
  }
}
