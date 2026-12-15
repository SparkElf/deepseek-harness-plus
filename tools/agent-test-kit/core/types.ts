import type ts from 'typescript'

/** The framework's sole UI carrier is ego-lite; Playwright and standard Chrome are disabled. */
export type CarrierKind = 'ego'

/**
 * Journey lane suitability: `ci-ego` runs in the CI ego lane (a Windows self-hosted
 * ego runner; the local gate lane executes it until that runner is registered),
 * `real-carrier` runs against the local isolated real-machine target, and `both`
 * runs in both lanes. Every lane drives the same ego-lite carrier.
 */
export type JourneyTier = 'ci-ego' | 'real-carrier' | 'both'

/** The accepted journey lanes; kept here so the execution path never loads the TypeScript compiler. */
export const VALID_JOURNEY_TIERS: readonly JourneyTier[] = ['ci-ego', 'real-carrier', 'both']

/** Type guard for {@link JourneyTier}. */
export function isJourneyTier(value: unknown): value is JourneyTier {
  return value === 'ci-ego' || value === 'real-carrier' || value === 'both'
}

export type JourneyPhase =
  | 'setup'
  | 'act'
  | 'assertLive'
  | 'persistenceCheck'
  | 'negativeOrRecovery'
  | 'cleanup'

export type RuntimeErrorSource = 'pageerror' | 'console.error' | 'http-5xx' | 'requestfailed'

export interface RuntimeErrorEvent {
  readonly source: RuntimeErrorSource
  readonly message: string
  readonly timestamp: string
  readonly url?: string | undefined
  readonly status?: number | undefined
  readonly method?: string | undefined
  readonly stack?: string | undefined
}

export interface DiagnosticArtifact {
  readonly kind: 'screenshot' | 'trace' | 'log' | 'snapshot'
  readonly name: string
  readonly path: string
  readonly phase?: JourneyPhase | undefined
  readonly contentType?: string | undefined
}

export interface UiLocatorLike {
  click(options?: { timeout?: number }): Promise<void>
  fill(value: string, options?: { timeout?: number }): Promise<void>
  press?(key: string, options?: { timeout?: number }): Promise<void>
  waitFor?(options?: { state?: 'attached' | 'detached' | 'visible' | 'hidden'; timeout?: number }): Promise<void>
  isVisible?(options?: { timeout?: number }): Promise<boolean>
  textContent(options?: { timeout?: number }): Promise<string | null>
  innerText?(options?: { timeout?: number }): Promise<string>
  count(): Promise<number>
  first(): UiLocatorLike
  nth(index: number): UiLocatorLike
  locator(selector: string): UiLocatorLike
}

