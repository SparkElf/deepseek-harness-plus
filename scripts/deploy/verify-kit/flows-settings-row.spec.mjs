// @vitest-environment jsdom
/** Regression: settings entry routes through the account menu (never a 记忆 substring click), and schedule rows match only inside the task-list ul. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openMemorySettings, readScheduleRow } from './flows.mjs'

/** Stub ego page: the ego click path always fails, so receipts prove the in-page paths. */
const page = {
  click: async () => { throw new Error('ego click unavailable in spec') },
  evaluate: async (fn, arg) => fn(arg),
  waitForTimeout: async () => {},
  snapshot: async () => document.body.textContent || '',
}

let clicked = []
document.body.addEventListener('click', event => { clicked.push(event.target) })

beforeEach(() => { clicked = [] })
afterEach(() => { document.body.innerHTML = '' })

/** The settings shell DOM: account menu, its 设置 item with keycap, and the General modal. */
function settingsDom({ menu = true, modal = true } = {}) {
  document.body.innerHTML = `
    <button aria-label="账号菜单">账号</button>
    <div class="sidebar"><button>记忆守护会话</button><button>proactive:heartbeat</button></div>
    ${menu ? '<div role="menu"><button role="menuitem">设置 Ctrl+Alt+,</button><button role="menuitem">意见反馈</button></div>' : ''}
    ${modal ? '<div data-shortcut-modal="settings" role="dialog"><div>通用设置</div><div>常规</div></div>' : ''}`
}

describe('openMemorySettings', () => {
  it('routes account menu → 设置 and never clicks the 记忆守护会话 sidebar session', async () => {
    settingsDom()
    const receipt = await openMemorySettings(page)
    expect(receipt.clicked.account.via).toBe('programmatic')
    expect(receipt.clicked.settings.startsWith('设置')).toBe(true)
    expect(['通用设置', 'General', '常规', 'Preferences']).toContain(receipt.ready.hit)
    expect(clicked).toHaveLength(2)
    expect(clicked[0].getAttribute('aria-label')).toBe('账号菜单')
    expect(clicked[1].textContent).toContain('设置')
    for (const target of clicked) expect(target.textContent).not.toBe('记忆守护会话')
  })

  it('fails loud when the account menu has no settings entry', async () => {
    settingsDom({ menu: false })
    await expect(openMemorySettings(page)).rejects.toThrow(/settings entry .*not found/u)
    expect(clicked).toHaveLength(1)
  })

  it('fails loud when the settings modal did not open', async () => {
    settingsDom({ modal: false })
    await expect(openMemorySettings(page)).rejects.toThrow(/settings modal did not open/u)
  })
})

describe('readScheduleRow', () => {
  it('reads the paused marker from the task-list row, not a same-titled sidebar session', async () => {
    document.body.innerHTML = `
      <div class="sidebar"><button aria-label="打开会话 proactive:heartbeat">proactive:heartbeat（会话）</button></div>
      <ul aria-label="任务列表"><li><button aria-label="proactive:heartbeat">proactive:heartbeat 已暂停 每 30 分钟</button></li></ul>`
    const row = await readScheduleRow(page, { title: 'proactive:heartbeat' })
    expect(row.present).toBe(true)
    expect(row.paused).toBe(true)
    expect(row.text).toContain('每 30 分钟')
    expect(clicked).toHaveLength(0)
  })

  it('reports absent when only a same-titled sidebar session exists', async () => {
    document.body.innerHTML = '<div class="sidebar"><button>proactive:heartbeat</button><button>记忆守护会话</button></div>'
    const row = await readScheduleRow(page, { title: 'proactive:heartbeat', timeout: 0 })
    expect(row).toEqual({ present: false, paused: null, text: '' })
  })

  it('matches the exact row aria-label, never a longer label containing the title', async () => {
    document.body.innerHTML = '<ul aria-label="任务列表"><li><button aria-label="proactive:heartbeat-extra">proactive:heartbeat-extra</button></li></ul>'
    const row = await readScheduleRow(page, { title: 'proactive:heartbeat', timeout: 0 })
    expect(row.present).toBe(false)
  })

  it('reads the English task catalog and Paused marker', async () => {
    document.body.innerHTML = '<ul aria-label="Task catalog"><li><button aria-label="proactive:digest">proactive:digest Paused daily</button></li></ul>'
    const row = await readScheduleRow(page, { title: 'proactive:digest' })
    expect(row).toMatchObject({ present: true, paused: true })
  })

  it('reports absent when the list is present but the row is not', async () => {
    document.body.innerHTML = '<ul aria-label="任务列表"><li><button aria-label="普通提醒任务">普通提醒任务</button></li></ul>'
    const row = await readScheduleRow(page, { title: 'proactive:heartbeat', timeout: 0 })
    expect(row).toEqual({ present: false, paused: null, text: '' })
  })
})
