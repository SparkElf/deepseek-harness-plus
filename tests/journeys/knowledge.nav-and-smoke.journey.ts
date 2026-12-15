import { defineJourney } from '../../tools/agent-test-kit/core/journey.ts'
import type { ReadVerifyContext, SetupContext, UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import type { DshTestEnv } from '../adapters/dsh.adapter.ts'
import { clearOverlays, waitAppReady } from '../flows/auth.flow.ts'
import { navKnowledge, readKnowledgeState, type KnowledgePanelState } from '../flows/knowledge.flow.ts'
import { navAgents } from '../flows/skills-plugins.flow.ts'

interface KnowledgeSmokeState {
  liveState?: KnowledgePanelState
}

interface KnowledgeApiProbe {
  readonly status: number
  readonly ok: boolean
  readonly data: unknown
}

export const knowledgeNavAndSmokeJourney = defineJourney<KnowledgeSmokeState, DshTestEnv>({
  id: 'knowledge.nav-and-smoke',
  domain: 'knowledge',
  title: 'Knowledge Base panel navigation renders healthy surface backed by knowledge-base API',
  tier: 'both',
  profile: 'plus',
  tags: ['knowledge', 'navigation', 'smoke'],
  mutatesState: false,
  nonMutationReason: 'Read-only Knowledge Base navigation, heading/list assertion, and API status/config readback.',

  async setup(ctx: SetupContext<DshTestEnv>): Promise<KnowledgeSmokeState> {
    await ctx.adapter.authenticate?.(ctx.ui, 'default', ctx.env)
    await clearOverlays(ctx.ui)
    await waitAppReady(ctx.ui)
    return {}
  },

  async act(ui: UiFlowSession, state: KnowledgeSmokeState): Promise<void> {
    await navKnowledge(ui)
    state.liveState = await readKnowledgeState(ui)
  },

  async assertLive(ctx: ReadVerifyContext<DshTestEnv>, state: KnowledgeSmokeState): Promise<void> {
    const live = state.liveState ?? (await readKnowledgeState(ctx.ui))
    if (!live.panelPresent) {
      throw new Error(`Expected Knowledge Base panel content, got: ${live.visibleTextSample}`)
    }
    const [statusRes, configRes] = await Promise.all([
      ctx.readBackendState<KnowledgeApiProbe>('knowledge:status'),
      ctx.readBackendState<KnowledgeApiProbe>('knowledge:config'),
    ])
    if (!statusRes.ok || !configRes.ok) {
      throw new Error(`Knowledge backend endpoints unhealthy: status=${String(statusRes.status)}, config=${String(configRes.status)}`)
    }
  },

  persistenceCheck: {
    mode: 'reload',
    async waitForReady(ui: UiFlowSession): Promise<void> {
      await clearOverlays(ui)
      await waitAppReady(ui)
    },
    async assertAfterRecovery(ctx: ReadVerifyContext<DshTestEnv>): Promise<void> {
      await navKnowledge(ctx.ui)
      const after = await readKnowledgeState(ctx.ui)
      if (!after.panelPresent) {
        throw new Error('Knowledge Base panel missing after browser reload')
      }
      const statusRes = await ctx.readBackendState<KnowledgeApiProbe>('knowledge:status')
      if (!statusRes.ok) {
        throw new Error(`Expected knowledge:status HTTP 200 after reload, got ${String(statusRes.status)}`)
      }
    },
  },

  async negativeOrRecovery(ctx: ReadVerifyContext<DshTestEnv>): Promise<void> {
    await navAgents(ctx.ui)
    await navKnowledge(ctx.ui)
    const recovered = await readKnowledgeState(ctx.ui)
    if (!recovered.panelPresent) {
      throw new Error('Knowledge Base panel failed to re-render after switching from Agents panel')
    }
  },

  async cleanup(ctx: SetupContext<DshTestEnv>): Promise<void> {
    await clearOverlays(ctx.ui)
    await ctx.adapter.cleanupState?.(ctx.env)
  },
})