export interface EgoPageLike {
  url?(): string | Promise<string>
  goto(url: string, options?: { waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' | 'commit'; timeout?: number }): Promise<unknown>
  reload?(options?: { waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' | 'commit'; timeout?: number }): Promise<unknown>
  setViewportSize?(viewportSize: { width: number; height: number }): Promise<void>
  cdp?(method: string, params?: Record<string, unknown>): Promise<unknown>
  locator?(selector: string): UiLocatorLike
  click?(selector: string, options?: { timeout?: number }): Promise<unknown>
  fill?(selector: string, value: string, options?: { timeout?: number }): Promise<unknown>
  press?(selector: string, key: string, options?: { timeout?: number }): Promise<unknown>
  waitForSelector?(selector: string, options?: { state?: 'attached' | 'detached' | 'visible' | 'hidden'; timeout?: number }): Promise<unknown>
  waitForTimeout?(timeout: number): Promise<void>
  evaluate<R, A = unknown>(pageFunction: ((arg: A) => R | Promise<R>) | string, arg?: A): Promise<R>
  keyboard?: {
    insertText?(text: string): Promise<void>
    type?(text: string): Promise<void>
    press(key: string): Promise<void>
  }
  snapshot?(options?: { scope?: string }): Promise<string>
  screenshot?(options?: { path?: string; fullPage?: boolean }): Promise<unknown>
  on?(event: string, listener: (...args: never[]) => void): unknown
  drainRuntimeErrors?(): readonly RuntimeErrorEvent[]
  /** Read and clear the CDP events buffered for this Page (ego `page.events()`). */
  events?(): Promise<readonly unknown[]>
}

export interface UiFlowSession {
  readonly carrier: CarrierKind
  readonly egoPage?: EgoPageLike | undefined
  url(): Promise<string>
  goto(url: string, options?: { waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' | 'commit'; timeout?: number }): Promise<void>
  reload(options?: { waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' | 'commit'; timeout?: number }): Promise<void>
  clearOriginStorage(): Promise<void>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  byTestId(testId: string): UiLocatorLike
  locator(selector: string): UiLocatorLike
  waitForSelector(selector: string, options?: { state?: 'attached' | 'detached' | 'visible' | 'hidden'; timeout?: number }): Promise<void>
  waitForTimeout(ms: number): Promise<void>
  evaluate<R, A = unknown>(pageFunction: ((arg: A) => R | Promise<R>) | string, arg?: A): Promise<R>
  keyboardInsertText(text: string): Promise<void>
  keyboardPress(key: string): Promise<void>
  snapshotText(options?: { fullPage?: boolean }): Promise<string>
  captureScreenshot(name: string, options?: { fullPage?: boolean; phase?: JourneyPhase }): Promise<DiagnosticArtifact>
  drainRuntimeErrors(): RuntimeErrorEvent[]
  /** Await one immediate CDP event-buffer drain before reading runtime errors, when the carrier supports it. */
  flushRuntimeErrors?(): Promise<void>
  getCapturedArtifacts?(): readonly DiagnosticArtifact[]
}

export interface SetupContext<TEnv = unknown> {
  readonly env: TEnv
  readonly config: TestKitConfig<TEnv>
  readonly ui: UiFlowSession
  readonly adapter: AppAdapter<TEnv>
  readonly journeyId: string
  readonly carrier: CarrierKind
  readBackendState<T>(query: string): Promise<T>
}

export interface ReadVerifyContext<TEnv = unknown> {
  readonly ui: UiFlowSession
  readBackendState<T>(query: string): Promise<T>
  /** @internal Type-level carrier for TEnv so adapter generics remain aligned; never populated at runtime. */
  readonly __envBrand?: TEnv | undefined
}

export type PersistenceRecoveryMode = 'reload' | 'restart-carrier'

export interface JourneyPersistenceCheck<TState = void, TEnv = unknown> {
  readonly mode: PersistenceRecoveryMode
  readonly waitForReady?: ((ui: UiFlowSession, state: TState) => Promise<void>) | undefined
  assertAfterRecovery(ctx: ReadVerifyContext<TEnv>, state: TState): Promise<void>
}

export interface JourneyDefinition<TState = void, TEnv = unknown> {
  readonly id: string
  readonly domain: string
  readonly title: string
  readonly tier: JourneyTier
  /** Target application profile for this journey; defaults to 'web'. */
  readonly profile?: 'web' | 'plus' | undefined
  /** Whether this journey needs the keyless mock LLM endpoint injected by the runner. */
  readonly mockLlm?: boolean | undefined
  readonly tags?: readonly string[] | undefined
  readonly mutatesState?: boolean | undefined
  readonly nonMutationReason?: string | undefined
  readonly allowed5xxPatterns?: readonly (RegExp | string)[] | undefined
  /** Project-owned exemption for attributed third-party runtime noise (matched against message or url). */
  readonly allowedRuntimeErrorPatterns?: readonly (RegExp | string)[] | undefined
  setup(ctx: SetupContext<TEnv>): Promise<TState>
  act(ui: UiFlowSession, state: TState): Promise<void>
  assertLive(ctx: ReadVerifyContext<TEnv>, state: TState): Promise<void>
  persistenceCheck?: JourneyPersistenceCheck<TState, TEnv> | undefined
  negativeOrRecovery?: ((ctx: ReadVerifyContext<TEnv>, state: TState) => Promise<void>) | undefined
  cleanup(ctx: SetupContext<TEnv>, state: TState): Promise<void>
}

export interface AppAdapter<TEnv = unknown> {
  resolveEnv?(options?: { carrier?: CarrierKind; journeyId?: string }): Promise<TEnv> | TEnv
  restartApp?(env: TEnv, ui?: UiFlowSession): Promise<void>
  waitForReady?(ui: UiFlowSession, env: TEnv): Promise<void>
  seedState?(env: TEnv): Promise<void>
  cleanupState?(env: TEnv): Promise<void>
  readBackendState<T>(query: string, env: TEnv): Promise<T>
  authenticate?(ui: UiFlowSession, role: string, env?: TEnv): Promise<void>
}

export interface TierRunnerConfig {
  readonly command: string
  readonly args?: readonly string[] | undefined
  readonly cwd?: string | undefined
  readonly description?: string | undefined
  readonly carrier?: CarrierKind | undefined
  readonly env?: Readonly<Record<string, string>> | undefined
  readonly timeoutMs?: number | undefined
}

export interface LintViolation {
  readonly ruleId: string
  readonly file: string
  readonly line?: number | undefined
  readonly column?: number | undefined
  readonly message: string
  readonly severity?: 'error' | 'warning' | undefined
}

export interface CustomAstRuleContext {
  readonly filePath: string
  readonly relativePath: string
  readonly sourceText: string
  readonly kind: 'journey' | 'flow' | 'other'
  readonly sourceFile: ts.SourceFile
  /** The TypeScript compiler API, injected so project rules need no own typescript import. */
  readonly ts: typeof ts
}

export interface CustomAstRule {
  readonly id: string
  readonly description: string
  readonly scope?: 'journeys' | 'flows' | 'all' | undefined
  readonly severity?: 'error' | 'warning' | undefined
  readonly pattern?: RegExp | undefined
  readonly message?: string | undefined
  check?(ctx: CustomAstRuleContext): readonly Omit<LintViolation, 'ruleId'>[]
}

export interface TestKitConfig<TEnv = unknown> {
  readonly projectRoot?: string | undefined
  readonly baseUrl: string
  readonly evidenceDir: string
  readonly testsDir?: string | undefined
  readonly flowsDir?: string | undefined
  readonly journeysDir?: string | undefined
  readonly adaptersDir?: string | undefined
  readonly catalogPath?: string | undefined
  readonly impactDomainsPath?: string | undefined
  readonly sourceRoots?: readonly string[] | undefined
  readonly governedRoots?: readonly string[] | undefined
  readonly staticLeafPatterns?: readonly string[] | undefined
  readonly unmappedExempt?: readonly string[] | undefined
  readonly allowed5xxPatterns?: readonly (RegExp | string)[] | undefined
  /** Project-owned exemption for attributed third-party runtime noise (matched against message or url). */
  readonly allowedRuntimeErrorPatterns?: readonly (RegExp | string)[] | undefined
  readonly maxWaitForTimeoutMs?: number | undefined
  readonly allowHardcodedUrls?: boolean | undefined
  readonly enforceCarrier?: CarrierKind | undefined
  readonly disablePlaywright?: boolean | undefined
  readonly gitDiffProvider?: ((options?: { readonly baseRef?: string | undefined; readonly projectRoot?: string | undefined }) => Promise<readonly string[]>) | undefined
  readonly tiers: Readonly<Record<string, TierRunnerConfig>>
  readonly lintRules?: readonly CustomAstRule[] | undefined
  readonly adapter: AppAdapter<TEnv>
}

export interface ImpactDomainSubtagConfig {
  readonly paths: readonly string[]
  readonly tiers?: readonly string[] | undefined
  readonly replaySpecs?: readonly string[] | undefined
  readonly journeys?: readonly string[] | undefined
  readonly carrierJourneys?: readonly string[] | undefined
}

export interface ImpactDomainConfig {
  readonly paths: readonly string[]
  readonly tiers?: readonly string[] | undefined
  readonly replaySpecs?: readonly string[] | undefined
  readonly journeys?: readonly string[] | undefined
  readonly carrierJourneys?: readonly string[] | undefined
  readonly subtags?: Readonly<Record<string, ImpactDomainSubtagConfig>> | undefined
}

export interface ImpactDomainsManifest {
  readonly escalation?: readonly string[] | undefined
  readonly staticLeafPatterns?: readonly string[] | undefined
  readonly unmappedExempt?: readonly string[] | undefined
  readonly domains: Readonly<Record<string, ImpactDomainConfig>>
}

export interface SelectedJourneyInfo {
  readonly id: string
  readonly file?: string | undefined
  readonly domain?: string | undefined
  readonly tier?: JourneyTier | undefined
  readonly mutatesState?: boolean | undefined
  readonly nonMutationReason?: string | undefined
}

export interface ImpactPlan {
  readonly changedFiles: readonly string[]
  readonly escalated: boolean
  readonly escalationMatches: readonly string[]
  readonly matchedDomains: readonly string[]
  readonly matchedSubtags: readonly string[]
  readonly selectedTiers: readonly string[]
  readonly selectedReplaySpecs: readonly string[]
  readonly selectedJourneys: readonly string[]
  readonly selectedJourneyDetails: readonly SelectedJourneyInfo[]
  readonly selectedCarrierJourneys: readonly string[]
  readonly staticLeafFiles: readonly string[]
  readonly unmappedModules: readonly string[]
  readonly unmappedJourneys: readonly string[]
}

export function defineTestKitConfig<TEnv = unknown>(config: TestKitConfig<TEnv>): TestKitConfig<TEnv> {
  return config
}
