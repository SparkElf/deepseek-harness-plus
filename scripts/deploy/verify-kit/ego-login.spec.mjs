/** Regression: the portal workbench evidence must recognize every zh daypart greeting, not only afternoon/evening. */
import { describe, expect, it } from 'vitest'
import { PORTAL_WORKBENCH_EVIDENCE } from './ego-login.mjs'

describe('portal workbench evidence', () => {
  it.each(['凌晨好，admin', '早上好，admin', '上午好，admin', '中午好，admin', '下午好，admin', '晚上好，admin', '工作台', 'Workbench'])('recognizes %s', text => {
    expect(PORTAL_WORKBENCH_EVIDENCE.test(text)).toBe(true)
  })

  it.each(['登录 注册 忘记密码', '万相 首页 任务 数据', ''])('rejects %s', text => {
    expect(PORTAL_WORKBENCH_EVIDENCE.test(text)).toBe(false)
  })

  it('survives the source round-trip loginPortal passes into the page', () => {
    const rebuilt = new RegExp(PORTAL_WORKBENCH_EVIDENCE.source, 'iu')
    expect(rebuilt.test('早上好，admin')).toBe(true)
    expect(rebuilt.test('凌晨好，admin')).toBe(true)
    expect(rebuilt.test('登录 注册')).toBe(false)
  })
})
