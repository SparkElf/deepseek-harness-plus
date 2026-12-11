// @vitest-environment jsdom
/** Regression: the repeated batch-acceptance walks (ready probe, overlay clear, sidebar group, session rows, run-now, icon state, bundled skills) live in the kit once. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clearOverlays, waitAppReady, expandSidebarGroup, readSessionRows, runScheduleNow, readSkillIconState, openSkillsBundled, setThemePreference } from './flows.mjs'

/** Stub ego page: the ego click path always fails, so receipts prove the in-page paths. */
const page = {
  click: async () => { throw new Error('ego click unavailable in spec') },
  evaluate: async (fn, arg) => fn(arg),
  waitForTimeout: async () => {},
  waitForSelector: async selector => {
    if (!document.querySelector(selector)) throw new Error('waitForSelector: not found ' + selector)
    return {}
  },
  snapshot: async () => document.body.textContent || '',
  keyboard: { press: async key => { document.dispatchEvent(new KeyboardEvent('keydown', { key })) } },
}

let clicked = []
document.body.addEventListener('click', event => { clicked.push(event.target) })
let escapeController

beforeEach(() => {
  clicked = []
  escapeController = new AbortController()
  // jsdom lays nothing out; give every element a visible box so visibility-gated paths run.
  Element.prototype.getBoundingClientRect = () => ({ width: 120, height: 40, top: 0, left: 0, right: 120, bottom: 40, x: 0, y: 0 })
})
afterEach(() => { escapeController.abort(); document.body.innerHTML = '' })

describe('clearOverlays', () => {
  it('dismisses the onboarding dialog and strips inert leftovers', async () => {
    document.body.innerHTML = `
      <div role="dialog"><button>开始使用</button></div>
      <div inert>content</div>`
    const receipt = await clearOverlays(page)
    expect(receipt.overlays.length).toBeGreaterThan(0)
    expect(receipt.overlays[0]).toMatchObject({ kind: 'text', text: '开始使用' })
    // acknowledgeOverlays already cleans backdrops; the second pass finds nothing left.
    expect(document.querySelector('[inert]')).toBeNull()
    expect(Array.isArray(receipt.cleaned)).toBe(true)
  })
})

describe('waitAppReady', () => {
  it('returns the matched zh marker', async () => {
    document.body.innerHTML = '<button aria-label="新建会话">新建会话</button>'
    expect(await waitAppReady(page)).toEqual({ ready: '新建会话' })
  })

  it('matches the English marker', async () => {
    document.body.innerHTML = '<button aria-label="New session">New session</button>'
    expect(await waitAppReady(page)).toEqual({ ready: 'New session' })
  })

  it('fails loud when the shell never becomes ready', async () => {
    document.body.innerHTML = '<div>loading</div>'
    await expect(waitAppReady(page, { timeout: 0 })).rejects.toThrow(/did not become ready/u)
  })
})

describe('expandSidebarGroup', () => {
  it('expands a collapsed workspace header and never a same-titled session row', async () => {
    document.body.innerHTML = `
      <div data-row-key="session:chat">projects chat</div>
      <div data-row-key="workspace:projects" aria-expanded="false">projects</div>`
    const state = await expandSidebarGroup(page, { label: 'projects' })
    expect(state).toEqual({ found: true, expanded: false })
    expect(clicked).toHaveLength(1)
    expect(clicked[0].getAttribute('data-row-key')).toBe('workspace:projects')
  })

  it('leaves an expanded header untouched', async () => {
    document.body.innerHTML = '<div data-row-key="workspace:projects" aria-expanded="true">projects</div>'
    expect(await expandSidebarGroup(page, { label: 'projects' })).toEqual({ found: true, expanded: true })
    expect(clicked).toHaveLength(0)
  })

  it('reports missing when no workspace header matches', async () => {
    document.body.innerHTML = '<div data-row-key="session:chat">projects chat</div>'
    expect(await expandSidebarGroup(page, { label: 'projects' })).toEqual({ found: false, expanded: false })
    expect(clicked).toHaveLength(0)
  })
})

describe('readSessionRows', () => {
  const residentDom = (groupLabel, extras = '') => `
    <div data-row-key="workspace:projects">${groupLabel}</div>
    <div role="group">
      <div data-row-key="session:abc">超级助手后台 ${extras}</div>
      <div data-row-key="session:other">别的会话</div>
    </div>`

  it('reads group, pin, and avatar for the titled row only', async () => {
    document.body.innerHTML = residentDom('projects', '<span role="img" aria-label="已置顶"></span><span data-bot-avatar="super"></span>')
    const rows = await readSessionRows(page, { title: '超级助手后台' })
    expect(rows).toEqual([{ key: 'session:abc', groupLabel: 'projects', ungrouped: false, pinned: true, avatar: 'super' }])
  })

  it('flags the ungrouped bucket and absent pin/avatar', async () => {
    document.body.innerHTML = residentDom('未分组')
    const rows = await readSessionRows(page, { title: '超级助手后台' })
    expect(rows[0]).toMatchObject({ ungrouped: true, pinned: false, avatar: null })
  })

  it('returns empty when no row carries the title', async () => {
    document.body.innerHTML = residentDom('projects')
    expect(await readSessionRows(page, { title: '不存在的会话' })).toEqual([])
  })
})

