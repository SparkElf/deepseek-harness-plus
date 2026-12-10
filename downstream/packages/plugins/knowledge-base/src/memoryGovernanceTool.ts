/**
 * Guardian-only `memory_rule_governance` tool: the dream sampling entry point.
 *
 * The guardian agent scans sessions incrementally during dream and collects
 * governance observations on the side: user negative feedback (correction,
 * complaint, redo, explicit rule citation) and observed rule non-delivery.
 * One call at the end of the scan records the signals, attributes them to
 * rules and applies the promotion/enforcement decisions.
 *
 * The tool writes only the caller's own `rule-governance.json` under the
 * users root. Like `memory_record`, it is reserved for the live guardian
 * session; an ordinary session notifies the guardian through
 * `memory_guardian_send` instead.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-governance-tool
 */
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { asKnowledgeToolError, KnowledgeToolError } from './knowledgeTools.ts'
import { sampleRuleGovernance, type GovernanceObservation } from './memoryGuardian.ts'
import type { GovernanceRuleRef, RuleGovernanceThresholds } from './ruleGovernance.ts'

/** The Host seam the governance tool composes. */
export interface MemoryGovernanceToolHost {
  /** The authenticated caller. */
  resolveCaller(): Promise<{ userId: string }>
  /** Whether the live session is the caller's guardian (state-file lookup). */
  isGuardianSession(sessionId: string | undefined): Promise<boolean>
  /** Whether personal memory is enabled; paused refuses governance writes. */
  isEnabled?(userId: string): Promise<boolean> | boolean
  /** Root of `<usersRoot>/<userId>/rule-governance.json`. */
  usersRoot: string
  /** 治理权威索引库路径；注入后计数/决策落 SQLite，JSON 仅兼容回退。 */
  indexPath?: string
  /** The kind=rule catalog (visible graph sources) attribution may target. */
  loadRules(): Promise<GovernanceRuleRef[]>
  /** Deployment thresholds; omitted values keep the product defaults. */
  thresholds?: Partial<RuleGovernanceThresholds>
}

const OBSERVATION_KINDS = ['negative-feedback', 'rule-miss', 'preference-correction'] as const
const MAX_OBSERVATIONS = 200
const MAX_TEXT_CHARS = 2000
const MAX_ID_CHARS = 200

const jsonOutput = {
  schema: { type: 'object', additionalProperties: true } as const,
  render: (_args: unknown, value: unknown) => [{
    type: 'text' as const,
    text: JSON.stringify(value, null, 2),
  }],
}

/** Tool results are JSON objects; the named result interface is widened here. */
const asJson = <T>(value: T): Record<string, never> => value as unknown as Record<string, never>

/** Validate one observation at the model-input boundary. */
function readObservation(value: unknown, index: number): GovernanceObservation {
  if (typeof value !== 'object' || value === null) {
    throw new KnowledgeToolError('invalid', `observations[${String(index)}] must be an object`)
  }
  const record = value as Record<string, unknown>
  const kind = record.kind
  if (typeof kind !== 'string' || !(OBSERVATION_KINDS as readonly string[]).includes(kind)) {
    throw new KnowledgeToolError('invalid', `observations[${String(index)}].kind must be one of ${OBSERVATION_KINDS.join(', ')}`)
  }
  const sessionId = record.sessionId
  if (typeof sessionId !== 'string' || sessionId.trim() === '' || sessionId.length > MAX_ID_CHARS) {
    throw new KnowledgeToolError('invalid', `observations[${String(index)}].sessionId must be a non-empty string`)
  }
  const text = record.text
  if (typeof text !== 'string' || text.trim() === '') {
    throw new KnowledgeToolError('invalid', `observations[${String(index)}].text must be a non-empty string`)
  }
  if (text.length > MAX_TEXT_CHARS) {
    throw new KnowledgeToolError('invalid', `observations[${String(index)}].text must be at most ${String(MAX_TEXT_CHARS)} characters`)
  }
  const optionalId = (field: string): string | undefined => {
    const raw = record[field]
    if (raw === undefined || raw === null || raw === '') return undefined
    if (typeof raw !== 'string' || raw.length > MAX_ID_CHARS) {
      throw new KnowledgeToolError('invalid', `observations[${String(index)}].${field} must be a short string`)
    }
    return raw
  }
  const seq = record.seq
  if (seq !== undefined && (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0)) {
    throw new KnowledgeToolError('invalid', `observations[${String(index)}].seq must be a non-negative integer`)
  }
  const ruleId = optionalId('ruleId')
  const graphId = optionalId('graphId')
  return {
    sessionId,
    kind: kind as GovernanceObservation['kind'],
    text,
    ...(ruleId === undefined ? {} : { ruleId }),
    ...(graphId === undefined ? {} : { graphId }),
    ...(seq === undefined ? {} : { seq: seq as number }),
  }
}

