// @vitest-environment jsdom
/**
 * The agent template detail is an inner page (not a dialog): back action, added
 * badge, the add/open action, and the persona preset rendered as Markdown beside
 * its facts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BotTemplateDetail } from '../src/client/BotTemplateDetail.tsx'
import { BOT_TEMPLATES } from '../src/client/templates.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

afterEach(() => { vi.unstubAllGlobals() })

const t = (key: keyof typeof zh): string => zh[key]
const resolveText = (text: { zh: string }): string => text.zh
const template = BOT_TEMPLATES[0]!

function mount(over: { added?: boolean; adding?: boolean } = {}): { onAdd: () => void; onOpenBot: () => void; onBack: () => void } {
  const onAdd = vi.fn()
  const onOpenBot = vi.fn()
  const onBack = vi.fn()
  render(
    <BotTemplateDetail
      template={template}
      resolveText={resolveText}
      t={t}
      added={over.added ?? false}
      adding={over.adding ?? false}
      onAdd={onAdd}
      onOpenBot={onOpenBot}
      onBack={onBack}
    />,
  )
  return { onAdd, onOpenBot, onBack }
}

describe('BotTemplateDetail inner page', () => {
  it('renders the name, not-added badge, preset Markdown, and facts', () => {
    mount()
    const page = document.querySelector(`[data-bot-detail="${template.id}"]`) as HTMLElement
    expect(page).not.toBeNull()
    expect(page.textContent).toContain(resolveText(template.name))
    expect(page.textContent).toContain('未添加')
    expect(page.textContent).toContain('身份')
    expect(page.textContent).toContain(resolveText(template.preset.identity))
    expect(page.textContent).toContain('来源')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('adds the template from the detail action', () => {
    const { onAdd } = mount()
    fireEvent.click(screen.getByRole('button', { name: '添加助理' }))
    expect(onAdd).toHaveBeenCalledOnce()
  })

  it('opens the copied bot in My Agents when already added', () => {
    const { onOpenBot } = mount({ added: true })
    expect(document.querySelector(`[data-bot-detail="${template.id}"]`)?.textContent).toContain('已添加')
    fireEvent.click(screen.getByRole('button', { name: '去我的智能体配置' }))
    expect(onOpenBot).toHaveBeenCalledOnce()
  })

  it('returns to the market from the back action', () => {
    const { onBack } = mount()
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(onBack).toHaveBeenCalledOnce()
  })

  it('shows the tools/skills card from the composition route as plain text chips', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        composition: {
          tools: { mode: 'all', enabled: ['bash'], excluded: [] },
          skills: { mode: 'deny', enabled: ['word'], excluded: ['pdf'] },
        },
      }),
    })))
    mount()
    const card = await screen.findByText('bash')
    expect(card.closest('[data-bot-composition]')).not.toBeNull()
    expect(screen.getByText('工具与技能')).toBeTruthy()
    expect(screen.getByText('全部启用')).toBeTruthy()
    expect(screen.getByText('黑名单')).toBeTruthy()
    expect(screen.getByText('pdf')).toBeTruthy()
    expect(screen.getByText('排除')).toBeTruthy()
    expect(document.querySelector('[data-bot-composition] svg')).toBeNull()
  })
})
