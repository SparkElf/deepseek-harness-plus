// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { PresetSeatAvatar, type PresetSeatAvatarProps } from '../src/client/PresetSeatAvatar.tsx'
import type { BotState } from '../src/client/store.ts'
import type { BotWire } from '../src/api.ts'

afterEach(cleanup)

const bot = (id: string, avatar: string): BotWire => ({
  id, name: id, avatar, preset: { identity: '', duties: '', workStyle: '', replyStyle: '' },
  retrievalSummary: '', summary: '', kbScope: { mode: 'all', paths: [] }, skillPolicy: { mode: 'all', list: [] },
  toolPolicy: { mode: 'all', list: [] }, selfProfile: { address: '', replyStyle: '', verbosity: '', taboos: '', habits: '', notes: '' }, createdAt: 0, builtin: false,
})

function props(over: Partial<PresetSeatAvatarProps> & { bots?: BotWire[] }): PresetSeatAvatarProps {
  const state: BotState = { bots: over.bots ?? [], status: 'ready', error: null, selectedId: null, view: 'mine' }
  return {
    presetId: 'standard',
    useStore: (selector: (state: BotState) => unknown) => selector(state),
    ...over,
  } as unknown as PresetSeatAvatarProps
}

describe('preset-menu avatar occupant', () => {
  it('draws the avatar of the bot the menu entry names', () => {
    const view = render(<PresetSeatAvatar {...props({ presetId: 'bot-x', bots: [bot('bot-x', 'spark')] })} />)
    expect(view.container.querySelector('svg')).toBeTruthy()
  })

  it('renders nothing for a preset it does not own', () => {
    const view = render(<PresetSeatAvatar {...props({ presetId: 'standard', bots: [bot('bot-x', 'spark')] })} />)
    expect(view.container.querySelector('svg')).toBeNull()
  })

  it('renders nothing before the bot list loads', () => {
    const view = render(<PresetSeatAvatar {...props({ presetId: 'bot-x', bots: [] })} />)
    expect(view.container.querySelector('svg')).toBeNull()
  })
})
