// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { SessionRowAvatar, type SessionRowAvatarProps } from '../src/client/SessionRowAvatar.tsx'
import type { BotState } from '../src/client/store.ts'
import type { BotWire } from '../src/api.ts'

afterEach(cleanup)

const bot = (id: string, avatar: string): BotWire => ({
  id, name: id, avatar, preset: { identity: '', duties: '', workStyle: '', replyStyle: '' },
  summary: '', kbScope: { mode: 'all', paths: [] }, skillPolicy: { mode: 'all', list: [] },
  toolPolicy: { mode: 'all', list: [] }, selfProfile: { address: '', replyStyle: '', verbosity: '', taboos: '', habits: '', notes: '' }, createdAt: 0, builtin: false, hidden: false,
})

function props(over: Partial<SessionRowAvatarProps> & { bots?: BotWire[] }): SessionRowAvatarProps {
  const state: BotState = { bots: over.bots ?? [], status: 'ready', error: null, selectedId: null, view: 'mine' }
  return {
    sessionId: 'session-1' as SessionId,
    useStore: (selector: (state: BotState) => unknown) => selector(state),
    ...over,
  } as unknown as SessionRowAvatarProps
}

describe('session-row avatar occupant', () => {
  it('draws the avatar of the bot the session preset names', () => {
    const view = render(<SessionRowAvatar {...props({ agentPreset: 'bot-x', bots: [bot('bot-x', 'spark')] })} />)
    expect(view.container.querySelector('svg')).toBeTruthy()
  })

  it('renders nothing for a preset it does not own', () => {
    const view = render(<SessionRowAvatar {...props({ agentPreset: 'standard', bots: [bot('bot-x', 'spark')] })} />)
    expect(view.container.querySelector('svg')).toBeNull()
  })

  it('renders nothing when the session records no preset', () => {
    const view = render(<SessionRowAvatar {...props({ agentPreset: undefined, bots: [bot('bot-x', 'spark')] })} />)
    expect(view.container.querySelector('svg')).toBeNull()
  })

  it('renders nothing before the bot list loads', () => {
    const view = render(<SessionRowAvatar {...props({ agentPreset: 'bot-x', bots: [] })} />)
    expect(view.container.querySelector('svg')).toBeNull()
  })

  it('prefers the Session agentId over the recorded preset', () => {
    const view = render(<SessionRowAvatar {...props({
      agentId: 'bot-bound', agentPreset: 'standard', bots: [bot('bot-bound', 'spark')],
    })} />)
    expect(view.container.querySelector('svg')).toBeTruthy()
  })
})
