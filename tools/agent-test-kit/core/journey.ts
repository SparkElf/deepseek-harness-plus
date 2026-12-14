import { isJourneyTier } from './types.ts'
import type {
  DiagnosticArtifact,
  JourneyDefinition,
  JourneyPhase,
  ReadVerifyContext,
  RuntimeErrorEvent,
  SetupContext,
  TestKitConfig,
  UiFlowSession,
} from './types.ts'

const VALID_RECOVERY_MODES = new Set(['reload', 'restart-carrier'])

const FORBIDDEN_WRITE_KEYS = [
  'adapter',
  'seedState',
  'cleanupState',
  'restartApp',
  'readBackendState',
  'env',
  'config',
] as const

export class JourneyContractError extends Error {
  readonly journeyId: string

  constructor(journeyId: string, message: string) {
    super(`Journey contract invalid (${journeyId || 'unknown'}): ${message}`)
    this.name = 'JourneyContractError'
    this.journeyId = journeyId
  }
}

export interface JourneyExecutionErrorDetails {
  readonly phase: JourneyPhase
  readonly journeyId: string
  readonly diagnostics: string
  readonly runtimeErrors: readonly RuntimeErrorEvent[]
  readonly artifacts: readonly DiagnosticArtifact[]
  readonly nextHint: string
  readonly cause?: unknown
}

export class JourneyExecutionError extends Error {
  readonly phase: JourneyPhase
  readonly journeyId: string
  readonly diagnostics: string
  readonly runtimeErrors: readonly RuntimeErrorEvent[]
  readonly artifacts: readonly DiagnosticArtifact[]
  readonly nextHint: string

  constructor(details: JourneyExecutionErrorDetails) {
    super(
      formatJourneyFailureReport({
        phase: details.phase,
        journeyId: details.journeyId,
        diagnostics: details.diagnostics,
        runtimeErrors: details.runtimeErrors,
        artifacts: details.artifacts,
        nextHint: details.nextHint,
      }),
      details.cause !== undefined ? { cause: details.cause } : undefined,
    )
    this.name = 'JourneyExecutionError'
    this.phase = details.phase
    this.journeyId = details.journeyId
    this.diagnostics = details.diagnostics
    this.runtimeErrors = details.runtimeErrors
    this.artifacts = details.artifacts
    this.nextHint = details.nextHint
  }
}

export function formatJourneyFailureReport(input: {
  readonly phase: JourneyPhase
  readonly journeyId: string
  readonly diagnostics: string
  readonly runtimeErrors: readonly RuntimeErrorEvent[]
  readonly artifacts: readonly DiagnosticArtifact[]
  readonly nextHint: string
}): string {
  const errorLines =
    input.runtimeErrors.length > 0
      ? `; runtimeErrors=${input.runtimeErrors
          .map((e) => `[${e.source}] ${e.message}${e.stack ? ` (${e.stack.split('\n')[0] ?? ''})` : ''}`)
          .join(' | ')}`
      : ''
  const artifactList =
    input.artifacts.length > 0
      ? input.artifacts.map((a) => `${a.kind}:${a.path}`).join(', ')
      : 'none'

  return [
    `FAILED PHASE: ${input.phase}`,
    `DIAGNOSTICS: [${input.journeyId}] ${input.diagnostics}${errorLines}`,
    `ARTIFACTS: ${artifactList}`,
    `NEXT HINT: ${input.nextHint}`,
  ].join('\n')
}

