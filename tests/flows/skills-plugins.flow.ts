import type { UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import { navigateGlobalPanel, sleep, waitUntil } from './_shared.ts'

export interface SkillIconInspectionRow {
  readonly skillName: string
  readonly mark: string | null
  readonly artwork: string | null
  readonly brand: string | null
  readonly brokenImages: number
}

export interface PlazaSortResult {
  readonly sources: readonly { readonly source: string | null; readonly state: string | null }[]
  readonly cards: readonly { readonly name: string | null; readonly source: string | null }[]
  readonly sortLabel: string
}

const SKILLS_PANEL_LABELS = ['技能中心', '技能', 'Skill Center', 'Skills'] as const
const PLUGINS_PANEL_LABELS = ['插件市场', '插件', 'Plugin Market', 'Plugins'] as const
const AGENTS_PANEL_LABELS = ['智能体', 'Agents', '自动化任务', 'Automation', 'Automation tasks'] as const

/** Navigate to the Skills Center panel and wait for its main tab controls. */
export async function navSkills(ui: UiFlowSession): Promise<void> {
  await navigateGlobalPanel(ui, SKILLS_PANEL_LABELS, 'skills')
  await waitUntil('skills center tabs rendered', async () => {
    return (await ui.locator('[data-tab="builtin"], [data-tab="plaza"], [data-skill-name]').count()) > 0
  })
}

/** Navigate to the Plugins Market panel and wait for plugin cards or header bar. */
export async function navPlugins(ui: UiFlowSession): Promise<void> {
  await navigateGlobalPanel(ui, PLUGINS_PANEL_LABELS, 'plugins')
  await waitUntil('plugins panel rendered', async () => {
    return (await ui.locator('[data-plugin-panel], [data-plugin-bar]').count()) > 0
  })
}

/** Navigate to the Agents / Automation panel and wait for task list rendering. */
export async function navAgents(ui: UiFlowSession): Promise<void> {
  await navigateGlobalPanel(ui, AGENTS_PANEL_LABELS, 'agents')
  await waitUntil('agents/automation task catalog rendered', async () => {
    return (await ui.locator('ul[aria-label="任务列表"], ul[aria-label="Task catalog"], ul[aria-label="タスク一覧"]').count()) > 0
  })
}

/** Open the built-in skills tab and expand all bundled skill rows when collapsed. */
export async function openSkillsBundled(ui: UiFlowSession): Promise<number> {
  await ui.evaluate(() => {
    const builtinTab = document.querySelector('[data-tab="builtin"]') as HTMLElement | null
    builtinTab?.click()
  })
  await waitUntil('builtin skill rows rendered', async () => {
    return (await ui.locator('[data-skill-name]').count()) > 0
  })

  const expanded = await ui.evaluate(() => {
    const viewAll = document.querySelector('[data-view-all="bundled"]') as HTMLElement | null
    if (!viewAll) return false
    viewAll.click()
    return true
  })
  if (expanded) {
    await sleep(200)
  }
  return ui.locator('[data-skill-name]').count()
}

/** Inspect rendered skill row icons, package artwork flags, brand attributes, and broken images. */
export async function readSkillIconState(ui: UiFlowSession): Promise<readonly SkillIconInspectionRow[]> {
  return ui.evaluate(() => {
    return [...document.querySelectorAll('li[data-skill-name], [data-skill-name]')].map((row) => {
      const icon = row.querySelector('[data-skill-file-icon]')
      const imgs = [...row.querySelectorAll('img')]
      const brokenImages = imgs.filter((img) => img.complete && img.naturalWidth === 0).length
      return {
        skillName: row.getAttribute('data-skill-name') ?? '',
        mark: icon?.getAttribute('data-skill-file-icon') ?? null,
        artwork: icon?.getAttribute('data-skill-artwork') ?? null,
        brand: icon?.getAttribute('data-skill-brand') ?? null,
        brokenImages,
      }
    })
  })
}

/** Switch to the skill plaza tab, apply or cycle sort options, and return listed market cards. */
export async function sortSkillPlaza(ui: UiFlowSession, sortKey?: string): Promise<PlazaSortResult> {
  const switched = await ui.evaluate(() => {
    const tab = document.querySelector('[data-tab="plaza"]') as HTMLElement | null
    if (!tab) return false
    tab.click()
    return true
  })
  if (!switched) {
    throw new Error('Skill plaza tab [data-tab="plaza"] not found')
  }

  await waitUntil('skill plaza market section rendered', async () => {
    return (await ui.locator('[data-market-section]').count()) > 0
  })
  await waitUntil('skill plaza cards or source rows settled', async () => {
    return ui.evaluate(() => {
      return document.querySelectorAll('[data-market-list] [data-market-card], [data-market-source-rows]').length > 0
    })
  }, { timeoutMs: 25000 }).catch(() => undefined)

  const triggerPresent = await ui.locator('[data-market-sort-trigger]').count()
  if (triggerPresent > 0) {
    await ui.locator('[data-market-sort-trigger]').first().click()
    await sleep(150)
    await ui.evaluate((preferredKey: string | undefined) => {
      const menuItems = [...document.querySelectorAll('[role="menuitem"], [role="option"], [data-market-sort-option]')]
      if (menuItems.length === 0) return
      const match = preferredKey
        ? menuItems.find((item) => {
            const text = (item.textContent ?? '').toLowerCase()
            const attr = (item.getAttribute('data-market-sort-option') ?? item.getAttribute('data-value') ?? '').toLowerCase()
            return text.includes(preferredKey.toLowerCase()) || attr.includes(preferredKey.toLowerCase())
          })
        : menuItems[menuItems.length - 1]
      ;(match as HTMLElement | undefined)?.click()
    }, sortKey)
    await sleep(200)
  }

  return ui.evaluate(() => {
    const sources = [...document.querySelectorAll('[data-market-sources] [data-market-source]')].map((chip) => ({
      source: chip.getAttribute('data-market-source'),
      state: chip.getAttribute('data-market-state'),
    }))
    const cards = [...document.querySelectorAll('[data-market-list] [data-market-card]')].map((card) => ({
      name: card.getAttribute('data-market-card'),
      source: card.getAttribute('data-market-source'),
    }))
    const sortTrigger = document.querySelector('[data-market-sort-trigger]')
    return {
      sources,
      cards,
      sortLabel: (sortTrigger?.textContent ?? '').replace(/\s+/gu, ' ').trim(),
    }
  })
}
