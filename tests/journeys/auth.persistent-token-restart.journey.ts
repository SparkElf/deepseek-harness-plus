import { defineJourney } from '../../tools/agent-test-kit/core/journey.ts'
import type { ReadVerifyContext, SetupContext, UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import type { AuthStatusState, DshTestEnv } from '../adapters/dsh.adapter.ts'
import { clearOverlays, openDshShell, resetCarrierStorage, waitAppReady } from '../flows/auth.flow.ts'

interface AuthRestartState {
  readonly baseUrl: string
  readonly token: string | undefined
  readonly initialAuth: AuthStatusState
}

export const authPersistentTokenRestartJourney = defineJourney<AuthRestartState, DshTestEnv>({
  id: 'auth.persistent-token-restart',
  domain: 'auth',
  title: 'Launch-token authentication issues persistent cookie surviving carrier restart',
  tier: 'both',
  tags: ['auth', 'restart', 'token'],

  async setup(ctx: SetupContext<DshTestEnv>): Promise<AuthRestartState> {
    await ctx.adapter.seedState?.(ctx.env)
    const initialAuth = await ctx.readBackendState<AuthStatusState>('auth:status')
    if (!initialAuth.authenticated) {
      throw new Error(`Expected backend auth precheck to succeed before journey; got status=${String(initialAuth.status)}`)
    }
    return {
      baseUrl: ctx.env.baseUrl,
      token: ctx.env.token,
      initialAuth,
    }
  },

  async act(ui: UiFlowSession, state: AuthRestartState): Promise<void> {
    await openDshShell(ui, state.baseUrl, state.token)
    await clearOverlays(ui)
    await waitAppReady(ui)
  },

  async assertLive(ctx: ReadVerifyContext<DshTestEnv>, _state: AuthRestartState): Promise<void> {
    await waitAppReady(ctx.ui)
    const liveUrl = new URL(await ctx.ui.url())
    if (liveUrl.searchParams.has('token')) {
      throw new Error(`Expected launch token query parameter to be exchanged and stripped from URL, got ${liveUrl.toString()}`)
    }
    const backendAuth = await ctx.readBackendState<AuthStatusState>('auth:token-cookie')
    if (!backendAuth.authenticated || backendAuth.status !== 200) {
      throw new Error(`Expected authenticated backend HTTP 200 after token exchange, got ${JSON.stringify(backendAuth)}`)
    }
  },

  persistenceCheck: {
    mode: 'restart-carrier',
    async waitForReady(ui: UiFlowSession): Promise<void> {
      await clearOverlays(ui)
      await waitAppReady(ui)
    },
    async assertAfterRecovery(ctx: ReadVerifyContext<DshTestEnv>, _state: AuthRestartState): Promise<void> {
      await waitAppReady(ctx.ui)
      const recoveredUrl = new URL(await ctx.ui.url())
      if (recoveredUrl.searchParams.has('token')) {
        throw new Error(`Expected recovered session URL to omit launch token, got ${recoveredUrl.toString()}`)
      }
      const backendAfter = await ctx.readBackendState<AuthStatusState>('auth:status')
      if (!backendAfter.authenticated || backendAfter.status !== 200) {
        throw new Error(`Expected persistent cookie authentication after restart, got ${JSON.stringify(backendAfter)}`)
      }
    },
  },

  async negativeOrRecovery(ctx: ReadVerifyContext<DshTestEnv>, state: AuthRestartState): Promise<void> {
    await resetCarrierStorage(ctx.ui)
    await ctx.ui.reload({ waitUntil: 'domcontentloaded' })
    await clearOverlays(ctx.ui)
    await waitAppReady(ctx.ui)
    const stillAuthed = await ctx.readBackendState<AuthStatusState>('auth:status')
    if (!stillAuthed.authenticated) {
      await openDshShell(ctx.ui, state.baseUrl, state.token)
    }
    const finalAuth = await ctx.readBackendState<AuthStatusState>('auth:status')
    if (!finalAuth.authenticated) {
      throw new Error('Authentication failed to recover cleanly after origin storage reset')
    }
  },

  async cleanup(ctx: SetupContext<DshTestEnv>): Promise<void> {
    await clearOverlays(ctx.ui)
    await ctx.adapter.cleanupState?.(ctx.env)
  },
})
