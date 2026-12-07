/** Regression: the overlay dismiss text table must cover the preview dialog's 继续/Continue and the zh/en defaults. */
import { describe, expect, it } from 'vitest'
import { OVERLAY_DISMISS_TEXTS } from './ego-page.mjs'

describe('overlay dismiss texts', () => {
  it.each(['继续', 'Continue', '开始使用', '知道了', '跳过', '关闭', 'Got it', 'Skip', 'Close'])('covers %s', text => {
    expect(OVERLAY_DISMISS_TEXTS).toContain(text)
  })

  it('keeps every entry short enough to match a button label', () => {
    for (const text of OVERLAY_DISMISS_TEXTS) expect(text.length).toBeLessThan(30)
  })
})