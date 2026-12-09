/** Disclosure unlock keys and the per-agent visibility coordinator. @module */
import type { Context } from '@deepseek-ai/cordis'
import type { ScopeKey } from '@deepseek-ai/dsh-scope'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { SkillRegistry, SkillSection } from '@deepseek-ai/dsh-skill'
import type { ToolDefinition, ToolDisclosureExemptions } from './contracts.ts'

/** One parsed `unlockBy` entry: a skill load or one skill's reference read. */
export type DisclosureUnlock =
  | { readonly kind: 'skill'; readonly skill: string }
  | { readonly kind: 'ref'; readonly skill: string; readonly ref: string }

/**
 * Parse and validate one `unlockBy` entry at registration.
 * @param entry - raw declaration entry.
 * @returns the parsed unlock key.
 * @throws Error when the entry is not `skill:<name>` or `ref:<skill>:<refPath>`,
 *   a segment is empty, or the reference path is absolute or escapes its skill.
 */
export function parseDisclosureUnlock(entry: string): DisclosureUnlock {
  if (entry.startsWith('skill:')) {
    const skill = entry.slice('skill:'.length)
    if (skill.length === 0 || skill.includes(':')) throw invalidUnlock(entry)
    return { kind: 'skill', skill }
  }
  if (entry.startsWith('ref:')) {
    const rest = entry.slice('ref:'.length)
    const separator = rest.indexOf(':')
    if (separator <= 0) throw invalidUnlock(entry)
    const skill = rest.slice(0, separator)
    const ref = rest.slice(separator + 1)
    if (ref.length === 0 || !isSkillRelativeRefPath(ref)) throw invalidUnlock(entry)
    return { kind: 'ref', skill, ref }
  }
  throw invalidUnlock(entry)
}

function invalidUnlock(entry: string): Error {
  return new Error(`invalid disclosure unlockBy entry "${entry}": expected "skill:<name>" or "ref:<skill>:<refPath>" with a skill-relative reference path`)
}

/**
 * Whether a reference path stays inside its skill directory: relative, no
 * empty/`.`/`..` segments, no NUL. Shared by disclosure declarations and the
 * skill loader's `ref` argument so both accept one grammar.
 * @param ref - candidate skill-relative reference path.
 * @returns whether the path is a well-formed skill-relative reference.
 */
export function isSkillRelativeRefPath(ref: string): boolean {
  if (ref.startsWith('/') || ref.startsWith('\\') || /^[a-zA-Z]:/.test(ref) || ref.includes('\0')) return false
  return ref.split(/[\\/]/).every(segment => segment.length > 0 && segment !== '.' && segment !== '..')
}

/**
 * Validate a definition's disclosure declaration before a registry retains it.
 * @param definition - definition supplied to `register()`.
 * @throws TypeError when the group or disclosure default is invalid.
 * @throws Error when an `unlockBy` entry is malformed.
 */
export function assertToolDisclosure(definition: ToolDefinition): void {
  const name = definition.name
  const group = definition.group
  if (group !== undefined && (typeof group !== 'string' || group.length === 0)) {
    throw new TypeError(`tool "${name}" group must be a non-empty string`)
  }
  const disclosure = definition.disclosure
  if (disclosure === undefined) return
  if (disclosure.default !== 'visible' && disclosure.default !== 'hidden') {
    throw new TypeError(`tool "${name}" disclosure.default must be "visible" or "hidden"`)
  }
  for (const entry of disclosure.unlockBy ?? []) parseDisclosureUnlock(entry)
}

/** Capability closures the tools service hands its disclosure coordinator. */
export interface DisclosureHost {
  /** Resolved definitions the scope sees before restrictions; ambiguous names are omitted. */
  declarations(scope: ScopeKey | undefined): readonly ToolDefinition[]
  /** Install a deny mask on the agent's own scope; returns the scope-effect disposer. */
  restrict(agent: Agent, deny: readonly string[]): () => void
}

/** One tracked agent's disclosure state, owned by the coordinator. */
interface AgentDisclosure {
  readonly agent: Agent
  /** Canonical unlock keys accumulated from the session's durable skill facts. */
  readonly unlocked: Set<string>
  /** The installed mask: its deny set and scope-effect disposer, kept to diff recomputes. Absent when nothing is masked. */
  installed?: { readonly deny: ReadonlySet<string>; readonly dispose: () => void }
  /** Whether the exemption service named this session; an exempt agent is never masked. */
  exempt: boolean
  /** Set when the agent left the registry; queued recomputes stop before installing. */
  disposed: boolean
  /** Serial recompute chain: each pass reads current state, so the last pass decides the mask. */
  queue: Promise<void>
}