describe('runScheduleNow', () => {
  const automationDom = ({ runItem = '<button role="menuitem">立即执行</button>', row = true } = {}) => `
    <button aria-label="自动化任务">自动化任务</button>
    <button role="tab">全部</button>
    ${row ? '<ul aria-label="任务列表"><li><button aria-label="proactive:heartbeat">proactive:heartbeat 每 30 分钟</button></li></ul>' : ''}
    <button aria-label="自动化任务操作">更多</button>
    ${runItem}`

  it('walks panel → All → row → actions → Run now', async () => {
    document.body.innerHTML = automationDom()
    const receipt = await runScheduleNow(page, { title: 'proactive:heartbeat' })
    expect(receipt).toEqual({ title: 'proactive:heartbeat', runClicked: true })
    expect(clicked.map(el => el.getAttribute('aria-label') || el.textContent)).toEqual([
      '自动化任务', '全部', 'proactive:heartbeat', '自动化任务操作', '立即执行',
    ])
  })

  it('fails loud when the task row is absent', async () => {
    document.body.innerHTML = automationDom({ row: false })
    await expect(runScheduleNow(page, { title: 'proactive:heartbeat', rowTimeout: 0 })).rejects.toThrow(/task row not present/u)
  })

  it('fails loud when Run now stays disabled', async () => {
    document.body.innerHTML = automationDom({ runItem: '<button role="menuitem" aria-disabled="true">立即执行</button>' })
    await expect(runScheduleNow(page, { title: 'proactive:heartbeat', attempts: 2 })).rejects.toThrow(/run-now menu item not clickable/u)
  })
})

describe('readSkillIconState', () => {
  it('classifies artwork, brand, semantic, and no-icon rows', async () => {
    document.body.innerHTML = `
      <div data-skill-name="excel"><span data-skill-file-icon><img src="x.svg"></span></div>
      <div data-skill-name="memory"><span data-skill-file-icon data-skill-brand="memory"><img src="m.svg"></span></div>
      <div data-skill-name="word"><span data-skill-file-icon="doc"></span></div>
      <div data-skill-name="plain"></div>`
    const state = await readSkillIconState(page)
    expect(state.total).toBe(4)
    expect(state.artwork).toBe(1)
    expect(state.brand).toBe(1)
    expect(state.semantic).toBe(1)
    expect(state.brandNames).toEqual(['memory:memory'])
    expect(state.sample).toEqual({ excel: 'artwork', memory: 'brand', word: 'kind:doc', plain: 'no-icon' })
  })
})

describe('openSkillsBundled', () => {
  it('navigates through the panel row and expands the bundled view-all', async () => {
    document.body.innerHTML = `
      <nav aria-label="全局面板"><button aria-label="技能中心">技能中心</button></nav>
      <div data-skill-name="excel">excel</div>
      <button data-view-all="bundled">查看全部</button>`
    const receipt = await openSkillsBundled(page)
    expect(receipt.clicked.via).toBe('programmatic')
    expect(receipt.ready.hit).toBeTruthy()
    expect(receipt.viewAll).toEqual({ via: 'programmatic', selector: '[data-view-all="bundled"]' })
    expect(clicked.some(el => el.getAttribute('data-view-all') === 'bundled')).toBe(true)
  })

  it('fails loud when the skill rows never load', async () => {
    document.body.innerHTML = '<nav aria-label="全局面板"><button aria-label="技能中心">技能中心</button></nav>'
    await expect(openSkillsBundled(page)).rejects.toThrow(/waitForSelector/u)
  })
})

describe('setThemePreference', () => {
  const settingsDom = () => {
    document.body.innerHTML = `
      <button aria-label="账号菜单">账号</button>
      <div role="menu"><button role="menuitem">设置 Ctrl+Alt+,</button></div>
      <div data-shortcut-modal="settings" role="dialog">
        <button>通用设置</button>
        <button>浅色</button>
        <button>深色</button>
      </div>`
  }

  it('walks account menu → General → theme label and closes the modal', async () => {
    settingsDom()
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') document.querySelector('[data-shortcut-modal="settings"]')?.remove()
    }, { signal: escapeController.signal })
    const receipt = await setThemePreference(page, { label: '浅色' })
    expect(receipt).toEqual({ label: '浅色', closed: true })
    expect(clicked.map(el => (el.textContent || '').trim())).toEqual(['账号', '设置 Ctrl+Alt+,', '通用设置', '浅色'])
    expect(document.querySelector('[data-shortcut-modal="settings"]')).toBeNull()
  })

  it('fails loud when the theme row is missing', async () => {
    settingsDom()
    await expect(setThemePreference(page, { label: '不存在的主题' })).rejects.toThrow(/no clickable text/u)
  })

  it('fails loud when the modal stays open after Escape', async () => {
    settingsDom()
    const original = page.keyboard.press
    page.keyboard.press = async () => {}
    try {
      await expect(setThemePreference(page, { label: '浅色' })).rejects.toThrow(/did not close/u)
    } finally {
      page.keyboard.press = original
    }
  })
})
