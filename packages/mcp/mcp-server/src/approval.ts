/** Approval forwarding for the connection's Agent: MCP elicitation when the client supports it. @module */
import type { Agent } from '@deepseek-ai/dsh-agent'
import { UserQuestionError, type AskUserQuestionAnswer, type AskUserQuestionItem } from '@deepseek-ai/dsh-user-questions'
import type { Server } from '@modelcontextprotocol/sdk/server/index.js'
import type { ElicitResult } from '@modelcontextprotocol/sdk/types.js'

/**
 * Forward one approval question to the connected MCP client as a form elicitation and
 * translate its outcome. Decline selects the rejecting label of an approval question;
 * cancel aborts the ask the way a dismissed card does, so the interaction service records
 * a denial for this Agent (fail-closed).
 * @param server - protocol server of the connection.
 * @param question - the question to present; its options become the offered labels.
 * @param signal - cancels the pending request.
 * @returns the chosen label as a user-questions answer.
 * @throws UserQuestionError with code `ASK_CANCELLED` when the user cancels or declines a non-approval question.
 * @throws Error when the client returns no offered label.
 */
async function elicitAnswer(
  server: Server,
  question: AskUserQuestionItem,
  labels: readonly string[],
  signal: AbortSignal | undefined,
): Promise<AskUserQuestionAnswer['answers'][number]> {
  const message = question.detail === undefined ? question.question : `${question.question}\n\n${question.detail}`
  const result: ElicitResult = await server.elicitInput({
    mode: 'form',
    message,
    requestedSchema: {
      type: 'object',
      properties: { decision: { type: 'string', title: 'Decision', enum: [...labels] } },
      required: ['decision'],
    },
  }, signal === undefined ? {} : { signal })
  switch (result.action) {
    case 'accept': {
      const decision = result.content?.decision
      if (typeof decision !== 'string' || !labels.includes(decision)) {
        throw new Error(`The MCP client accepted the approval request without one of the offered answers: ${JSON.stringify(labels)}`)
      }
      return { id: question.id, selected: [decision] }
    }
    case 'decline':
      if (question.intent?.kind === 'approval') return { id: question.id, selected: [question.intent.reject] }
      throw new UserQuestionError('The MCP client declined the request', 'ASK_CANCELLED')
    case 'cancel':
      throw new UserQuestionError('The MCP client cancelled the request', 'ASK_CANCELLED')
    /* v8 ignore next 2 -- closed elicitation union; the default is unreachable by type */
    default:
      return assertNever(result.action)
  }
}

/* v8 ignore next 3 -- closed union exhaustiveness guard, unreachable by type */
function assertNever(value: never): never {
  throw new Error(`unknown elicitation action ${String(value)}`)
}

/** A user-questions waterfall listener bound to one connection's Agent. */
export type ApprovalAnswerer = (
  request: { questions: AskUserQuestionItem[]; agent?: Agent; signal?: AbortSignal },
  next: () => Promise<AskUserQuestionAnswer>,
) => Promise<AskUserQuestionAnswer>

/**
 * Build the approval answerer for one connection. Requests of other Agents delegate to the
 * next answerer. When the client declared the `elicitation` capability and every question
 * offers labels, each question rides a form elicitation to the external client; otherwise
 * the request delegates to the owner's existing approval chain (Web interaction service and
 * the mobile push notification it drives). Approval timeout stays fail-closed in that chain.
 * @param owns - whether a request's Agent is this connection's Agent.
 * @param server - protocol server whose client capabilities and elicitation ride the connection.
 * @returns the waterfall listener.
 */
export function createApprovalAnswerer(owns: (agent: Agent | undefined) => boolean, server: Server): ApprovalAnswerer {
  return async (request, next) => {
    if (!owns(request.agent)) return next()
    if (server.getClientCapabilities()?.elicitation === undefined) return next()
    if (request.questions.some(question => (question.options ?? []).length === 0)) return next()
    const answers: AskUserQuestionAnswer['answers'] = []
    for (const question of request.questions) {
      answers.push(await elicitAnswer(server, question, question.options!.map(option => option.label), request.signal))
    }
    return { answers }
  }
}
