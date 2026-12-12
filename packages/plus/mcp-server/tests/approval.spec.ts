/** Approval forwarding: elicitation translation, delegation to the owner chain, and fail-closed outcomes. */
import { describe, expect, it, vi } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { UserQuestionError, type AskUserQuestionItem } from '@deepseek-ai/dsh-user-questions'
import type { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { createApprovalAnswerer } from '../src/approval.ts'

const agent = {} as Agent
const other = {} as Agent

function question(overrides: Partial<AskUserQuestionItem> = {}): AskUserQuestionItem {
  return {
    id: 'q1',
    question: 'Allow the fixture action?',
    detail: 'One-time scope.',
    options: [{ label: 'Allow' }, { label: 'Deny' }],
    intent: { kind: 'approval', approve: 'Allow', reject: 'Deny' },
    ...overrides,
  }
}

function server(elicit: (message: string) => Promise<{ action: 'accept' | 'decline' | 'cancel'; content?: Record<string, string> }>, capable = true) {
  return {
    getClientCapabilities: () => capable ? { elicitation: {} } : {},
    elicitInput: vi.fn(async (params: { message: string }) => elicit(params.message)),
  } as unknown as Server
}

const next = vi.fn(async () => ({ answers: [{ id: 'q1', selected: ['owner'] }] }))

/** Drop one optional property without assigning undefined (exactOptionalPropertyTypes). */
function withoutDetail(item: AskUserQuestionItem): AskUserQuestionItem {
  const { detail, ...rest } = item
  return rest
}

function withoutOptions(item: AskUserQuestionItem): AskUserQuestionItem {
  const { options, ...rest } = item
  return rest
}

function withoutIntent(item: AskUserQuestionItem): AskUserQuestionItem {
  const { intent, ...rest } = item
  return rest
}

describe('createApprovalAnswerer', () => {
  it('forwards an approval to the client and translates accept into the selected label', async () => {
    const stub = server(async () => ({ action: 'accept', content: { decision: 'Allow' } }))
    const answerer = createApprovalAnswerer(candidate => candidate === agent, stub)
    const answer = await answerer({ questions: [question()], agent }, next)
    expect(answer).toEqual({ answers: [{ id: 'q1', selected: ['Allow'] }] })
    expect(next).not.toHaveBeenCalled()
    expect(stub.elicitInput).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'form',
      message: 'Allow the fixture action?\n\nOne-time scope.',
    }), {})
  })

  it('renders a question without detail as the bare question', async () => {
    const stub = server(async () => ({ action: 'accept', content: { decision: 'Allow' } }))
    const answerer = createApprovalAnswerer(candidate => candidate === agent, stub)
    await answerer({ questions: [withoutDetail(question())], agent }, next)
    expect(stub.elicitInput).toHaveBeenCalledWith(expect.objectContaining({ message: 'Allow the fixture action?' }), {})
  })

  it('translates decline into the rejecting label of an approval question', async () => {
    const stub = server(async () => ({ action: 'decline' }))
    const answerer = createApprovalAnswerer(candidate => candidate === agent, stub)
    const answer = await answerer({ questions: [question()], agent }, next)
    expect(answer).toEqual({ answers: [{ id: 'q1', selected: ['Deny'] }] })
  })

  it('cancels a declined non-approval question and a cancelled request', async () => {
    const declined = server(async () => ({ action: 'decline' }))
    const answerer = createApprovalAnswerer(candidate => candidate === agent, declined)
    await expect(answerer({ questions: [withoutIntent(question())], agent }, next))
      .rejects.toMatchObject({ code: 'ASK_CANCELLED' })
    const cancelled = server(async () => ({ action: 'cancel' }))
    const cancelAnswerer = createApprovalAnswerer(candidate => candidate === agent, cancelled)
    await expect(cancelAnswerer({ questions: [question()], agent }, next))
      .rejects.toBeInstanceOf(UserQuestionError)
  })

  it('refuses an accept that names no offered label', async () => {
    const stub = server(async () => ({ action: 'accept', content: { decision: 'Maybe' } }))
    const answerer = createApprovalAnswerer(candidate => candidate === agent, stub)
    await expect(answerer({ questions: [question()], agent }, next)).rejects.toThrow(/offered answers/)
  })

  it('delegates when the client reports no capabilities at all', async () => {
    const stub = { getClientCapabilities: () => undefined, elicitInput: vi.fn() } as unknown as Server
    const answerer = createApprovalAnswerer(candidate => candidate === agent, stub)
    expect(await answerer({ questions: [question()], agent }, next)).toEqual({ answers: [{ id: 'q1', selected: ['owner'] }] })
    expect(stub.elicitInput).not.toHaveBeenCalled()
  })

  it('delegates to the owner chain without elicitation capability, for other agents, and for label-less questions', async () => {
    const incapable = server(async () => ({ action: 'accept' }), false)
    const answerer = createApprovalAnswerer(candidate => candidate === agent, incapable)
    expect(await answerer({ questions: [question()], agent }, next)).toEqual({ answers: [{ id: 'q1', selected: ['owner'] }] })
    expect(await answerer({ questions: [question()], agent: other }, next)).toEqual({ answers: [{ id: 'q1', selected: ['owner'] }] })
    expect(incapable.elicitInput).not.toHaveBeenCalled()
  })

  it('delegates label-less questions to the owner chain even with elicitation capability', async () => {
    const stub = server(async () => ({ action: 'accept', content: { decision: 'Allow' } }))
    const answerer = createApprovalAnswerer(candidate => candidate === agent, stub)
    expect(await answerer({ questions: [withoutOptions(question())], agent }, next)).toEqual({ answers: [{ id: 'q1', selected: ['owner'] }] })
    expect(stub.elicitInput).not.toHaveBeenCalled()
  })

  it('forwards the cancellation signal to the elicitation request', async () => {
    const stub = server(async () => ({ action: 'accept', content: { decision: 'Allow' } }))
    const answerer = createApprovalAnswerer(candidate => candidate === agent, stub)
    const controller = new AbortController()
    await answerer({ questions: [question()], agent, signal: controller.signal }, next)
    expect(stub.elicitInput).toHaveBeenCalledWith(expect.anything(), { signal: controller.signal })
  })
})