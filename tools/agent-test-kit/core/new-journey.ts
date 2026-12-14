import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { isJourneyTier, normalizePosix } from './journey-scanner.ts'
import { readKitPackageName } from './package-meta.ts'
import type { JourneyTier } from './types.ts'

export interface NewJourneyOptions {
  readonly projectRoot?: string | undefined
  readonly journeysDir?: string | undefined
  readonly domain: string
  readonly id: string
  readonly tier?: JourneyTier | undefined
  readonly title?: string | undefined
  readonly mutatesState?: boolean | undefined
  readonly nonMutationReason?: string | undefined
  readonly force?: boolean | undefined
  readonly packageName?: string | undefined
}

export interface NewJourneyResult {
  readonly filePath: string
  readonly relativePath: string
  readonly id: string
  readonly domain: string
  readonly tier: JourneyTier
}

function toHumanTitle(id: string): string {
  const leaf = id.includes('.') ? id.slice(id.indexOf('.') + 1) : id
  return leaf
    .split(/[-_.]+/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function toIdentifier(id: string): string {
  const parts = id.split(/[^a-zA-Z0-9]+/g).filter(Boolean)
  if (parts.length === 0) return 'journeyDefinition'
  const [first, ...rest] = parts
  return (
    first!.toLowerCase()
    + rest.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('')
    + 'Journey'
  )
}

function quoteSingle(value: string): string {
  return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`
}

export function renderJourneyTemplate(options: {
  readonly id: string
  readonly domain: string
  readonly tier: JourneyTier
  readonly title: string
  readonly mutatesState: boolean
  readonly nonMutationReason?: string | undefined
  readonly packageName: string
}): string {
  const exportName = toIdentifier(options.id)
  const persistenceSection = options.mutatesState
    ? `  persistenceCheck: {
    mode: 'reload',
    async assertAfterRecovery(ctx: ReadVerifyContext, state: JourneyState): Promise<void> {
      await ctx.ui.byTestId('app-shell').waitFor?.({ state: 'visible', timeout: 10000 })
      const persisted = await ctx.readBackendState<unknown>(\`verify:\${state.marker}\`)
      if (!persisted) {
        throw new Error(\`Expected persisted backend state for marker \${state.marker}\`)
      }
    },
  },`
    : `  mutatesState: false,
  nonMutationReason: ${quoteSingle(options.nonMutationReason ?? 'Read-only verification journey with no persistent state mutation')},`

  return `import {
  defineJourney,
  type ReadVerifyContext,
  type SetupContext,
  type UiFlowSession,
} from '${options.packageName}'

interface JourneyState {
  readonly marker: string
}

export const ${exportName} = defineJourney<JourneyState>({
  id: ${quoteSingle(options.id)},
  domain: ${quoteSingle(options.domain)},
  title: ${quoteSingle(options.title)},
  tier: ${quoteSingle(options.tier)},
${options.mutatesState ? '' : `${persistenceSection}\n`}  async setup(ctx: SetupContext): Promise<JourneyState> {
    await ctx.adapter.seedState?.(ctx.env)
    return { marker: '${options.id}-' + String(Date.now()) }
  },

  async act(ui: UiFlowSession, _state: JourneyState): Promise<void> {
    // Keep DOM details inside tests/flows/*.flow.ts; call semantic flow helpers here.
    await ui.goto('/')
    await ui.byTestId('app-shell').waitFor?.({ state: 'visible', timeout: 10000 })
  },

  async assertLive(ctx: ReadVerifyContext, state: JourneyState): Promise<void> {
    const live = await ctx.readBackendState<unknown>(\`live:\${state.marker}\`)
    if (live === null) {
      throw new Error(\`Live backend verification failed for \${state.marker}\`)
    }
  },

${options.mutatesState ? `${persistenceSection}\n\n` : ''}  async negativeOrRecovery(_ctx: ReadVerifyContext, _state: JourneyState): Promise<void> {
    // Optional: inject fault/invalid input and assert clean recovery.
  },

  async cleanup(ctx: SetupContext, _state: JourneyState): Promise<void> {
    await ctx.adapter.cleanupState?.(ctx.env)
  },
})
`
}

export function createNewJourney(options: NewJourneyOptions): NewJourneyResult {
  const domain = options.domain.trim()
  const id = options.id.trim()
  if (!domain) {
    throw new Error('new-journey requires a non-empty --domain')
  }
  if (!id || id.includes('/') || id.includes('\\') || id.includes('..')) {
    throw new Error(`Invalid journey --id '${options.id}'; use dot/hyphen identifiers like 'auth.login-persistence'`)
  }

  const tier: JourneyTier = options.tier ?? 'both'
  if (!isJourneyTier(tier)) {
    throw new Error(`Invalid --tier '${String(tier)}'; expected ci-ego | real-carrier | both`)
  }

  const mutatesState = options.mutatesState !== false
  if (!mutatesState) {
    const reason = (options.nonMutationReason ?? '').trim()
    if (reason.length < 8) {
      throw new Error('--non-mutation-reason (>= 8 chars) is required when --mutates false')
    }
  }

  const projectRoot = resolve(options.projectRoot ?? process.cwd())
  const journeysDir = resolve(projectRoot, options.journeysDir ?? 'tests/journeys')
  const filePath = resolve(journeysDir, `${id}.journey.ts`)
  if (existsSync(filePath) && !options.force) {
    throw new Error(`Journey file already exists: ${filePath} (pass --force to overwrite)`)
  }

  const content = renderJourneyTemplate({
    id,
    domain,
    tier,
    title: options.title?.trim() || toHumanTitle(id),
    mutatesState,
    ...(options.nonMutationReason !== undefined ? { nonMutationReason: options.nonMutationReason } : {}),
    packageName: options.packageName ?? readKitPackageName(),
  })

  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, content, 'utf8')

  return {
    filePath,
    relativePath: normalizePosix(relative(projectRoot, filePath)),
    id,
    domain,
    tier,
  }
}