function defaultNextHint(phase: JourneyPhase, hasRuntimeErrors: boolean): string {
  if (hasRuntimeErrors) {
    return 'Fix the uncaught browser pageerror, console.error, failed request, or HTTP 5xx defect directly before re-running.'
  }
  switch (phase) {
    case 'setup':
      return 'Verify adapter.resolveEnv, adapter.seedState, and adapter.authenticate preconditions; never hardcode pre-existing user state.'
    case 'act':
      return 'Move brittle DOM interactions into tests/flows/*.flow.ts with data-testid selectors and wait on semantic DOM state instead of fixed timeouts.'
    case 'assertLive':
      return 'Inspect the live UI state and readBackendState mismatch; fix the UI/API integration rather than weakening assertions.'
    case 'persistenceCheck':
      return 'State failed to survive reload/restart. Fix backend write durability or hydration sync — NEVER mask persistenceCheck failures with waitForTimeout.'
    case 'negativeOrRecovery':
      return 'Verify the error boundary, validation feedback, or recovery path restores clean UI and backend state.'
    case 'cleanup':
      return 'Make cleanup() idempotent so resources created during setup or act are always removed cleanly.'
  }
}

function requireNonEmptyString(value: unknown, field: string, journeyId: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new JourneyContractError(journeyId, `missing or empty required field '${field}'`)
  }
  return value
}

export function defineJourney<TState = void, TEnv = unknown>(
  def: JourneyDefinition<TState, TEnv>,
): JourneyDefinition<TState, TEnv> {
  const rawId = typeof def.id === 'string' ? def.id.trim() : ''
  requireNonEmptyString(def.id, 'id', rawId)
  requireNonEmptyString(def.domain, 'domain', rawId)
  requireNonEmptyString(def.title, 'title', rawId)

  if (!isJourneyTier(def.tier)) {
    throw new JourneyContractError(rawId, `invalid tier '${String(def.tier)}'; expected ci-ego | real-carrier | both`)
  }

  for (const fnName of ['setup', 'act', 'assertLive', 'cleanup'] as const) {
    if (typeof def[fnName] !== 'function') {
      throw new JourneyContractError(rawId, `missing required lifecycle function '${fnName}'`)
    }
  }

  if (def.negativeOrRecovery !== undefined && typeof def.negativeOrRecovery !== 'function') {
    throw new JourneyContractError(rawId, `'negativeOrRecovery' must be a function when provided`)
  }

  const mutatesState = def.mutatesState !== false
  if (mutatesState) {
    if (!def.persistenceCheck) {
      throw new JourneyContractError(
        rawId,
        `mutating journey must declare 'persistenceCheck' with mode ('reload' | 'restart-carrier') and assertAfterRecovery`,
      )
    }
    if (!VALID_RECOVERY_MODES.has(def.persistenceCheck.mode)) {
      throw new JourneyContractError(
        rawId,
        `invalid persistenceCheck.mode '${String(def.persistenceCheck.mode)}'; expected reload | restart-carrier`,
      )
    }
    if (typeof def.persistenceCheck.assertAfterRecovery !== 'function') {
      throw new JourneyContractError(rawId, `persistenceCheck.assertAfterRecovery must be a function`)
    }
  } else {
    if (typeof def.nonMutationReason !== 'string' || def.nonMutationReason.trim().length < 8) {
      throw new JourneyContractError(
        rawId,
        `non-mutating journey (mutatesState: false) must provide 'nonMutationReason' with at least 8 non-whitespace characters`,
      )
    }
    if (def.persistenceCheck !== undefined) {
      if (!VALID_RECOVERY_MODES.has(def.persistenceCheck.mode)) {
        throw new JourneyContractError(
          rawId,
          `invalid persistenceCheck.mode '${String(def.persistenceCheck.mode)}'; expected reload | restart-carrier`,
        )
      }
      if (typeof def.persistenceCheck.assertAfterRecovery !== 'function') {
        throw new JourneyContractError(rawId, `persistenceCheck.assertAfterRecovery must be a function`)
      }
    }
  }

  return def
}

