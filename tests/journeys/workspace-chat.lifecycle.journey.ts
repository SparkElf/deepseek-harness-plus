import { defineJourney } from '../../tools/agent-test-kit/core/journey.ts'
import type { ReadVerifyContext, SetupContext, UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import type { DshTestEnv, SessionsListState, WorkspaceReadState } from '../adapters/dsh.adapter.ts'
import { clearOverlays, waitAppReady } from '../flows/auth.flow.ts'
import {
  createAndOpenSession,
  revealSessionChrome,
  sendMessageAndWaitSettled,
} from '../flows/chat.flow.ts'
import { expandSidebarGroup, readWorkspaceRows, selectOrCreateWorkspace } from '../flows/workspace.flow.ts'

interface WorkspaceChatState {
  readonly promptMarker: string
  readonly canSendLiveTurn: boolean
  readonly initialSessionsCount: number
  readonly initialPanelPinned: string | null
  readonly workspaceDir: string
  createdSessionId: string
}

export const workspaceChatLifecycleJourney = defineJourney<WorkspaceChatState, DshTestEnv>({
  id: 'workspace-chat.lifecycle',
  domain: 'workspace',
  title: 'Workspace grouping, session creation, chrome layout, and persistence survive reload',
  tier: 'both',
  mockLlm: true,
  tags: ['workspace', 'chat', 'session-panel'],

  async setup(ctx: SetupContext<DshTestEnv>): Promise<WorkspaceChatState> {
    await ctx.adapter.authenticate?.(ctx.ui, 'default', ctx.env)
    await clearOverlays(ctx.ui)
    await waitAppReady(ctx.ui)
    const sessions = await ctx.readBackendState<SessionsListState>('sessions:list')
    const initialPanelPinned = await ctx.ui.evaluate(() => window.localStorage?.getItem('dsh.sessionPanel.pinned') ?? null)
    const hasMockLlm = Boolean(process.env.DEEPSEEK_BASE_URL || process.env.DSH_CHAT_LIVE_SEND === '1')
    return {
      promptMarker: `gov-chat-probe-${String(Date.now())}`,
      canSendLiveTurn: hasMockLlm,
      initialSessionsCount: sessions.items.length,
      initialPanelPinned,
      workspaceDir: ctx.env.workspaceDir,
      createdSessionId: '',
    }
  },

  async act(ui: UiFlowSession, state: WorkspaceChatState): Promise<void> {
    await expandSidebarGroup(ui)
    await selectOrCreateWorkspace(ui, undefined, state.workspaceDir)
    const sessionId = await createAndOpenSession(ui)
    state.createdSessionId = sessionId
    if (state.canSendLiveTurn) {
      await sendMessageAndWaitSettled(ui, state.promptMarker)
    }
    await revealSessionChrome(ui)
  },

  async assertLive(ctx: ReadVerifyContext<DshTestEnv>, state: WorkspaceChatState): Promise<void> {
    const rows = await readWorkspaceRows(ctx.ui)
    if (rows.workspaces.length === 0 && rows.sessions.length === 0) {
      throw new Error('Expected workspace or session rows rendered in sidebar')
    }
    const chrome = await revealSessionChrome(ctx.ui)
    if (!chrome.hasHeaderCorner) {
      throw new Error('Expected [data-conversation-header-corner] inside active conversation header')
    }
    if (!chrome.hasSessionPanelToggle && !chrome.panelVisible) {
      throw new Error('Expected session panel toggle or open session panel in conversation chrome')
    }
    const backendWorkspaces = await ctx.readBackendState<WorkspaceReadState>('workspace:list')
    const backendSessions = await ctx.readBackendState<SessionsListState>('sessions:list')
    if (backendSessions.items.length < state.initialSessionsCount && backendWorkspaces.workspaces.length === 0) {
      throw new Error('Backend session and workspace state unexpectedly empty during live verification')
    }
    if (state.canSendLiveTurn && state.createdSessionId) {
      const detail = await ctx.readBackendState<{ readonly exists: boolean }>(`session:${state.createdSessionId}`)
      if (!detail.exists) {
        throw new Error(`Expected backend persistence for newly created session ${state.createdSessionId}`)
      }
    }
  },

  persistenceCheck: {
    mode: 'reload',
    async waitForReady(ui: UiFlowSession): Promise<void> {
      await clearOverlays(ui)
      await waitAppReady(ui)
    },
    async assertAfterRecovery(ctx: ReadVerifyContext<DshTestEnv>, state: WorkspaceChatState): Promise<void> {
      await expandSidebarGroup(ctx.ui)
      const rows = await readWorkspaceRows(ctx.ui)
      if (rows.workspaces.length === 0 && rows.sessions.length === 0) {
        throw new Error('Workspace/session rows disappeared after page reload')
      }
      const backendWorkspaces = await ctx.readBackendState<WorkspaceReadState>('workspace:list')
      const backendSessions = await ctx.readBackendState<SessionsListState>('sessions:list')
      if (backendSessions.items.length < state.initialSessionsCount && backendWorkspaces.workspaces.length === 0) {
        throw new Error('Backend sessions/workspaces failed persistence check after reload')
      }
    },
  },

  async negativeOrRecovery(ctx: ReadVerifyContext<DshTestEnv>): Promise<void> {
    await clearOverlays(ctx.ui)
    const composerCount = await ctx.ui.locator('[data-composer-seat] [data-composer-input][contenteditable="true"]').count()
    if (composerCount === 0) {
      await createAndOpenSession(ctx.ui)
    }
    const chrome = await revealSessionChrome(ctx.ui)
    if (!chrome.hasHeaderCorner) {
      throw new Error('Conversation header chrome failed recovery check')
    }
  },

  async cleanup(ctx: SetupContext<DshTestEnv>, state: WorkspaceChatState): Promise<void> {
    await ctx.ui.evaluate((prevPinned: string | null) => {
      if (prevPinned === null) {
        window.localStorage?.removeItem('dsh.sessionPanel.pinned')
      } else {
        window.localStorage?.setItem('dsh.sessionPanel.pinned', prevPinned)
      }
    }, state.initialPanelPinned)
    await clearOverlays(ctx.ui)
    await ctx.adapter.cleanupState?.(ctx.env)
  },
})
