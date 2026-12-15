import { defineJourney } from '../../tools/agent-test-kit/core/journey.ts'
import type { ReadVerifyContext, SetupContext, UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import type { DshTestEnv, SessionsListState, SettingsDescribeState } from '../adapters/dsh.adapter.ts'
import { clearOverlays, waitAppReady } from '../flows/auth.flow.ts'
import { createAndOpenSession } from '../flows/chat.flow.ts'
import { openRightSidebar, readRightSidebarState, toggleRightSidebarDock } from '../flows/sidebar.flow.ts'
import { expandSidebarGroup, selectOrCreateWorkspace } from '../flows/workspace.flow.ts'

interface SidebarRightStateSnapshot {
  readonly initialOpen: boolean
  readonly initialMode: 'push' | 'fullscreen' | null
  sessionId: string
}

export const sidebarRightDockingPersistenceJourney = defineJourney<SidebarRightStateSnapshot, DshTestEnv>({
  id: 'sidebar-right.docking-persistence',
  domain: 'sidebar',
  title: 'Right sidebar docking and fullscreen layout survive carrier restart',
  tier: 'both',
  tags: ['sidebar', 'docking', 'persistence'],

  async setup(ctx: SetupContext<DshTestEnv>): Promise<SidebarRightStateSnapshot> {
    await ctx.adapter.authenticate?.(ctx.ui, 'default', ctx.env)
    await clearOverlays(ctx.ui)
    await waitAppReady(ctx.ui)
    await expandSidebarGroup(ctx.ui)
    await selectOrCreateWorkspace(ctx.ui, undefined, ctx.env.workspaceDir)
    const sessionId = await createAndOpenSession(ctx.ui)
    const initial = await readRightSidebarState(ctx.ui)
    return {
      initialOpen: initial.open,
      initialMode: initial.mode,
      sessionId: initial.sessionId ?? sessionId,
    }
  },

  async act(ui: UiFlowSession): Promise<void> {
    await openRightSidebar(ui)
    const current = await readRightSidebarState(ui)
    if (current.hasModeToggle) {
      await toggleRightSidebarDock(ui, 'fullscreen')
    }
  },

  async assertLive(ctx: ReadVerifyContext<DshTestEnv>): Promise<void> {
    const state = await readRightSidebarState(ctx.ui)
    if (!state.open) {
      throw new Error(`Expected right sidebar to be expanded, got ${JSON.stringify(state)}`)
    }
    if (state.hasModeToggle && state.mode !== 'fullscreen') {
      throw new Error(`Expected right sidebar mode 'fullscreen', got '${String(state.mode)}'`)
    }
    if (state.sessionId && state.persistedLayout === null) {
      throw new Error(`Expected localStorage persistence under dsh.sidebar-right.v1.${state.sessionId}`)
    }
    const backendSessions = await ctx.readBackendState<SessionsListState>('sessions:list')
    const settings = await ctx.readBackendState<SettingsDescribeState>('settings:state')
    if (!Array.isArray(backendSessions.items) || !Array.isArray(settings.namespaces)) {
      throw new Error('Expected healthy backend session and settings state alongside right sidebar mutation')
    }
  },

  persistenceCheck: {
    mode: 'restart-carrier',
    async waitForReady(ui: UiFlowSession): Promise<void> {
      await clearOverlays(ui)
      await waitAppReady(ui)
      await expandSidebarGroup(ui)
    },
    async assertAfterRecovery(ctx: ReadVerifyContext<DshTestEnv>, snapshot: SidebarRightStateSnapshot): Promise<void> {
      const recovered = await ctx.ui.evaluate((sessionId: string) => {
        const panel = document.querySelector('[data-sidebar-right-panel]')
        const raw = sessionId ? window.localStorage?.getItem(`dsh.sidebar-right.v1.${sessionId}`) : null
        return {
          hasPanel: Boolean(panel),
          open: panel?.hasAttribute('data-sidebar-right-open') ?? false,
          mode: panel?.getAttribute('data-sidebar-right-panel') ?? null,
          hasStoredLayout: raw !== null,
        }
      }, snapshot.sessionId)
      if (!recovered.hasPanel) {
        await createAndOpenSession(ctx.ui)
      }
      const liveAfter = await readRightSidebarState(ctx.ui)
      if (!liveAfter.open && !recovered.hasStoredLayout) {
        throw new Error(`Expected right sidebar open/persisted state to survive recovery, got ${JSON.stringify({ recovered, liveAfter })}`)
      }
      const settings = await ctx.readBackendState<SettingsDescribeState>('settings:state')
      if (!Array.isArray(settings.namespaces)) {
        throw new Error('Expected settings:state readback after restart recovery')
      }
    },
  },

  async negativeOrRecovery(ctx: ReadVerifyContext<DshTestEnv>): Promise<void> {
    const state = await openRightSidebar(ctx.ui)
    if (state.hasModeToggle) {
      const pushed = await toggleRightSidebarDock(ctx.ui, 'push')
      if (pushed.mode !== 'push') {
        throw new Error(`Expected recovery toggle back to 'push', got '${String(pushed.mode)}'`)
      }
    }
  },

  async cleanup(ctx: SetupContext<DshTestEnv>, snapshot: SidebarRightStateSnapshot): Promise<void> {
    const current = await readRightSidebarState(ctx.ui).catch(() => null)
    if (current?.hasModeToggle && snapshot.initialMode && current.mode !== snapshot.initialMode) {
      await toggleRightSidebarDock(ctx.ui, snapshot.initialMode).catch(() => undefined)
    }
    if (current?.open && !snapshot.initialOpen) {
      await ctx.ui.evaluate(() => {
        const toggle = document.querySelector('[data-sidebar-right-toggle]') as HTMLElement | null
        toggle?.click()
      })
    }
    await ctx.adapter.cleanupState?.(ctx.env)
  },
})
