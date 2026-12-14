// @vitest-environment jsdom
/** Regression: session selection waits for the row and either right-column state, chrome reveal sends one message then waits for the toggle, and never-rendering targets still fail. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openSessionChat, openRightSidebar, revealSessionChrome, resetCarrierStorage } from './flows.mjs'

/** Stub ego page: evaluate runs in-page, waitForSelector checks the live DOM, keyboard/press record and drive the simulated composer. */
function makePage({ onEnter } = {}) {
  const inserted = []
  const pressed = []
  return {
    inserted,
    pressed,
    click: async () => { throw new Error('ego click unavailable in spec') },
    evaluate: async (fn, arg) => fn(arg),
    waitForTimeout: async () => {},
    waitForSelector: async selector => {
      if (!document.querySelector(selector)) throw new Error('waitForSelector: not found ' + selector)
      return {}
    },
    snapshot: async () => document.body.textContent || '',
    focus: async selector => { document.querySelector(selector)?.focus() },
    press: async (selector, key) => {
      pressed.push({ selector, key })
      if (key === 'Enter') onEnter?.()
    },
    keyboard: {
      insertText: async text => {
        inserted.push(text)
        const composer = document.querySelector('[data-composer-input]')
        if (composer) composer.textContent = text
      },
    },
  }
}

let clicked = []
let simulation = { rightColumn: 'collapsed' }
// One module-level listener: the new-session click materializes the session row and the configured right-column state.
document.body.addEventListener('click', event => {
  clicked.push(event.target)
  const label = event.target.getAttribute?.('aria-label')
  if (label === '新建会话' || label === 'New session') {
    const row = document.createElement('div')
    row.setAttribute('data-row-key', 'session:new')
    row.textContent = '新会话'
    document.body.append(row)
    if (simulation.rightColumn === 'collapsed') {
      const expand = document.createElement('button')
      expand.setAttribute('data-sidebar-right-expand', '')
      document.body.append(expand)
    } else if (simulation.rightColumn === 'open') {
      const panel = document.createElement('div')
      panel.setAttribute('data-sidebar-right-panel', '')
      panel.setAttribute('data-sidebar-right-open', '')
      document.body.append(panel)
    }
  }
  if (event.target.hasAttribute?.('data-sidebar-right-expand')) {
    event.target.remove()
    const panel = document.createElement('div')
    panel.setAttribute('data-sidebar-right-panel', '')
    panel.setAttribute('data-sidebar-right-open', '')
    document.body.append(panel)
  }
})

beforeEach(() => {
  clicked = []
  simulation = { rightColumn: 'collapsed' }
  // jsdom lays nothing out; give every element a visible box so visibility-gated paths run.
  Element.prototype.getBoundingClientRect = () => ({ width: 120, height: 40, top: 0, left: 0, right: 120, bottom: 40, x: 0, y: 0 })
})
afterEach(() => { document.body.innerHTML = '' })

describe('openSessionChat', () => {
  const homeDom = ({ rightColumn = 'collapsed' } = {}) => {
    simulation = { rightColumn }
    document.body.innerHTML = `
      <button aria-label="新建会话">新建会话</button>
      <div role="dialog"><button>开始使用</button></div>`
  }

  it('creates a session, selects its row, and waits for the expand affordance', async () => {
    homeDom()
    const page = makePage()
    expect(await openSessionChat(page)).toEqual({ created: true })
    expect(document.querySelector('[data-row-key^="session:"]')).not.toBeNull()
    expect(document.querySelector('[data-sidebar-right-expand]')).not.toBeNull()
    // The overlay was acknowledged and the row was clicked after creation.
    expect(clicked.some(el => el.textContent === '开始使用')).toBe(true)
    expect(clicked.some(el => el.getAttribute('data-row-key') === 'session:new')).toBe(true)
  })

  it('accepts an already-open right column with no expand button', async () => {
    homeDom({ rightColumn: 'open' })
    expect(await openSessionChat(makePage())).toEqual({ created: true })
    expect(document.querySelector('[data-sidebar-right-expand]')).toBeNull()
    expect(document.querySelector('[data-sidebar-right-panel][data-sidebar-right-open]')).not.toBeNull()
  })

  it('matches the English new-session label', async () => {
    homeDom()
    document.querySelector('[aria-label="新建会话"]').setAttribute('aria-label', 'New session')
    expect(await openSessionChat(makePage())).toEqual({ created: true })
  })

  it('fails loud when neither right-column state ever renders', async () => {
    homeDom({ rightColumn: 'absent' })
    await expect(openSessionChat(makePage(), { expandTimeout: 0 })).rejects.toThrow(/waitForSelector/u)
  })

  it('fails loud when the shell never becomes ready', async () => {
    document.body.innerHTML = '<div>loading</div>'
    await expect(openSessionChat(makePage(), { readyTimeout: 0 })).rejects.toThrow(/did not become ready/u)
  })

  it('fails loud when no button carries the configured new-session labels', async () => {
    homeDom()
    await expect(openSessionChat(makePage(), { newSessionLabels: ['不存在的标签'] })).rejects.toThrow(/new-session button/u)
  })
})