/** Build the guardian-only rule governance tool. */
export function createMemoryGovernanceTools(host: MemoryGovernanceToolHost): ToolDefinition[] {
  return [
    defineTool({
      name: 'memory_rule_governance',
      description: 'Record rule-governance observations from the dream session scan and apply the decisions. '
        + 'Reserved for the memory guardian session. Each observation is a user negative-feedback event '
        + '(correction/complaint/redo/explicit rule citation), an observed rule non-delivery (rule-miss), or a '
        + 'preference correction (returned for the memory-update path, never counted against a rule). '
        + 'Attribution prefers an explicit ruleId; otherwise deterministic id/keyword matching runs, and an ambiguous '
        + 'match is returned as unattributed for explicit re-attribution. Decisions are pure counting (no confidence '
        + 'gate): at the end of the pass, violationCount above the threshold marks the rule enforced, missCount above '
        + 'the threshold marks it promoted, and decided counts reset; below-threshold counts never decide. '
        + 'Enforced/promoted are AGENTS.md curation candidates for the guardian (memory_agents_md); nothing is '
        + 'injected into the system prompt. Call with an empty observations list to re-apply decisions or read the '
        + 'current outcome.',
      parameters: {
        observations: {
          type: 'array',
          description: 'Governance observations collected during the scan (max 200). Omit or pass [] to only apply decisions.',
          items: {
            type: 'object',
            additionalProperties: true,
            properties: {
              sessionId: { type: 'string', required: true, description: 'Source session the observation came from.' },
              kind: { type: 'string', required: true, description: 'negative-feedback | rule-miss | preference-correction.' },
              text: { type: 'string', required: true, description: 'User message text or observation note; the attribution evidence (<= 2000 chars).' },
              ruleId: { type: 'string', description: 'Explicit rule attribution (graph node/edge id), when known.' },
              graphId: { type: 'string', description: 'Graph of the explicitly attributed rule, when ids repeat across graphs.' },
              seq: { type: 'number', description: 'Evidence event seq inside the source session, when known.' },
            },
          },
        },
      },
      output: jsonOutput,
      execute: async (args: Record<string, unknown>, exec: { agent?: { id?: string } }) => {
        try {
          const caller = await host.resolveCaller()
          if (host.isEnabled !== undefined && !await host.isEnabled(caller.userId)) {
            throw new KnowledgeToolError('forbidden', 'memory is paused; enable it in Knowledge Base → Memory before recording governance signals')
          }
          if (!await host.isGuardianSession(exec.agent?.id)) {
            throw new KnowledgeToolError(
              'forbidden',
              'rule governance writes are reserved for the memory guardian session; use memory_guardian_send from a normal session',
            )
          }
          const raw = args.observations
          if (raw !== undefined && !Array.isArray(raw)) {
            throw new KnowledgeToolError('invalid', 'observations must be an array')
          }
          const list = (raw ?? []) as unknown[]
          if (list.length > MAX_OBSERVATIONS) {
            throw new KnowledgeToolError('invalid', `observations must hold at most ${String(MAX_OBSERVATIONS)} items; split the scan into several calls`)
          }
          const observations = list.map(readObservation)
          const rules = await host.loadRules()
          const result = await sampleRuleGovernance({
            usersRoot: host.usersRoot,
            userId: caller.userId,
            rules,
            observations,
            ...(host.thresholds === undefined ? {} : { thresholds: host.thresholds }),
            ...(host.indexPath === undefined ? {} : { indexPath: host.indexPath }),
          })
          return asJson({ ok: true as const, userId: caller.userId, ...result })
        } catch (error) {
          throw asKnowledgeToolError(error)
        }
      },
    }),
  ]
}
