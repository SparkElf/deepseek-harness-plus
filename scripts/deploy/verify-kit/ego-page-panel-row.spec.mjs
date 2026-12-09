// @vitest-environment jsdom
/** Regression: panel navigation clicks the exact sidebar row; session titles containing the label never win. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clickPanelRow } from './ego-page.mjs'

/** Stub ego page: the ego click path always fails, so receipts prove the in-page exact paths. */
const page = {
  click: async () => { throw new Error('ego click unavailable in spec') },
  evaluate: async (fn, arg) => fn(arg),
}

let clicked = []
const originalRect = Element.prototype.getBoundingClientRect
document.body.addEventListener('click', event => { clicked.push(event.target) })

beforeEach(() => {
  clicked = []
  // jsdom has no layout: give every element a visible box for the visibility filter.
  Element.prototype.getBoundingClientRect = () => ({ width: 100, height: 20, top: 0, left: 0, right: 100, bottom: 20, x: 0, y: 0, toJSON: () => ({}) })
})

afterEach(() => {
  Element.prototype.getBoundingClientRect = originalRect
  document.body.innerHTML = ''
})

describe('clickPanelRow', () => {
  it('clicks the nav-scoped aria-label row, not a session title containing the label', async () => {
    document.body.innerHTML = `
      <nav aria-label="全局面板"><button aria-label="技能">技能</button></nav>
      <div><button aria-label="打开会话 DSH 技能调研">DSH 技能调研</button></div>`
    const receipt = await clickPanelRow(page, ['技能中心', '技能'])
    expect(receipt.via).toBe('programmatic')
    expect(clicked).toHaveLength(1)
    expect(clicked[0].getAttribute('aria-label')).toBe('技能')
  })

  it('falls back to exact row text for an in-panel tab without aria-label', async () => {
    document.body.innerHTML = `
      <div><button>图谱调研会话</button></div>
      <div role="tab">图谱</div>`
    const receipt = await clickPanelRow(page, ['图谱', 'Graph'])
    expect(receipt).toMatchObject({ via: 'programmatic-exact', label: '图谱', mode: 'exact-text' })
    expect(clicked).toHaveLength(1)
    expect(clicked[0].textContent).toBe('图谱')
  })

  it('matches aria-label equality outside the panel nav without substring leakage', async () => {
    document.body.innerHTML = `
      <button aria-label="技能">技能</button>
      <button aria-label="技能调研">技能调研</button>`
    const receipt = await clickPanelRow(page, ['技能'])
    expect(receipt).toMatchObject({ via: 'programmatic-exact', label: '技能', mode: 'aria-label' })
    expect(clicked).toHaveLength(1)
    expect(clicked[0].getAttribute('aria-label')).toBe('技能')
  })

  it('rejects when only substring session titles exist', async () => {
    document.body.innerHTML = '<button>DSH 技能调研会话</button>'
    await expect(clickPanelRow(page, ['技能中心', '技能'])).rejects.toThrow(/no exact nav row/u)
    expect(clicked).toHaveLength(0)
  })
})