describe('openRightSidebar', () => {
  it('presses the expand button when collapsed and waits for the open panel', async () => {
    document.body.innerHTML = '<button data-sidebar-right-expand>展开</button>'
    expect(await openRightSidebar(makePage())).toEqual({ clicked: true })
    expect(document.querySelector('[data-sidebar-right-expand]')).toBeNull()
    expect(document.querySelector('[data-sidebar-right-panel][data-sidebar-right-open]')).not.toBeNull()
  })

  it('leaves an already-open panel untouched', async () => {
    document.body.innerHTML = '<div data-sidebar-right-panel data-sidebar-right-open></div>'
    expect(await openRightSidebar(makePage())).toEqual({ clicked: false })
    expect(clicked).toEqual([])
  })

  it('still fails when the panel never opens', async () => {
    document.body.innerHTML = '<div>nothing</div>'
    await expect(openRightSidebar(makePage(), { timeout: 0 })).rejects.toThrow(/waitForSelector/u)
  })
})

describe('revealSessionChrome', () => {
  const chatDom = ({ toggle = false } = {}) => {
    document.body.innerHTML = `
      <div data-composer-input contenteditable="true"></div>
      ${toggle ? '<button data-session-panel-toggle>面板</button>' : ''}`
  }

  it('sends one message on a blank session and waits for the toggle', async () => {
    chatDom()
    const page = makePage({
      onEnter: () => {
        const toggle = document.createElement('button')
        toggle.setAttribute('data-session-panel-toggle', '')
        document.body.append(toggle)
      },
    })
    expect(await revealSessionChrome(page)).toEqual({ revealed: true, alreadyVisible: false })
    expect(page.inserted).toEqual(['hello'])
    expect(page.pressed).toEqual([{ selector: '[data-composer-input]', key: 'Enter' }])
    expect(document.querySelector('[data-composer-input]').textContent).toBe('hello')
    expect(document.querySelector('[data-session-panel-toggle]')).not.toBeNull()
  })

  it('leaves an already-visible chrome untouched and sends no message', async () => {
    chatDom({ toggle: true })
    const page = makePage()
    expect(await revealSessionChrome(page)).toEqual({ revealed: false, alreadyVisible: true })
    expect(page.inserted).toEqual([])
    expect(page.pressed).toEqual([])
  })

  it('still fails when the toggle never renders after the message', async () => {
    chatDom()
    const page = makePage()
    await expect(revealSessionChrome(page, { timeout: 0 })).rejects.toThrow(/waitForSelector/u)
    expect(page.inserted).toEqual(['hello'])
  })

  it('honors a custom message and toggle selector', async () => {
    document.body.innerHTML = '<div data-composer-input contenteditable="true"></div>'
    const page = makePage({
      onEnter: () => {
        const toggle = document.createElement('button')
        toggle.setAttribute('data-custom-toggle', '')
        document.body.append(toggle)
      },
    })
    expect(await revealSessionChrome(page, { message: 'probe', toggleSelector: '[data-custom-toggle]' })).toEqual({ revealed: true, alreadyVisible: false })
    expect(page.inserted).toEqual(['probe'])
  })
})

describe('resetCarrierStorage', () => {
  it('clears the carrier origin local storage through CDP', async () => {
    const calls = []
    const page = {
      url: async () => 'http://127.0.0.1:3091/?token=secret',
      cdp: async (method, params) => { calls.push({ method, params }) },
    }
    expect(await resetCarrierStorage(page)).toEqual({ origin: 'http://127.0.0.1:3091' })
    expect(calls).toEqual([{ method: 'Storage.clearDataForOrigin', params: { origin: 'http://127.0.0.1:3091', storageTypes: 'local_storage' } }])
  })
})
