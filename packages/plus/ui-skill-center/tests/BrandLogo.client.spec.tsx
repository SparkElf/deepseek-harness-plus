// @vitest-environment jsdom
/**
 * Brand mark resolution: provider components, CC0 brand paths, and the
 * monogram fallback for vendors neither set carries.
 */
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { BrandLogo } from '../src/client/BrandLogo.tsx'

const mark = (id: string, name: string, vendor?: string): HTMLElement => {
  const { container } = render(<BrandLogo id={id} name={name} vendor={vendor} size={40} />)
  return container.querySelector('[data-brand-logo]') as HTMLElement
}

describe('BrandLogo', () => {
  it('draws a provider mark as a component', () => {
    const tile = mark('notion-main', 'Notion 知识库')
    expect(tile.getAttribute('data-brand-kind')).toBe('icon')
    expect(tile.querySelector('svg')).not.toBeNull()
  })

  it('draws a CC0 brand path in its brand color', () => {
    const tile = mark('gmail', 'Gmail')
    expect(tile.getAttribute('data-brand-kind')).toBe('path')
    expect(tile.querySelector('path')?.getAttribute('fill')).toBe('#EA4335')
  })

  it('matches the vendor text when the id carries no brand', () => {
    expect(mark('mail-bridge', '邮件桥', 'Slack Inc').getAttribute('data-brand-kind')).toBe('path')
  })

  it('matches an exact id for single-letter brands', () => {
    expect(mark('x', 'X').getAttribute('data-brand-kind')).toBe('path')
  })

  it('falls back to a monogram for vendors neither set carries', () => {
    const tile = mark('feishu', '飞书')
    expect(tile.getAttribute('data-brand-kind')).toBe('monogram')
    expect(tile.textContent).toBe('飞')
  })
})
