// @vitest-environment jsdom
/**
 * The DataOps portal return click on the sidebar brand is a desktop action: mobile viewports,
 * mobile devices, and native shells leave the brand click to the workspace shell.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const client = vi.hoisted(() => ({ narrow: false, mobile: false }))

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', () => ({
  isNarrowViewport: () => client.narrow,
  isMobileDevice: () => client.mobile,
}))

import { installPortalReturn, isMobileBrandClient, portalReturnBrand } from '../src/client/return-to-portal.ts'

/** Mount a sidebar brand button and return it. */
function mountBrand(className = 'brand wide', text = '万相AI中台 Harness'): HTMLButtonElement {
  document.body.innerHTML = `<button type="button" class="${className}"><span class="mark">logo</span><span>${text}</span></button>`
  return document.querySelector('button') as HTMLButtonElement
}

beforeEach(() => {
  client.narrow = false
  client.mobile = false
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('desktop portal return for the sidebar brand', () => {
  it('returns to the portal when the desktop brand button or its child is clicked', () => {
    const returnToPortal = vi.fn()
    const dispose = installPortalReturn({ getBrandName: () => '万相AI中台', returnToPortal })
    const brand = mountBrand()
    const mark = brand.querySelector('.mark') as HTMLElement

    mark.click()
    expect(returnToPortal).toHaveBeenCalledOnce()
    brand.click()
    expect(returnToPortal).toHaveBeenCalledTimes(2)
    dispose()
  })

  it('matches a renamed portal brand read at click time', () => {
    let name = '旧品牌'
    const returnToPortal = vi.fn()
    const dispose = installPortalReturn({ getBrandName: () => name, returnToPortal })
    mountBrand('brand wide', '星海数据中台 Harness')
    expect(portalReturnBrand(document.querySelector('.mark'), name)).toBeUndefined()

    name = '星海数据中台'
    mountBrand('brand wide', '星海数据中台 Harness')
    document.querySelector('button')?.click()
    expect(returnToPortal).toHaveBeenCalledOnce()
    dispose()
  })

  it('leaves the brand click to the workspace shell on a narrow viewport', () => {
    client.narrow = true
    const returnToPortal = vi.fn()
    const propagate = vi.fn()
    const dispose = installPortalReturn({ getBrandName: () => '万相AI中台', returnToPortal })
    document.addEventListener('click', propagate)
    mountBrand().click()

    expect(returnToPortal).not.toHaveBeenCalled()
    expect(propagate).toHaveBeenCalledOnce()
    document.removeEventListener('click', propagate)
    dispose()
  })

  it('leaves the brand click to the workspace shell on a mobile device with a wide viewport', () => {
    client.mobile = true
    const returnToPortal = vi.fn()
    const dispose = installPortalReturn({ getBrandName: () => '万相AI中台', returnToPortal })
    mountBrand().click()

    expect(returnToPortal).not.toHaveBeenCalled()
    dispose()
  })

  it('leaves the brand click to the workspace shell in a native mobile shell', () => {
    vi.stubGlobal('dshNative', { protocolVersion: 1 })
    const returnToPortal = vi.fn()
    const dispose = installPortalReturn({ getBrandName: () => '万相AI中台', returnToPortal })
    mountBrand().click()

    expect(isMobileBrandClient()).toBe(true)
    expect(returnToPortal).not.toHaveBeenCalled()
    dispose()
  })

  it('ignores non-brand controls and brand-class controls without the brand name', () => {
    const returnToPortal = vi.fn()
    const dispose = installPortalReturn({ getBrandName: () => '万相AI中台', returnToPortal })
    mountBrand('panelRow', '万相AI中台').click()
    mountBrand('brand wide', '新建会话').click()

    expect(returnToPortal).not.toHaveBeenCalled()
    dispose()
  })
})