import type { UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'

export const GLOBAL_PANEL_NAV_LABELS = ['全局面板', 'Global panels', 'グローバルパネル'] as const
export const NEW_SESSION_LABELS = ['新建会话', 'New session'] as const
export const OVERLAY_DISMISS_LABELS = ['我知道了', '知道了', 'Got it', 'OK', '确定', '确认', '继续', 'Continue', '关闭', 'Close', '跳过', 'Skip'] as const

export async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

export async function waitUntil<T>(
  description: string,
  probe: () => Promise<T | false | null | undefined>,
  options?: { readonly timeoutMs?: number; readonly intervalMs?: number },
): Promise<T> {
  const timeoutMs = options?.timeoutMs ?? 20000
  const intervalMs = options?.intervalMs ?? 150
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  while (Date.now() < deadline) {
    try {
      const value = await probe()
      if (value !== false && value !== null && value !== undefined) {
        return value
      }
      lastError = undefined
    } catch (error) {
      lastError = error
    }
    await sleep(intervalMs)
  }
  const detail = lastError instanceof Error ? `: ${lastError.message}` : ''
  throw new Error(`Timed out after ${String(timeoutMs)}ms waiting for ${description}${detail}`)
}

export async function clickFirstMatchingControl(
  ui: UiFlowSession,
  labels: readonly string[],
  selector = 'button, [role="tab"], [role="menuitem"], [role="switch"], [role="button"]',
): Promise<boolean> {
  return ui.evaluate(({ targetLabels, sel }: { targetLabels: readonly string[]; sel: string }) => {
    const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/gu, ' ').trim()
    const nodes = [...document.querySelectorAll(sel)]
    const match = nodes.find((node) => {
      const aria = clean(node.getAttribute('aria-label'))
      const text = clean(node.textContent)
      return targetLabels.includes(aria) || targetLabels.includes(text)
    })
    if (!match) return false
    ;(match as HTMLElement).click()
    return true
  }, { targetLabels: labels, sel: selector })
}

export async function navigateGlobalPanel(
  ui: UiFlowSession,
  rowLabels: readonly string[],
  panelName: string,
): Promise<void> {
  const direct = ui.locator(`[data-testid="sidebar-panel-${panelName}"]`)
  if ((await direct.count()) > 0) {
    await direct.first().click()
    return
  }
  const clicked = await waitUntil(`global panel row '${panelName}'`, async () => {
    const ok = await ui.evaluate(({ navLabels, targets }: { navLabels: readonly string[]; targets: readonly string[] }) => {
      const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/gu, ' ').trim()
      const navs = [...document.querySelectorAll('nav[aria-label]')]
      const panelNav = navs.find((nav) => navLabels.includes(clean(nav.getAttribute('aria-label')))) ?? navs[0]
      if (!panelNav) return false
      const candidates = [...panelNav.querySelectorAll('button, a, [role="button"], [role="tab"], [role="menuitem"]')]
      const match = candidates.find((el) => {
        const text = clean(el.textContent)
        const aria = clean(el.getAttribute('aria-label'))
        return targets.some((label) => text === label || aria === label || text.includes(label))
      })
      if (!match) return false
      ;(match as HTMLElement).click()
      return true
    }, { navLabels: GLOBAL_PANEL_NAV_LABELS, targets: rowLabels })
    return ok ? true : false
  })
  if (!clicked) {
    throw new Error(`Unable to navigate to global panel '${panelName}'`)
  }
}

export async function dismissVisibleOverlays(ui: UiFlowSession): Promise<number> {
  let dismissedCount = 0
  for (let round = 0; round < 3; round += 1) {
    const dismissed = await ui.evaluate((labels: readonly string[]) => {
      const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/gu, ' ').trim()
      const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')]
      for (const dialog of dialogs) {
        const text = clean(dialog.textContent)
        const isTransientOverlay = /免责|声明|欢迎|预览版|Preview|Welcome|Disclaimer|Terms|使用前/iu.test(text)
        if (!isTransientOverlay) continue
        const btn = [...dialog.querySelectorAll('button')].find((candidate) => {
          const t = clean(candidate.textContent)
          const aria = clean(candidate.getAttribute('aria-label'))
          return labels.includes(t) || labels.includes(aria)
        })
        if (btn) {
          btn.click()
          return true
        }
      }
      const backdrops = [...document.querySelectorAll('[data-backdrop], .modal-backdrop')]
      if (backdrops.length > 0 && dialogs.length === 0) {
        for (const el of backdrops) {
          el.remove()
        }
        return true
      }
      return false
    }, OVERLAY_DISMISS_LABELS)
    if (!dismissed) break
    dismissedCount += 1
    await sleep(150)
  }
  return dismissedCount
}