function createStrictUiProxy(ui: UiFlowSession): UiFlowSession {
  const proxyTarget: UiFlowSession = {
    carrier: ui.carrier,
    ...(ui.egoPage !== undefined ? { egoPage: ui.egoPage } : {}),
    url: () => ui.url(),
    goto: (url, opts) => ui.goto(url, opts),
    reload: (opts) => ui.reload(opts),
    clearOriginStorage: () => ui.clearOriginStorage(),
    setViewportSize: (size) => ui.setViewportSize(size),
    byTestId: (testId) => ui.byTestId(testId),
    locator: (selector) => ui.locator(selector),
    waitForSelector: (selector, opts) => ui.waitForSelector(selector, opts),
    waitForTimeout: (ms) => ui.waitForTimeout(ms),
    evaluate: (fn, arg) => ui.evaluate(fn, arg),
    keyboardInsertText: (text) => ui.keyboardInsertText(text),
    keyboardPress: (key) => ui.keyboardPress(key),
    snapshotText: (opts) => ui.snapshotText(opts),
    captureScreenshot: (name, opts) => ui.captureScreenshot(name, opts),
    drainRuntimeErrors: () => ui.drainRuntimeErrors(),
    ...(ui.flushRuntimeErrors ? { flushRuntimeErrors: () => ui.flushRuntimeErrors!() } : {}),
    ...(ui.getCapturedArtifacts ? { getCapturedArtifacts: () => ui.getCapturedArtifacts!() } : {}),
  }
  return Object.freeze(proxyTarget)
}

function assertNoLeakedWriteHandles(target: object, label: string, journeyId: string): void {
  for (const key of FORBIDDEN_WRITE_KEYS) {
    if (key in target && !(label === 'ReadVerifyContext' && key === 'readBackendState')) {
      throw new JourneyContractError(journeyId, `${label} must not expose write/backend handle '${key}'`)
    }
  }
}

function createReadVerifyContext<TEnv>(
  ui: UiFlowSession,
  config: TestKitConfig<TEnv>,
  env: TEnv,
  journeyId: string,
): ReadVerifyContext<TEnv> {
  const ctx: ReadVerifyContext<TEnv> = Object.freeze({
    ui: createStrictUiProxy(ui),
    readBackendState: <T>(query: string) => config.adapter.readBackendState<T>(query, env),
  })
  assertNoLeakedWriteHandles(ctx, 'ReadVerifyContext', journeyId)
  return ctx
}

export interface RunJourneyOptions<TEnv = unknown> {
  readonly ui: UiFlowSession
  readonly config: TestKitConfig<TEnv>
  readonly env?: TEnv | undefined
  readonly role?: string | undefined
  readonly recreateSessionAfterRestart?: (() => Promise<UiFlowSession>) | undefined
}

export interface JourneyExecutionResult<TState = void> {
  readonly journeyId: string
  readonly passed: boolean
  readonly state: TState
  readonly artifacts: readonly DiagnosticArtifact[]
  readonly durationMs: number
}

function errorSummary(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}

function collectArtifacts(session: UiFlowSession): DiagnosticArtifact[] {
  return [...(session.getCapturedArtifacts?.() ?? [])]
}

async function tryCaptureFailureScreenshot(
  session: UiFlowSession,
  journeyId: string,
  phase: JourneyPhase,
): Promise<void> {
  try {
    await session.captureScreenshot(`failure-${journeyId}-${phase}`, { fullPage: true, phase })
  } catch {
    // Best-effort screenshot capture; page may be closed or mock may omit screenshot.
  }
}

async function assertCleanRuntimeErrors(
  session: UiFlowSession,
  phase: JourneyPhase,
  journeyId: string,
  extraArtifacts: readonly DiagnosticArtifact[],
): Promise<void> {
  await session.flushRuntimeErrors?.()
  const errors = session.drainRuntimeErrors()
  if (errors.length === 0) return
  const artifacts = [...extraArtifacts, ...collectArtifacts(session)]
  const deduped = artifacts.filter(
    (artifact, index) => artifacts.findIndex((item) => item.path === artifact.path && item.kind === artifact.kind) === index,
  )
  throw new JourneyExecutionError({
    phase,
    journeyId,
    diagnostics: `Detected ${String(errors.length)} runtime error(s) during ${phase}`,
    runtimeErrors: errors,
    artifacts: deduped,
    nextHint: defaultNextHint(phase, true),
  })
}

