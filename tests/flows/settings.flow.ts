import type { UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import { clickFirstMatchingControl, sleep, waitUntil } from './_shared.ts'

export type ThemePreferenceMode = 'light' | 'dark' | 'system'

export interface GeneralSettingsState {
  readonly modalOpen: boolean
  readonly documentTheme: string | null
  readonly colorScheme: string | null
  readonly proactivePresent: boolean
  readonly proactiveChecked: boolean | null
}

const ACCOUNT_MENU_LABELS = ['账号菜单', 'Account menu'] as const
const SETTINGS_ITEM_LABELS = ['设置', 'Settings'] as const
const GENERAL_TAB_LABELS = ['通用设置', 'General', '常规', 'Preferences'] as const
const PROACTIVE_SWITCH_LABELS = ['启用主动型智能体', 'Enable proactive agent'] as const

const THEME_LABELS: Readonly<Record<ThemePreferenceMode, readonly string[]>> = {
  light: ['浅色', 'Light'],
  dark: ['深色', 'Dark'],
  system: ['跟随系统', 'System'],
}

/** Open the DSH settings dialog from the account menu when not already visible. */
export async function openSettingsModal(ui: UiFlowSession): Promise<void> {
  const alreadyOpen = await ui.evaluate(() => {
    return Boolean(document.querySelector('[data-shortcut-modal="settings"][role="dialog"]'))
  })
  if (alreadyOpen) return

  const menuOpened = await clickFirstMatchingControl(ui, ACCOUNT_MENU_LABELS, 'button[aria-label]')
  if (!menuOpened) {
    throw new Error('Account menu button not found')
  }

  await waitUntil('settings menu item', async () => {
    return ui.evaluate((labels: readonly string[]) => {
      const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/gu, ' ').trim()
      const items = [...document.querySelectorAll('[role="menuitem"], [role="menu"] button, button')]
      const match = items.find((item) => {
        const text = clean(item.textContent)
        return labels.some((label) => text === label || text.startsWith(label))
      })
      if (!match) return false
      ;(match as HTMLElement).click()
      return true
    }, SETTINGS_ITEM_LABELS)
  })

  await waitUntil('settings modal rendered', async () => {
    return ui.evaluate(() => Boolean(document.querySelector('[data-shortcut-modal="settings"][role="dialog"]')))
  })
}

/** Open the settings modal and select the General preferences section. */
export async function openGeneralSettings(ui: UiFlowSession): Promise<void> {
  await openSettingsModal(ui)
  await ui.evaluate((labels: readonly string[]) => {
    const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/gu, ' ').trim()
    const modal = document.querySelector('[data-shortcut-modal="settings"][role="dialog"]')
    if (!modal) return false
    const tabs = [...modal.querySelectorAll('button, [role="tab"], [role="listitem"], a')]
    const match = tabs.find((node) => labels.includes(clean(node.textContent)) || labels.includes(clean(node.getAttribute('aria-label'))))
    if (!match) return false
    ;(match as HTMLElement).click()
    return true
  }, GENERAL_TAB_LABELS)
  await sleep(150)
}

/** Select light, dark, or system appearance mode inside General settings. */
export async function setThemePreference(ui: UiFlowSession, mode: ThemePreferenceMode): Promise<GeneralSettingsState> {
  await openGeneralSettings(ui)
  const labels = THEME_LABELS[mode]
  const clicked = await ui.evaluate((targetLabels: readonly string[]) => {
    const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/gu, ' ').trim()
    const modal = document.querySelector('[data-shortcut-modal="settings"][role="dialog"]') ?? document
    const candidates = [...modal.querySelectorAll('button, [role="radio"], [role="button"], label')]
    const match = candidates.find((node) => {
      const text = clean(node.textContent)
      const aria = clean(node.getAttribute('aria-label'))
      return targetLabels.includes(text) || targetLabels.includes(aria)
    })
    if (!match) return false
    ;(match as HTMLElement).click()
    return true
  }, labels)

  if (!clicked) {
    throw new Error(`Theme preference control '${mode}' not found in General settings`)
  }

  if (mode !== 'system') {
    await waitUntil(`document theme '${mode}'`, async () => {
      const theme = await ui.evaluate(() => document.documentElement.getAttribute('data-theme'))
      return theme === mode || theme === null
    }, { timeoutMs: 5000 }).catch(() => undefined)
  } else {
    await sleep(150)
  }

  return readGeneralSettingsState(ui)
}

/** Toggle the proactive agent resident switch in General settings to the target boolean state. */
export async function setProactiveToggle(ui: UiFlowSession, enabled: boolean): Promise<GeneralSettingsState> {
  await openGeneralSettings(ui)
  const current = await readGeneralSettingsState(ui)
  if (!current.proactivePresent) {
    throw new Error('Proactive agent switch was not found in General settings')
  }
  if (current.proactiveChecked === enabled) {
    return current
  }

  const toggled = await ui.evaluate((labels: readonly string[]) => {
    const modal = document.querySelector('[data-shortcut-modal="settings"][role="dialog"]') ?? document
    const sw = [...modal.querySelectorAll('[role="switch"]')].find((node) => {
      const aria = node.getAttribute('aria-label') ?? ''
      return labels.some((label) => aria.includes(label))
    }) as HTMLElement | undefined
    if (!sw) return false
    sw.click()
    return true
  }, PROACTIVE_SWITCH_LABELS)

  if (!toggled) {
    throw new Error('Failed to click proactive agent switch')
  }

  await waitUntil(`proactive switch checked=${String(enabled)}`, async () => {
    const state = await readGeneralSettingsState(ui)
    return state.proactiveChecked === enabled
  })

  return readGeneralSettingsState(ui)
}

/** Read current General settings dialog state, document theme, and proactive switch status. */
export async function readGeneralSettingsState(ui: UiFlowSession): Promise<GeneralSettingsState> {
  return ui.evaluate((labels: readonly string[]) => {
    const modal = document.querySelector('[data-shortcut-modal="settings"][role="dialog"]')
    const scope: ParentNode = modal ?? document
    const sw = [...scope.querySelectorAll('[role="switch"]')].find((node) => {
      const aria = node.getAttribute('aria-label') ?? ''
      return labels.some((label) => aria.includes(label))
    })
    const checkedAttr = sw?.getAttribute('aria-checked')
    return {
      modalOpen: Boolean(modal),
      documentTheme: document.documentElement.getAttribute('data-theme'),
      colorScheme: getComputedStyle(document.documentElement).colorScheme || null,
      proactivePresent: Boolean(sw),
      proactiveChecked: checkedAttr === 'true' ? true : checkedAttr === 'false' ? false : null,
    }
  }, PROACTIVE_SWITCH_LABELS)
}