/**
 * Masks declared-hidden tools per agent and lifts each mask as durable skill
 * facts unlock it. One instance belongs to one tools service; agent disposal
 * releases the mask through the scope effect that installed it. Every failure
 * is contained and leaves the affected session unmasked: disclosure is a
 * token-economy layer, not a security boundary.
 */
export class DisclosureCoordinator {
  /** Tracked states by session, for the append feed; the live set supports declaration-change sweeps. */
  private readonly states = new WeakMap<Session, AgentDisclosure>()
  private readonly live = new Set<AgentDisclosure>()

  constructor(private readonly ctx: Context, private readonly host: DisclosureHost) {}

  /**
   * Begin tracking one created agent: decide exemption, replay its session's
   * skill facts, and install the initial mask. Contains every failure so
   * agent creation never fails on visibility.
   * @param agent - the newly registered agent.
   */
  async track(agent: Agent): Promise<void> {
    const state: AgentDisclosure = { agent, unlocked: new Set(), exempt: false, disposed: false, queue: Promise.resolve() }
    try {
      this.states.set(agent.session, state)
      this.live.add(state)
      const exemptions = this.ctx.get('toolDisclosureExemptions') as ToolDisclosureExemptions | undefined
      if (exemptions !== undefined) {
        try {
          state.exempt = await exemptions.isExempt(agent.id)
        } catch (error: unknown) {
          // A failing exemption check must not mask a session it cannot classify.
          state.exempt = true
          this.ctx.logger.warn(`tool disclosure: exemption check failed for session "${agent.id}"; leaving it unmasked: ${String(error)}`)
        }
      }
      if (state.exempt) {
        // A recompute queued during the exemption check may have installed a mask; lift it.
        this.lift(state)
        return
      }
      this.replayHistory(state)
      await this.enqueue(state)
    } catch (error: unknown) {
      this.ctx.logger.warn(`tool disclosure: tracking session "${agent.id}" failed; leaving it unmasked: ${String(error)}`)
    }
  }

  /**
   * Stop tracking one disposed agent. The scope effect that installed the
   * mask already unwound with the agent; the disposer call is idempotent.
   * @param agent - the agent that left the registry.
   */
  release(agent: Agent): void {
    const state = this.states.get(agent.session)
    if (state === undefined) return
    state.disposed = true
    this.states.delete(agent.session)
    this.live.delete(state)
    state.installed?.dispose()
    delete state.installed
  }

  /**
   * Apply one appended skill fact to its session's unlock keys.
   * @param session - the session whose log grew.
   * @param event - the appended event.
   */
  onSessionEvent(session: Session, event: SessionEvent): void {
    const key = unlockKeyOf(event)
    if (key === undefined) return
    const state = this.states.get(session)
    if (state === undefined || state.exempt || state.disposed) return
    if (state.unlocked.has(key)) return
    state.unlocked.add(key)
    void this.enqueue(state)
  }

  /** Recompute every tracked agent's mask after a registration, inclusion, or restriction change. */
  onDeclarationsChanged(): void {
    for (const state of this.live) {
      if (state.exempt || state.disposed) continue
      void this.enqueue(state)
    }
  }

  /** Accumulate the session's durable skill facts, including pre-disclosure skill-invocation injections. */
  private replayHistory(state: AgentDisclosure): void {
    for (const event of state.agent.session.snapshotEvents()) {
      const key = unlockKeyOf(event)
      if (key !== undefined) state.unlocked.add(key)
    }
  }

  /** Queue one recompute pass behind the agent's earlier passes; a failure lifts the mask. */
  private enqueue(state: AgentDisclosure): Promise<void> {
    state.queue = state.queue
      .then(() => this.recompute(state))
      .catch((error: unknown) => {
        this.ctx.logger.warn(`tool disclosure: recomputing session "${state.agent.id}" failed; leaving it unmasked: ${String(error)}`)
        this.lift(state)
      })
    return state.queue
  }

  /** Compute the deny set from current declarations and unlock keys, then swap the mask only when it changed. */
  private async recompute(state: AgentDisclosure): Promise<void> {
    if (state.disposed || state.exempt) return
    const hidden: { name: string; group?: string; unlocks: DisclosureUnlock[] }[] = []
    for (const definition of this.host.declarations(state.agent)) {
      const disclosure = definition.disclosure
      if (disclosure?.default !== 'hidden') continue
      hidden.push({
        name: definition.name,
        ...definition.group !== undefined ? { group: definition.group } : {},
        unlocks: (disclosure.unlockBy ?? []).map(parseDisclosureUnlock),
      })
    }
    if (hidden.length === 0) {
      this.install(state, new Set())
      return
    }
    const sections = await this.sectionsBySkill(state)
    const deny = new Set<string>()
    for (const tool of hidden) {
      if (!isUnlocked(tool, state.unlocked, sections)) deny.add(tool.name)
    }
    this.install(state, deny)
  }

