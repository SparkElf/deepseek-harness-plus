import { defineJourney } from '../../tools/agent-test-kit/core/journey.ts'
import type { ReadVerifyContext, SetupContext, UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import { setDshBundleEnabled, type DshTestEnv } from '../adapters/dsh.adapter.ts'
import { clearOverlays, waitAppReady } from '../flows/auth.flow.ts'
import {
  navPlugins,
  navSkills,
  openPluginsMore,
  openSkillsBundled,
  readPluginBundleToggle,
  readSkillIconState,
  setPluginBundleEnabled,
  sortSkillPlaza,
  type PlazaSortResult,
  type SkillIconInspectionRow,
} from '../flows/skills-plugins.flow.ts'

const TOGGLE_BUNDLE = '@deepseek-ai/dsh-timeline'

interface SkillsPlazaJourneyState {
  skillRows: readonly SkillIconInspectionRow[]
  plazaResult?: PlazaSortResult
  initialBundleEnabled: boolean
  targetBundleEnabled: boolean
}

interface BackendSkillsSnapshot {
  readonly listStatus: number
  readonly marketStatus: number
}

interface BackendPluginsSnapshot {
  readonly plugins: readonly unknown[]
  readonly bundles: readonly {
    readonly name?: string | undefined
    readonly enabled?: boolean | undefined
  }[]
}

export const skillsPlazaBrowseAndToggleJourney = defineJourney<SkillsPlazaJourneyState, DshTestEnv>({
  id: 'skills-plaza.browse-and-toggle',
  domain: 'skills-plugins',
  title: 'Skill Center artwork and plaza sorting stay healthy while a plugin bundle toggle persists across restart',
  tier: 'both',
  profile: 'plus',
  tags: ['skills', 'plaza', 'plugins'],

  async setup(ctx: SetupContext<DshTestEnv>): Promise<SkillsPlazaJourneyState> {
    await ctx.adapter.authenticate?.(ctx.ui, 'default', ctx.env)
    await clearOverlays(ctx.ui)
    await waitAppReady(ctx.ui)
    const plugins = await ctx.readBackendState<BackendPluginsSnapshot>('plugins:list')
    const target = plugins.bundles.find((bundle) => bundle.name === TOGGLE_BUNDLE)
    if (!target) {
      throw new Error(`Expected toggleable bundle ${TOGGLE_BUNDLE} in pluginManager/listBundles`)
    }
    const initialBundleEnabled = target.enabled === true
    return {
      skillRows: [],
      initialBundleEnabled,
      targetBundleEnabled: !initialBundleEnabled,
    }
  },

  async act(ui: UiFlowSession, state: SkillsPlazaJourneyState): Promise<void> {
    await navSkills(ui)
    await openSkillsBundled(ui)
    state.skillRows = await readSkillIconState(ui)
    state.plazaResult = await sortSkillPlaza(ui)
    await navPlugins(ui)
    await setPluginBundleEnabled(ui, TOGGLE_BUNDLE, state.targetBundleEnabled)
  },

  async assertLive(ctx: ReadVerifyContext<DshTestEnv>, state: SkillsPlazaJourneyState): Promise<void> {
    const broken = state.skillRows.filter((row) => row.brokenImages > 0)
    if (broken.length > 0) {
      throw new Error(`Found broken skill row images: ${JSON.stringify(broken)}`)
    }
    if (state.skillRows.length === 0) {
      throw new Error('Expected at least one rendered skill row in Skills Center')
    }
    const [skillsApi, pluginsApi] = await Promise.all([
      ctx.readBackendState<BackendSkillsSnapshot>('skills:list'),
      ctx.readBackendState<BackendPluginsSnapshot>('plugins:list'),
    ])
    if (skillsApi.listStatus !== 200) {
      throw new Error(`Expected GET /api/dsh-skill-center/list HTTP 200, got ${String(skillsApi.listStatus)}`)
    }
    if (!Array.isArray(pluginsApi.bundles)) {
      throw new Error('Expected backend pluginManager/listBundles array')
    }
    const bundle = pluginsApi.bundles.find((candidate) => candidate.name === TOGGLE_BUNDLE)
    if (bundle?.enabled !== state.targetBundleEnabled) {
      throw new Error(
        `Expected backend bundle ${TOGGLE_BUNDLE} enabled=${String(state.targetBundleEnabled)}, got ${String(bundle?.enabled)}`,
      )
    }
  },

  persistenceCheck: {
    mode: 'restart-carrier',
    async waitForReady(ui: UiFlowSession): Promise<void> {
      await clearOverlays(ui)
      await waitAppReady(ui)
    },
    async assertAfterRecovery(ctx: ReadVerifyContext<DshTestEnv>, state: SkillsPlazaJourneyState): Promise<void> {
      await navSkills(ctx.ui)
      const count = await openSkillsBundled(ctx.ui)
      if (count === 0) {
        throw new Error('Expected bundled skill rows to re-hydrate after reload')
      }
      const icons = await readSkillIconState(ctx.ui)
      if (icons.some((row) => row.brokenImages > 0)) {
        throw new Error('Detected broken skill artwork images after reload')
      }
      const skillsApi = await ctx.readBackendState<BackendSkillsSnapshot>('skills:list')
      if (skillsApi.listStatus !== 200) {
        throw new Error(`Expected skills:list HTTP 200 after reload, got ${String(skillsApi.listStatus)}`)
      }
      await openPluginsMore(ctx.ui)
      const plugins = await ctx.readBackendState<BackendPluginsSnapshot>('plugins:list')
      const bundle = plugins.bundles.find((candidate) => candidate.name === TOGGLE_BUNDLE)
      if (bundle?.enabled !== state.targetBundleEnabled) {
        throw new Error(
          `Expected bundle ${TOGGLE_BUNDLE} enabled=${String(state.targetBundleEnabled)} after restart, got ${String(bundle?.enabled)}`,
        )
      }
      const uiState = await readPluginBundleToggle(ctx.ui, TOGGLE_BUNDLE)
      if (uiState.enabled !== state.targetBundleEnabled) {
        throw new Error(
          `Expected Plugins panel switch for ${TOGGLE_BUNDLE} enabled=${String(state.targetBundleEnabled)} after restart, got ${String(uiState.enabled)}`,
        )
      }
    },
  },

  async negativeOrRecovery(ctx: ReadVerifyContext<DshTestEnv>, state: SkillsPlazaJourneyState): Promise<void> {
    await setPluginBundleEnabled(ctx.ui, TOGGLE_BUNDLE, state.initialBundleEnabled)
    const plugins = await ctx.readBackendState<BackendPluginsSnapshot>('plugins:list')
    const bundle = plugins.bundles.find((candidate) => candidate.name === TOGGLE_BUNDLE)
    if (bundle?.enabled !== state.initialBundleEnabled) {
      throw new Error(
        `Expected recovery toggle to restore ${TOGGLE_BUNDLE} enabled=${String(state.initialBundleEnabled)}, got ${String(bundle?.enabled)}`,
      )
    }
    await navSkills(ctx.ui)
    await openSkillsBundled(ctx.ui)
    const icons = await readSkillIconState(ctx.ui)
    if (icons.length === 0) {
      throw new Error('Skill Center failed to recover skill list after switching back from Plugins')
    }
  },

  async cleanup(ctx: SetupContext<DshTestEnv>, state: SkillsPlazaJourneyState): Promise<void> {
    try {
      await setDshBundleEnabled(ctx.env, TOGGLE_BUNDLE, state.initialBundleEnabled)
    } catch {
      // Already restored by negativeOrRecovery or a failed act; cleanup stays idempotent.
    }
    await clearOverlays(ctx.ui)
    await ctx.adapter.cleanupState?.(ctx.env)
  },
})
