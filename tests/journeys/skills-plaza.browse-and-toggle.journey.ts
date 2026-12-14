import { defineJourney } from '../../tools/agent-test-kit/core/journey.ts'
import type { ReadVerifyContext, SetupContext, UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import type { DshTestEnv } from '../adapters/dsh.adapter.ts'
import { clearOverlays, waitAppReady } from '../flows/auth.flow.ts'
import {
  navPlugins,
  navSkills,
  openSkillsBundled,
  readSkillIconState,
  sortSkillPlaza,
  type PlazaSortResult,
  type SkillIconInspectionRow,
} from '../flows/skills-plugins.flow.ts'

interface SkillsPlazaJourneyState {
  skillRows: readonly SkillIconInspectionRow[]
  plazaResult?: PlazaSortResult
}

interface BackendSkillsSnapshot {
  readonly listStatus: number
  readonly marketStatus: number
}

interface BackendPluginsSnapshot {
  readonly plugins: readonly unknown[]
  readonly bundles: readonly unknown[]
}

export const skillsPlazaBrowseAndToggleJourney = defineJourney<SkillsPlazaJourneyState, DshTestEnv>({
  id: 'skills-plaza.browse-and-toggle',
  domain: 'skills-plugins',
  title: 'Skill Center built-in artwork, plaza sorting, and Plugins panel browse without broken icons',
  tier: 'both',
  tags: ['skills', 'plaza', 'plugins'],
  mutatesState: false,
  nonMutationReason: 'Read-only navigation, bundled expansion, icon inspection, and plaza sort browsing.',

  async setup(ctx: SetupContext<DshTestEnv>): Promise<SkillsPlazaJourneyState> {
    await ctx.adapter.authenticate?.(ctx.ui, 'default', ctx.env)
    await clearOverlays(ctx.ui)
    await waitAppReady(ctx.ui)
    return { skillRows: [] }
  },

  async act(ui: UiFlowSession, state: SkillsPlazaJourneyState): Promise<void> {
    await navSkills(ui)
    await openSkillsBundled(ui)
    state.skillRows = await readSkillIconState(ui)
    state.plazaResult = await sortSkillPlaza(ui)
    await navPlugins(ui)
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
  },

  persistenceCheck: {
    mode: 'reload',
    async waitForReady(ui: UiFlowSession): Promise<void> {
      await clearOverlays(ui)
      await waitAppReady(ui)
    },
    async assertAfterRecovery(ctx: ReadVerifyContext<DshTestEnv>): Promise<void> {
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
    },
  },

  async negativeOrRecovery(ctx: ReadVerifyContext<DshTestEnv>): Promise<void> {
    await sortSkillPlaza(ctx.ui)
    await navPlugins(ctx.ui)
    await navSkills(ctx.ui)
    const icons = await readSkillIconState(ctx.ui)
    if (icons.length === 0) {
      throw new Error('Skill Center failed to recover skill list after switching back from Plugins')
    }
  },

  async cleanup(ctx: SetupContext<DshTestEnv>): Promise<void> {
    await clearOverlays(ctx.ui)
    await ctx.adapter.cleanupState?.(ctx.env)
  },
})