  /** Read the frontmatter sections of every skill with an unlock key; an unreadable skill contributes none. */
  private async sectionsBySkill(state: AgentDisclosure): Promise<Map<string, readonly SkillSection[]>> {
    const sections = new Map<string, readonly SkillSection[]>()
    const skills = this.ctx.get('skills') as SkillRegistry | undefined
    if (skills === undefined) return sections
    for (const key of state.unlocked) {
      const skill = parseDisclosureUnlock(key).skill
      if (sections.has(skill)) continue
      let entry: readonly SkillSection[] = []
      try {
        const definition = await skills.get(skill, { scope: state.agent })
        entry = readSections(definition?.metadata)
      } catch (error: unknown) {
        // Without sections the skill's groups stay whole-skill: more visible, never less.
        this.ctx.logger.warn(`tool disclosure: reading sections of skill "${skill}" failed: ${String(error)}`)
      }
      sections.set(skill, entry)
    }
    return sections
  }

  /** Swap the installed mask for the computed deny set; an equal set keeps the current effect. */
  private install(state: AgentDisclosure, deny: ReadonlySet<string>): void {
    if (state.disposed) return
    const current = state.installed
    if (current !== undefined && current.deny.size === deny.size && [...deny].every(name => current.deny.has(name))) return
    current?.dispose()
    delete state.installed
    if (deny.size === 0) return
    try {
      const dispose = this.host.restrict(state.agent, [...deny])
      state.installed = { deny, dispose }
    } catch (error: unknown) {
      this.ctx.logger.warn(`tool disclosure: masking session "${state.agent.id}" failed; leaving it unmasked: ${String(error)}`)
    }
  }

  /** Lift the installed mask, leaving every declared tool visible. */
  private lift(state: AgentDisclosure): void {
    state.installed?.dispose()
    delete state.installed
  }
}

/** Whether one hidden tool is unlocked by the accumulated keys and the skills' sections declarations. */
function isUnlocked(
  tool: { name: string; group?: string; unlocks: readonly DisclosureUnlock[] },
  unlocked: ReadonlySet<string>,
  sections: ReadonlyMap<string, readonly SkillSection[]>,
): boolean {
  const group = tool.group
  for (const unlock of tool.unlocks) {
    if (unlock.kind === 'ref') {
      if (unlocked.has(`ref:${unlock.skill}:${unlock.ref}`)) return true
      continue
    }
    if (!unlocked.has(`skill:${unlock.skill}`)) continue
    const bound = sections.get(unlock.skill) ?? []
    if (group !== undefined && bound.some(section => section.tools.includes(group))) continue
    return true
  }
  if (group !== undefined) {
    for (const [skill, bound] of sections) {
      for (const section of bound) {
        if (section.tools.includes(group) && unlocked.has(`ref:${skill}:${section.ref}`)) return true
      }
    }
  }
  return false
}

/**
 * The canonical unlock key one durable event contributes, or undefined for
 * events outside the skill vocabulary. Legacy skill-invocation injections
 * (recorded before the skill events existed) contribute their skill key.
 * @param event - one committed session event.
 * @returns the unlock key, or undefined.
 */
function unlockKeyOf(event: SessionEvent): string | undefined {
  switch (event.type) {
    case 'skill/invocation':
      return `skill:${event.data.name}`
    case 'skill/reference-read':
      return `ref:${event.data.name}:${event.data.ref}`
    case 'user/message': {
      const source = event.data.source
      if (source.kind !== 'skill-invocation') return undefined
      return `skill:${source.name}`
    }
    default:
      return undefined
  }
}

/**
 * Narrow one skill definition's metadata to its sections declaration.
 * Malformed entries are skipped: an unreadable binding leaves its group
 * whole-skill, which is more visible, never less.
 * @param metadata - the skill's parsed frontmatter metadata, when present.
 * @returns the well-formed sections entries.
 */
function readSections(metadata: Readonly<Record<string, unknown>> | undefined): readonly SkillSection[] {
  const value = metadata?.sections
  if (!Array.isArray(value)) return []
  const sections: SkillSection[] = []
  for (const entry of value as readonly unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue
    const { ref, tools } = entry as { ref?: unknown; tools?: unknown }
    if (typeof ref !== 'string' || ref.length === 0 || !Array.isArray(tools)) continue
    if (!tools.every((tool): tool is string => typeof tool === 'string' && tool.length > 0)) continue
    sections.push({ ref, tools: tools as readonly string[] })
  }
  return sections
}
