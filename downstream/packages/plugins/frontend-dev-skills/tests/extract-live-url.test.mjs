/**
 * Pure-function tests for the bundled live-URL extraction script.
 *
 * Converted from the upstream node:test suite (google-labs-code/stitch-skills,
 * Apache-2.0) to the repo's vitest runner; the assertions and cases are upstream's,
 * the script under test is verbatim. No browser is launched: `launchBrowser` is
 * exercised with a fake launch function.
 */

import { describe, expect, it } from 'vitest'
import {
  assembleResult,
  colorSchemeForBackground,
  filterCustomProperties,
  isSandboxLaunchError,
  launchBrowser,
  normalizeColor,
  parseArgs,
  pickCard,
  pickPrimaryButton,
  validateUrl,
} from '../skills/extract-design-md/scripts/extract-live-url.mjs'

describe('extract-live-url arguments and URL guard', () => {
  it('reads --url and --screenshot and defaults the screenshot path', () => {
    expect(parseArgs(['--url', 'https://example.com'])).toEqual({
      url: 'https://example.com',
      screenshot: '.stitch/live-url-screenshot.png',
    })
    expect(parseArgs(['--url', 'https://example.com', '--screenshot', 'shots/home.png'])).toEqual({
      url: 'https://example.com',
      screenshot: 'shots/home.png',
    })
    expect(() => parseArgs(['--screenshot', 'x.png'])).toThrow(/--url is required/)
    expect(() => parseArgs(['--url', 'https://example.com', '--bogus'])).toThrow(/Unknown argument/)
  })

  it('accepts http and https only', () => {
    expect(validateUrl('https://example.com/page').protocol).toBe('https:')
    expect(validateUrl('http://localhost:5173').protocol).toBe('http:')
    for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://x', 'not a url']) {
      expect(() => validateUrl(bad)).toThrow(/URL/)
    }
  })
})

