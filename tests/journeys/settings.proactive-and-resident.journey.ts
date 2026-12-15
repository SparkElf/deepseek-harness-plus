import { defineJourney } from '../../tools/agent-test-kit/core/journey.ts'
import type { ReadVerifyContext, SetupContext, UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import {
  updateDshSettingsNamespace,
  type DshTestEnv,
  type SchedulesReadState,
  type SettingsDescribeState,
  type WorkspaceReadState,
} from '../adapters/dsh.adapter.ts'
import { clearOverlays, waitAppReady } from '../flows/auth.flow.ts'
import {
  openGeneralSettings,
  readGeneralSettingsState,
  setProactiveToggle,
} from '../flows/settings.flow.ts'
import { navAgents } from '../flows/skills-plugins.flow.ts'

interface ProactiveSettingsState {
  readonly initialEnabled: boolean
  readonly targetEnabled: boolean
  readonly proactiveAvailable: boolean
}

function readProactiveEnabledFromDescribe(settings: SettingsDescribeState): boolean | undefined {
  const nsValue = settings.byNamespace.proactive as { readonly enabled?: boolean } | undefined
  if (nsValue && typeof nsValue.enabled === 'boolean') {
    return nsValue.enabled
  }
  return undefined
}

function assertResidentInvariants(schedules: SchedulesReadState, workspace: WorkspaceReadState): void {
  if (schedules.proactiveTasks.length === 0) return
  if (!schedules.singleProactiveTargetSessionId) {
    throw new Error(`Expected all proactive:* schedules to share a single target session, found ${String(schedules.proactiveTasks.length)} tasks`)
  }
  const targetId = schedules.singleProactiveTargetSessionId
  if (workspace.workspaces.length > 0) {
    const grouped = workspace.workspaces.some((ws) => ws.sessionIds.includes(targetId))
    if (!grouped) {
      throw new Error(`Proactive resident session ${targetId} is ungrouped (not present in any workspace member list)`)
    }
  }
}

export const settingsProactiveAndResidentJourney = defineJourney<ProactiveSettingsState, DshTestEnv>({
  id: 'settings.proactive-and-resident',
  domain: 'settings',
  title: 'General proactive toggle persists across restart and keeps single grouped resident target',
  tier: 'both',
  profile: 'plus',
  tags: ['settings', 'proactive', 'resident'],

  async setup(ctx: SetupContext<DshTestEnv>): Promise<ProactiveSettingsState> {
    await ctx.adapter.authenticate?.(ctx.ui, 'default', ctx.env)
    await clearOverlays(ctx.ui)
    await waitAppReady(ctx.ui)

    const initialDescribe = await ctx.readBackendState<SettingsDescribeState>('settings:state')
    await openGeneralSettings(ctx.ui)
    const generalUi = await readGeneralSettingsState(ctx.ui)
    const backendEnabled = readProactiveEnabledFromDescribe(initialDescribe)
    const initialEnabled = generalUi.proactiveChecked ?? backendEnabled ?? true
    return {
      initialEnabled,
      targetEnabled: !initialEnabled,
      proactiveAvailable: generalUi.proactivePresent,
    }
  },

  async act(ui: UiFlowSession, state: ProactiveSettingsState): Promise<void> {
    if (!state.proactiveAvailable) {
      throw new Error('Proactive toggle [role="switch"] not rendered in General settings on this profile')
    }
    await setProactiveToggle(ui, state.targetEnabled)
    await clearOverlays(ui)
    await ui.keyboardPress('Escape')
  },

  async assertLive(ctx: ReadVerifyContext<DshTestEnv>, state: ProactiveSettingsState): Promise<void> {
    await openGeneralSettings(ctx.ui)
    const generalUi = await readGeneralSettingsState(ctx.ui)
    if (generalUi.proactiveChecked !== state.targetEnabled) {
      throw new Error(`Expected General settings switch=${String(state.targetEnabled)}, got ${String(generalUi.proactiveChecked)}`)
    }

    const settings = await ctx.readBackendState<SettingsDescribeState>('settings:state')
    const persisted = readProactiveEnabledFromDescribe(settings)
    if (persisted !== undefined && persisted !== state.targetEnabled) {
      throw new Error(`Backend settings.proactive.enabled=${String(persisted)}, expected ${String(state.targetEnabled)}`)
    }

    const [schedules, workspace] = await Promise.all([
      ctx.readBackendState<SchedulesReadState>('schedules:list'),
      ctx.readBackendState<WorkspaceReadState>('workspace:list'),
    ])
    assertResidentInvariants(schedules, workspace)
  },

  persistenceCheck: {
    mode: 'restart-carrier',
    async waitForReady(ui: UiFlowSession): Promise<void> {
      await clearOverlays(ui)
      await waitAppReady(ui)
    },
    async assertAfterRecovery(ctx: ReadVerifyContext<DshTestEnv>, state: ProactiveSettingsState): Promise<void> {
      await openGeneralSettings(ctx.ui)
      const recoveredUi = await readGeneralSettingsState(ctx.ui)
      if (recoveredUi.proactiveChecked !== state.targetEnabled) {
        throw new Error(`Expected proactive switch=${String(state.targetEnabled)} after restart, got ${String(recoveredUi.proactiveChecked)}`)
      }

      const [settings, schedules, workspace] = await Promise.all([
        ctx.readBackendState<SettingsDescribeState>('settings:state'),
        ctx.readBackendState<SchedulesReadState>('schedules:list'),
        ctx.readBackendState<WorkspaceReadState>('workspace:list'),
      ])
      const persisted = readProactiveEnabledFromDescribe(settings)
      if (persisted !== undefined && persisted !== state.targetEnabled) {
        throw new Error(`Backend proactive setting reverted across restart: got ${String(persisted)}`)
      }
      assertResidentInvariants(schedules, workspace)
    },
  },

  async negativeOrRecovery(ctx: ReadVerifyContext<DshTestEnv>, state: ProactiveSettingsState): Promise<void> {
    await setProactiveToggle(ctx.ui, state.initialEnabled)
    await ctx.ui.keyboardPress('Escape')
    await navAgents(ctx.ui)
    const restored = await ctx.readBackendState<SettingsDescribeState>('settings:state')
    const persisted = readProactiveEnabledFromDescribe(restored)
    if (persisted !== undefined && persisted !== state.initialEnabled) {
      throw new Error(`Expected recovery toggle to restore proactive.enabled=${String(state.initialEnabled)}, got ${String(persisted)}`)
    }
  },

  async cleanup(ctx: SetupContext<DshTestEnv>, state: ProactiveSettingsState): Promise<void> {
    if (state.proactiveAvailable) {
      try {
        await setProactiveToggle(ctx.ui, state.initialEnabled)
        await ctx.ui.keyboardPress('Escape')
      } catch {
        await updateDshSettingsNamespace(ctx.env, 'proactive', { enabled: state.initialEnabled }).catch(() => undefined)
      }
    }
    await ctx.adapter.cleanupState?.(ctx.env)
  },
})
