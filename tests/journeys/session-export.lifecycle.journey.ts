import { defineJourney } from '../../tools/agent-test-kit/core/journey.ts'
import type { ReadVerifyContext, SetupContext, UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import type { DshTestEnv, SessionExportState, SessionsListState } from '../adapters/dsh.adapter.ts'
import { clearOverlays, waitAppReady } from '../flows/auth.flow.ts'
import { createAndOpenSession, exportSessionViaPicker, type SessionExportFlowResult } from '../flows/chat.flow.ts'
import { expandSidebarGroup } from '../flows/workspace.flow.ts'

interface SessionExportJourneyState {
  sessionId: string
  hasPersistedSession: boolean
  exportResult?: SessionExportFlowResult
}

export const sessionExportLifecycleJourney = defineJourney<SessionExportJourneyState, DshTestEnv>({
  id: 'session-export.lifecycle',
  domain: 'chat',
  title: 'Session export picker defaults to full, exports brief payload, and cancels cleanly',
  tier: 'both',
  tags: ['chat', 'export', 'session'],

  async setup(ctx: SetupContext<DshTestEnv>): Promise<SessionExportJourneyState> {
    await ctx.adapter.authenticate?.(ctx.ui, 'default', ctx.env)
    await clearOverlays(ctx.ui)
    await waitAppReady(ctx.ui)
    await expandSidebarGroup(ctx.ui)

    const sessions = await ctx.readBackendState<SessionsListState>('sessions:list')
    const activeExisting = sessions.items.find((item) => !item.archived) ?? sessions.items[0]
    let sessionId = activeExisting?.sessionId ?? ''
    if (sessionId) {
      await ctx.ui.evaluate((targetId: string) => {
        const row = document.querySelector(`[data-row-key="session:${CSS.escape(targetId)}"]`) as HTMLElement | null
        row?.click()
      }, sessionId)
    } else {
      sessionId = await createAndOpenSession(ctx.ui)
    }

    return {
      sessionId,
      hasPersistedSession: Boolean(activeExisting),
    }
  },

  async act(ui: UiFlowSession, state: SessionExportJourneyState): Promise<void> {
    state.exportResult = await exportSessionViaPicker(ui, { mode: 'brief' })
  },

  async assertLive(ctx: ReadVerifyContext<DshTestEnv>, state: SessionExportJourneyState): Promise<void> {
    const res = state.exportResult
    if (!res || !res.dialogSeen || !res.defaultModeFull || !res.briefModeAvailable) {
      throw new Error(`Export picker failed expected radio/dialog contract: ${JSON.stringify(res)}`)
    }
    if (state.hasPersistedSession && state.sessionId) {
      const fullExport = await ctx.readBackendState<SessionExportState>(`session:export:${state.sessionId}`)
      const briefExport = await ctx.readBackendState<SessionExportState>(`session:export-brief:${state.sessionId}`)
      if (!fullExport.ok || !briefExport.ok) {
        throw new Error(`Backend /api/session.export check failed: full=${String(fullExport.status)}, brief=${String(briefExport.status)}`)
      }
      if (briefExport.text.length > fullExport.text.length) {
        throw new Error('Expected brief export output size to be <= full export output size')
      }
    } else {
      const list = await ctx.readBackendState<SessionsListState>('sessions:list')
      if (!Array.isArray(list.items)) {
        throw new Error('Expected valid backend sessions list during live export assertion')
      }
    }
  },

  persistenceCheck: {
    mode: 'reload',
    async waitForReady(ui: UiFlowSession): Promise<void> {
      await clearOverlays(ui)
      await waitAppReady(ui)
    },
    async assertAfterRecovery(ctx: ReadVerifyContext<DshTestEnv>, state: SessionExportJourneyState): Promise<void> {
      await expandSidebarGroup(ctx.ui)
      const menuTriggers = await ctx.ui.locator('button[data-context-menu-trigger]').count()
      if (menuTriggers === 0) {
        await createAndOpenSession(ctx.ui)
      }
      const list = await ctx.readBackendState<SessionsListState>('sessions:list')
      if (!Array.isArray(list.items)) {
        throw new Error('Expected backend sessions list after reload in session export journey')
      }
      if (state.hasPersistedSession && !list.items.some((item) => item.sessionId === state.sessionId)) {
        throw new Error(`Expected session ${state.sessionId} to remain listed after reload`)
      }
    },
  },

  async negativeOrRecovery(ctx: ReadVerifyContext<DshTestEnv>): Promise<void> {
    const cancelResult = await exportSessionViaPicker(ctx.ui, { cancel: true })
    if (!cancelResult.cancelled || cancelResult.successDialogSeen) {
      throw new Error(`Expected cancelled export dialog to close without download notice: ${JSON.stringify(cancelResult)}`)
    }
  },

  async cleanup(ctx: SetupContext<DshTestEnv>): Promise<void> {
    await clearOverlays(ctx.ui)
    await ctx.adapter.cleanupState?.(ctx.env)
  },
})
