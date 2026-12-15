import type { UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import { dismissVisibleOverlays, waitUntil } from './_shared.ts'

/** Open the DSH shell at baseUrl, optionally exchanging a launch token before waiting for readiness. */
export async function openDshShell(
  ui: UiFlowSession,
  baseUrl: string,
  token?: string,
): Promise<void> {
  if (token) {
    const targetUrl = new URL(baseUrl)
    targetUrl.searchParams.set('token', token)
    await ui.goto(targetUrl.toString(), { waitUntil: 'commit', timeout: 30000 })
  } else {
    await ui.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
  }
  await clearOverlays(ui)
  await waitAppReady(ui)
}

/** Wait until the main DSH workspace shell renders its primary session creation affordance. */
export async function waitAppReady(ui: UiFlowSession, timeoutMs = 45000): Promise<void> {
  await waitUntil(
    'DSH workspace shell ready',
    async () => {
      await dismissVisibleOverlays(ui)
      return (await ui.byTestId('new-session-button').count()) > 0
    },
    { timeoutMs, intervalMs: 250 },
  )
}

/** Clear localStorage and sessionStorage on the active browser origin. */
export async function resetCarrierStorage(ui: UiFlowSession): Promise<void> {
  await ui.clearOriginStorage()
}

/** Dismiss onboarding, disclaimer, or stale modal backdrop overlays if present. */
export async function clearOverlays(ui: UiFlowSession): Promise<number> {
  return dismissVisibleOverlays(ui)
}