describe('color normalization', () => {
  it('converts rgb and rgba to hex and drops transparent', () => {
    expect(normalizeColor('rgb(83, 58, 253)')).toBe('#533afd')
    expect(normalizeColor('rgba(83, 58, 253, 1)')).toBe('#533afd')
    expect(normalizeColor('rgba(0, 0, 0, 0)')).toBeNull()
    expect(normalizeColor('transparent')).toBeNull()
    expect(normalizeColor('#abc')).toBe('#aabbcc')
    expect(normalizeColor('#AABBCC')).toBe('#aabbcc')
    expect(normalizeColor('rgb(100%, 0%, 0%)')).toBe('#ff0000')
  })

  it('converts modern oklch, oklab and color() values to hex', () => {
    expect(normalizeColor('oklch(0% 0 0)')).toBe('#000000')
    expect(normalizeColor('oklch(100% 0 0)')).toBe('#ffffff')
    expect(normalizeColor('oklab(0 0 0)')).toBe('#000000')
    expect(normalizeColor('color(srgb 1 0 0)')).toBe('#ff0000')
    expect(normalizeColor('color(srgb 0.5 0.5 0.5)')).toBe('#808080')
    const red = normalizeColor('oklch(0.637 0.237 25.331)')
    expect(red).toMatch(/^#[0-9a-f]{6}$/)
    const [r, g, b] = [1, 3, 5].map(i => parseInt(red.slice(i, i + 2), 16))
    expect(r > 200 && g < 110 && b < 110).toBe(true)
    expect(normalizeColor('oklch(50% 0.1 180 / 0)')).toBeNull()
  })

  it('scales oklch and oklab percentages like the CSS spec', () => {
    expect(normalizeColor('oklab(50% 25% 0%)')).toBe(normalizeColor('oklab(0.5 0.1 0)'))
    expect(normalizeColor('oklch(50% 100% 0)')).toBe(normalizeColor('oklch(0.5 0.4 0)'))
    expect(normalizeColor('oklch(0.5 0.1 0.5turn)')).toBe(normalizeColor('oklch(0.5 0.1 180)'))
    expect(normalizeColor('oklch(0.5 0.1 3.141592653589793rad)')).toBe(normalizeColor('oklch(0.5 0.1 180)'))
  })

  it('handles none components without emitting NaN', () => {
    expect(normalizeColor('oklch(0.5 0 none)')).toBe(normalizeColor('oklch(0.5 0 0)'))
    expect(normalizeColor('oklch(0.5 0 none)')).toMatch(/^#[0-9a-f]{6}$/)
    expect(normalizeColor('oklch(none none none)')).toBe('#000000')
  })

  it('converts display-p3 colors instead of dropping them', () => {
    expect(normalizeColor('color(display-p3 0 0 0)')).toBe('#000000')
    expect(normalizeColor('color(display-p3 1 1 1)')).toBe('#ffffff')
    const red = normalizeColor('color(display-p3 1 0 0)')
    const [r, g, b] = [1, 3, 5].map(i => parseInt(red.slice(i, i + 2), 16))
    expect(r > 200 && g < 110 && b < 110).toBe(true)
  })

  it('composites partial alpha over the backdrop', () => {
    expect(normalizeColor('rgba(0, 0, 0, 0.01)')).toBe('#fcfcfc')
    expect(normalizeColor('rgba(255, 0, 0, 0.5)')).toBe('#ff8080')
    expect(normalizeColor('rgba(0, 0, 0, 0.5)', '#000000')).toBe('#000000')
    expect(colorSchemeForBackground(normalizeColor('rgba(0, 0, 0, 0.01)'))).toBe('light')
  })

  it('composites four- and eight-digit hex alpha colors', () => {
    expect(normalizeColor('#0008')).toBe('#777777')
    expect(normalizeColor('#00000080')).toBe('#7f7f7f')
    expect(normalizeColor('#f008', '#000000')).toBe('#880000')
    expect(normalizeColor('#112233ff')).toBe('#112233')
    expect(normalizeColor('#abcd')).toBe('#b5c4d3')
    expect(normalizeColor('#0000')).toBeNull()
    expect(filterCustomProperties({ '--overlay': '#0008' })).toEqual({ '--overlay': '#777777' })
  })
})

describe('browser launch fallback', () => {
  it('only falls back to --no-sandbox for sandbox failures', async () => {
    const calls = []
    const flaky = async args => {
      calls.push(args)
      if (calls.length === 1) throw new Error('Running as root without --no-sandbox is not supported')
      return 'browser'
    }
    expect(await launchBrowser(flaky)).toBe('browser')
    expect(calls[1]).toEqual(['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'])
    expect(isSandboxLaunchError(new Error('Failed to move to new namespace: Operation not permitted'))).toBe(true)
    expect(isSandboxLaunchError(new Error('Timed out after 30000 ms while trying to connect to the browser'))).toBe(false)

    let attempts = 0
    const broken = async () => {
      attempts++
      throw new Error('Timed out after 30000 ms while trying to connect to the browser')
    }
    await expect(launchBrowser(broken)).rejects.toThrow(/Timed out/)
    expect(attempts).toBe(1)
  })
})

describe('result assembly', () => {
  it('composites text over its actual background', () => {
    const text = {
      'font-family': 'Inter',
      'font-size': '16px',
      'font-weight': '400',
      'line-height': '24px',
      'letter-spacing': '0px',
      color: 'rgba(255, 255, 255, 0.5)',
    }
    const raw = {
      title: 'Dark page',
      bodyText: { ...text },
      backgroundCandidates: ['rgba(0, 0, 0, 0)', 'rgb(0, 0, 0)'],
      h1: { ...text },
      h2: null,
      link: { color: 'rgba(255, 255, 255, 0.5)' },
      buttons: [
        {
          'background-color': 'rgb(255, 0, 0)',
          color: 'rgba(255, 255, 255, 0.5)',
          'border-radius': '6px',
          padding: '12px',
          inMain: true,
          area: 9000,
        },
      ],
      cards: [],
      spacingSamples: ['8px'],
      customProps: {},
      logo: null,
      ogImage: null,
    }
    const result = assembleResult(raw)
    expect(result.colorScheme).toBe('dark')
    expect(result.body['background-color']).toBe('#000000')
    expect(result.body.color).toBe('#808080')
    expect(result.h1.color).toBe('#808080')
    expect(result.link.color).toBe('#808080')
    expect(result.button['background-color']).toBe('#ff0000')
    expect(result.button.color).toBe('#ff8080')
  })

  it('infers scheme from background luminance', () => {
    expect(colorSchemeForBackground('#08090a')).toBe('dark')
    expect(colorSchemeForBackground('#000000')).toBe('dark')
    expect(colorSchemeForBackground('#ffffff')).toBe('light')
    expect(colorSchemeForBackground('#fcf8fa')).toBe('light')
  })

  it('drops --tw-* noise and empty custom properties', () => {
    expect(filterCustomProperties({
      '--color-primary': 'rgb(83, 58, 253)',
      '--tw-ring-shadow': '0 0 #0000',
      '--tw-translate-x': '0',
      '--spacing-unit': '8px',
      '--empty': '  ',
    })).toEqual({ '--color-primary': '#533afd', '--spacing-unit': '8px' })
  })

  it('picks the main CTA over transparent and neutral buttons', () => {
    const headerToggle = { 'background-color': null, color: '#111111', inMain: false, area: 1600 }
    const cookieButton = { 'background-color': '#e5e5e5', color: '#111111', inMain: false, area: 8000 }
    const cta = { 'background-color': '#533afd', color: '#ffffff', inMain: true, area: 9000 }
    expect(pickPrimaryButton([headerToggle, cookieButton, cta])).toBe(cta)
    expect(pickPrimaryButton([headerToggle])).toBeNull()
  })

  it('returns the first card candidate with a real background', () => {
    const section = { 'background-color': null, 'border-radius': '0px' }
    const card = { 'background-color': '#f0edef', 'border-radius': '8px' }
    expect(pickCard([section, card])).toBe(card)
    expect(pickCard([section])).toBeNull()
  })
})