function assertCarrierAllowed<TState, TEnv>(
  validated: JourneyDefinition<TState, TEnv>,
  ui: UiFlowSession,
  config: TestKitConfig<TEnv>,
): void {
  if (ui.carrier !== 'ego') {
    throw new JourneyExecutionError({
      phase: 'setup',
      journeyId: validated.id,
      diagnostics: `The framework's sole carrier is ego-lite; received ui.carrier='${String(ui.carrier)}'.`,
      runtimeErrors: [],
      artifacts: collectArtifacts(ui),
      nextHint: `Provide an ego UiFlowSession created via createEgoSession().`,
    })
  }
  if (config.enforceCarrier !== undefined && config.enforceCarrier !== ui.carrier) {
    throw new JourneyExecutionError({
      phase: 'setup',
      journeyId: validated.id,
      diagnostics: `Carrier enforcement requires '${config.enforceCarrier}', received ui.carrier='${ui.carrier}'.`,
      runtimeErrors: [],
      artifacts: collectArtifacts(ui),
      nextHint: `Provide a '${config.enforceCarrier}' UiFlowSession matching config.enforceCarrier.`,
    })
  }
}

export async function runJourney<TState = void, TEnv = unknown>(
  def: JourneyDefinition<TState, TEnv>,
  options: RunJourneyOptions<TEnv>,
): Promise<JourneyExecutionResult<TState>> {
  const validated = defineJourney(def)
  assertCarrierAllowed(validated, options.ui, options.config)
  const startedAt = Date.now()
  let currentUi = options.ui
  let currentPhase: JourneyPhase = 'setup'
  let hasState = false
  let state = undefined as unknown as TState
  let primaryExecutionError: JourneyExecutionError | undefined

  const resolvedEnv: TEnv =
    options.env !== undefined
      ? options.env
      : options.config.adapter.resolveEnv
        ? await options.config.adapter.resolveEnv({
            carrier: currentUi.carrier,
            journeyId: validated.id,
          })
        : (undefined as unknown as TEnv)

  const createSetupCtx = (session: UiFlowSession): SetupContext<TEnv> => ({
    env: resolvedEnv,
    config: options.config,
    ui: session,
    adapter: options.config.adapter,
    journeyId: validated.id,
    carrier: session.carrier,
    readBackendState: <T>(query: string) => options.config.adapter.readBackendState<T>(query, resolvedEnv),
  })

  const priorArtifacts: DiagnosticArtifact[] = []
  const mergeArtifacts = (session: UiFlowSession): DiagnosticArtifact[] => {
    const merged = [...priorArtifacts, ...collectArtifacts(session)]
    return merged.filter(
      (artifact, index) => merged.findIndex((item) => item.path === artifact.path && item.kind === artifact.kind) === index,
    )
  }

  try {
    // Phase 1: setup
    currentPhase = 'setup'
    if (options.role && options.config.adapter.authenticate) {
      await options.config.adapter.authenticate(currentUi, options.role, resolvedEnv)
    }
    state = await validated.setup(createSetupCtx(currentUi))
    hasState = true
    await assertCleanRuntimeErrors(currentUi, 'setup', validated.id, priorArtifacts)

    // Phase 2: act (isolated UI proxy ONLY — zero backend write handles)
    currentPhase = 'act'
    const uiProxy = createStrictUiProxy(currentUi)
    assertNoLeakedWriteHandles(uiProxy, 'act(ui)', validated.id)
    await validated.act(uiProxy, state)

    // Phase 3: assertLive (UI + readBackendState only + zero runtime errors)
    currentPhase = 'assertLive'
    await validated.assertLive(createReadVerifyContext(currentUi, options.config, resolvedEnv, validated.id), state)
    await assertCleanRuntimeErrors(currentUi, 'assertLive', validated.id, priorArtifacts)

    // Phase 4: persistenceCheck (reload or restart-carrier + waitForReady + assertAfterRecovery)
    if (validated.persistenceCheck) {
      currentPhase = 'persistenceCheck'
      if (validated.persistenceCheck.mode === 'reload') {
        await currentUi.reload()
      } else {
        if (!options.config.adapter.restartApp) {
          throw new Error(
            `persistenceCheck.mode is 'restart-carrier' but adapter.restartApp is not implemented`,
          )
        }
        priorArtifacts.push(...collectArtifacts(currentUi))
        await options.config.adapter.restartApp(resolvedEnv, currentUi)
        if (options.recreateSessionAfterRestart) {
          currentUi = await options.recreateSessionAfterRestart()
        }
      }

      if (validated.persistenceCheck.waitForReady) {
        await validated.persistenceCheck.waitForReady(currentUi, state)
      } else if (options.config.adapter.waitForReady) {
        await options.config.adapter.waitForReady(currentUi, resolvedEnv)
      }

      await validated.persistenceCheck.assertAfterRecovery(
        createReadVerifyContext(currentUi, options.config, resolvedEnv, validated.id),
        state,
      )
      await assertCleanRuntimeErrors(currentUi, 'persistenceCheck', validated.id, priorArtifacts)
    }

    // Phase 5: negativeOrRecovery (optional)
    if (validated.negativeOrRecovery) {
      currentPhase = 'negativeOrRecovery'
      await validated.negativeOrRecovery(
        createReadVerifyContext(currentUi, options.config, resolvedEnv, validated.id),
        state,
      )
      await assertCleanRuntimeErrors(currentUi, 'negativeOrRecovery', validated.id, priorArtifacts)
    }
  } catch (error) {
    if (error instanceof JourneyExecutionError) {
      await tryCaptureFailureScreenshot(currentUi, validated.id, error.phase)
      primaryExecutionError = new JourneyExecutionError({
        phase: error.phase,
        journeyId: error.journeyId,
        diagnostics: error.diagnostics,
        runtimeErrors: error.runtimeErrors,
        artifacts: mergeArtifacts(currentUi),
        nextHint: error.nextHint,
        cause: error,
      })
    } else {
      await tryCaptureFailureScreenshot(currentUi, validated.id, currentPhase)
      await currentUi.flushRuntimeErrors?.().catch(() => undefined)
      const runtimeErrors = currentUi.drainRuntimeErrors()
      primaryExecutionError = new JourneyExecutionError({
        phase: currentPhase,
        journeyId: validated.id,
        diagnostics: errorSummary(error),
        runtimeErrors,
        artifacts: mergeArtifacts(currentUi),
        nextHint: defaultNextHint(currentPhase, runtimeErrors.length > 0),
        cause: error,
      })
    }
  } finally {
    if (hasState) {
      try {
        await validated.cleanup(createSetupCtx(currentUi), state)
      } catch (cleanupErr) {
        const cleanupMessage = errorSummary(cleanupErr)
        if (primaryExecutionError) {
          primaryExecutionError = new JourneyExecutionError({
            phase: primaryExecutionError.phase,
            journeyId: primaryExecutionError.journeyId,
            diagnostics: `${primaryExecutionError.diagnostics}; cleanupError=${cleanupMessage}`,
            runtimeErrors: primaryExecutionError.runtimeErrors,
            artifacts: mergeArtifacts(currentUi),
            nextHint: primaryExecutionError.nextHint,
            cause: primaryExecutionError,
          })
        } else {
          await tryCaptureFailureScreenshot(currentUi, validated.id, 'cleanup')
          await currentUi.flushRuntimeErrors?.().catch(() => undefined)
          const runtimeErrors = currentUi.drainRuntimeErrors()
          primaryExecutionError = new JourneyExecutionError({
            phase: 'cleanup',
            journeyId: validated.id,
            diagnostics: cleanupMessage,
            runtimeErrors,
            artifacts: mergeArtifacts(currentUi),
            nextHint: defaultNextHint('cleanup', runtimeErrors.length > 0),
            cause: cleanupErr,
          })
        }
      }
    }
  }

  if (primaryExecutionError) {
    throw primaryExecutionError
  }

  return {
    journeyId: validated.id,
    passed: true,
    state,
    artifacts: mergeArtifacts(currentUi),
    durationMs: Date.now() - startedAt,
  }
}
