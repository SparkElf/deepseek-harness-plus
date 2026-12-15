import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { generateFlowsCatalog } from './gen-catalog.ts'
import { normalizePosix } from './journey-scanner.ts'
import { readKitPackageName } from './package-meta.ts'

export interface InitProjectOptions {
  readonly targetDir?: string | undefined
  readonly baseUrl?: string | undefined
  readonly evidenceDir?: string | undefined
  readonly force?: boolean | undefined
  readonly packageName?: string | undefined
}

export interface InitProjectResult {
  readonly targetDir: string
  readonly createdFiles: readonly string[]
  readonly skippedFiles: readonly string[]
}

function writeScaffoldFile(
  absPath: string,
  content: string,
  force: boolean,
  targetDir: string,
  created: string[],
  skipped: string[],
): void {
  const rel = normalizePosix(relative(targetDir, absPath))
  if (existsSync(absPath) && !force) {
    skipped.push(rel)
    return
  }
  mkdirSync(dirname(absPath), { recursive: true })
  writeFileSync(absPath, content, 'utf8')
  created.push(rel)
}

function loadGenericSkillMarkdown(): string {
  const skillPath = resolve(import.meta.dirname, '..', 'skills', 'test-governance.generic.md')
  if (existsSync(skillPath)) {
    return readFileSync(skillPath, 'utf8')
  }
  return '# Test Governance\n\nRun `test-kit affected --plan`, read `tests/FLOWS-CATALOG.md`, and author journeys with `test-kit new-journey`.\n'
}

export function initProject(options: InitProjectOptions = {}): InitProjectResult {
  const targetDir = resolve(options.targetDir ?? process.cwd())
  const baseUrl = options.baseUrl ?? 'http://127.0.0.1:4173'
  const evidenceDir = options.evidenceDir ?? './test-evidence/journeys'
  const force = options.force === true
  const packageName = options.packageName ?? readKitPackageName()

  const created: string[] = []
  const skipped: string[] = []

  const configContent = `import type { TestKitConfig } from '${packageName}'

interface ProjectTestEnv {
  readonly token: string
}

const config: TestKitConfig<ProjectTestEnv> = {
  baseUrl: process.env.APP_BASE_URL ?? ${JSON.stringify(baseUrl)},
  evidenceDir: ${JSON.stringify(evidenceDir)},
  testsDir: 'tests',
  flowsDir: 'tests/flows',
  journeysDir: 'tests/journeys',
  catalogPath: 'tests/FLOWS-CATALOG.md',
  impactDomainsPath: 'tests/impact-domains.yaml',
  sourceRoots: ['src/*'],
  staticLeafPatterns: ['src/utils/**', 'src/types/**'],
  unmappedExempt: [],
  maxWaitForTimeoutMs: 2000,
  enforceCarrier: 'ego',
  disablePlaywright: true,
  tiers: {
    unit: {
      command: 'pnpm',
      args: ['test'],
      description: 'Unit test suite',
    },
    journeys: {
      command: 'node',
      args: ['tests/journeys/run-ego-journey.mjs'],
      carrier: 'ego',
      description: 'Closed-loop journey execution via ego-lite (Windows ego host; CI needs a self-hosted ego runner)',
    },
  },
  adapter: {
    resolveEnv() {
      return { token: process.env.TEST_AUTH_TOKEN ?? 'demo-token' }
    },
    async readBackendState<T>(_query: string, _env: ProjectTestEnv): Promise<T> {
      return { ok: true } as T
    },
    async authenticate(ui, _role, env) {
      await ui.goto('/login')
      await ui.evaluate((token: string) => {
        window.localStorage?.setItem('auth_token', token)
      }, env?.token ?? 'demo-token')
    },
  },
}

export default config
`

  const impactYamlContent = `escalation:
  - package.json
  - pnpm-lock.yaml
  - tsconfig*.json

staticLeafPatterns:
  - src/utils/**
  - src/types/**

domains:
  auth:
    paths:
      - src/auth/**
      - src/**
    tiers:
      - unit
    journeys:
      - auth.login-persistence
`

  const authFlowContent = `import type { UiFlowSession } from '${packageName}'

export interface LoginCredentials {
  readonly username: string
  readonly password: string
}

/**
 * Fill login credentials and submit the authentication form.
 * @param ui - Carrier-neutral UI flow session.
 * @param creds - Username and password to submit.
 */
export async function loginWithCredentials(
  ui: UiFlowSession,
  creds: LoginCredentials,
): Promise<void> {
  await ui.goto('/login')
  await ui.byTestId('auth-username-input').fill(creds.username)
  await ui.byTestId('auth-password-input').fill(creds.password)
  await ui.byTestId('auth-submit-btn').click()
  await ui.byTestId('app-shell').waitFor?.({ state: 'visible', timeout: 10000 })
}

/**
 * Sign out from the authenticated user menu.
 * @param ui - Carrier-neutral UI flow session.
 */
export async function logoutCurrentUser(ui: UiFlowSession): Promise<void> {
  await ui.byTestId('user-menu-trigger').click()
  await ui.byTestId('logout-btn').click()
  await ui.byTestId('auth-username-input').waitFor?.({ state: 'visible', timeout: 10000 })
}
`

  const authJourneyContent = `import {
  defineJourney,
  type ReadVerifyContext,
  type SetupContext,
  type UiFlowSession,
} from '${packageName}'
import { loginWithCredentials } from '../flows/auth.flow.ts'

interface AuthPersistenceState {
  readonly username: string
}

export const authLoginPersistenceJourney = defineJourney<AuthPersistenceState>({
  id: 'auth.login-persistence',
  domain: 'auth',
  title: 'Login session survives browser reload',
  tier: 'both',

  async setup(ctx: SetupContext): Promise<AuthPersistenceState> {
    await ctx.adapter.seedState?.(ctx.env)
    return { username: 'smoke-user' }
  },

  async act(ui: UiFlowSession, state: AuthPersistenceState): Promise<void> {
    await loginWithCredentials(ui, {
      username: state.username,
      password: 'demo-password',
    })
  },

  async assertLive(ctx: ReadVerifyContext, state: AuthPersistenceState): Promise<void> {
    const visibleUser = await ctx.ui.byTestId('current-user').textContent()
    if (!visibleUser?.includes(state.username)) {
      throw new Error(\`Expected live UI to display \${state.username}, got \${String(visibleUser)}\`)
    }
    const session = await ctx.readBackendState<{ active?: boolean }>(\`session:\${state.username}\`)
    if (!session) {
      throw new Error('Expected active backend session record')
    }
  },

  persistenceCheck: {
    mode: 'reload',
    async assertAfterRecovery(ctx: ReadVerifyContext, state: AuthPersistenceState): Promise<void> {
      await ctx.ui.byTestId('app-shell').waitFor?.({ state: 'visible', timeout: 10000 })
      const persisted = await ctx.readBackendState<{ active?: boolean }>(\`session:\${state.username}\`)
      if (!persisted) {
        throw new Error('Session did not persist across reload')
      }
    },
  },

  async negativeOrRecovery(ctx: ReadVerifyContext, state: AuthPersistenceState): Promise<void> {
    await ctx.ui.reload()
    await ctx.ui.byTestId('app-shell').waitFor?.({ state: 'visible', timeout: 10000 })
    const recovered = await ctx.readBackendState<{ active?: boolean }>(\`session:\${state.username}\`)
    if (!recovered) {
      throw new Error('Recovery check failed: session record disappeared after reload')
    }
  },

  async cleanup(ctx: SetupContext, _state: AuthPersistenceState): Promise<void> {
    await ctx.adapter.cleanupState?.(ctx.env)
  },
})
`

  const journeyIndexContent = `import { authLoginPersistenceJourney } from './auth.login-persistence.journey.ts'

export const ALL_JOURNEYS = [authLoginPersistenceJourney] as const
`

  const journeyRunnerTemplatePath = resolve(import.meta.dirname, '..', 'templates', 'run-ego-journey.mjs')
  const journeyRunnerContent = readFileSync(journeyRunnerTemplatePath, 'utf8').replaceAll('__PACKAGE_NAME__', packageName)

  const lefthookSnippet = `pre-commit:
  commands:
    test-kit-lint:
      run: npx test-kit lint --config ./tests/test-kit.config.ts
    test-kit-catalog:
      run: npx test-kit gen-catalog --check --config ./tests/test-kit.config.ts
`

  const ciSnippet = `name: Test Governance Gates
on:
  pull_request:

jobs:
  test-governance:
    # Node-only gates run on any CI host. Closed-loop ego execution needs a Windows
    # ego host (self-hosted runner); until one is registered, journeys run in the
    # local gate lane and ubuntu CI runs unit/replay tiers plus --plan.
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npx test-kit lint --config ./tests/test-kit.config.ts
      - run: npx test-kit gen-catalog --check --config ./tests/test-kit.config.ts
      - run: npx test-kit affected --plan --config ./tests/test-kit.config.ts
`

  writeScaffoldFile(
    resolve(targetDir, 'tests/test-kit.config.ts'),
    configContent,
    force,
    targetDir,
    created,
    skipped,
  )
  writeScaffoldFile(
    resolve(targetDir, 'tests/impact-domains.yaml'),
    impactYamlContent,
    force,
    targetDir,
    created,
    skipped,
  )
  writeScaffoldFile(
    resolve(targetDir, 'tests/flows/auth.flow.ts'),
    authFlowContent,
    force,
    targetDir,
    created,
    skipped,
  )
  writeScaffoldFile(
    resolve(targetDir, 'tests/journeys/auth.login-persistence.journey.ts'),
    authJourneyContent,
    force,
    targetDir,
    created,
    skipped,
  )
  writeScaffoldFile(
    resolve(targetDir, 'tests/journeys/index.ts'),
    journeyIndexContent,
    force,
    targetDir,
    created,
    skipped,
  )
  writeScaffoldFile(
    resolve(targetDir, 'tests/journeys/run-ego-journey.mjs'),
    journeyRunnerContent,
    force,
    targetDir,
    created,
    skipped,
  )
  writeScaffoldFile(
    resolve(targetDir, '.agents/skills/test-governance/SKILL.md'),
    loadGenericSkillMarkdown(),
    force,
    targetDir,
    created,
    skipped,
  )
  writeScaffoldFile(
    resolve(targetDir, 'tests/ci/lefthook-snippet.yml'),
    lefthookSnippet,
    force,
    targetDir,
    created,
    skipped,
  )
  writeScaffoldFile(
    resolve(targetDir, 'tests/ci/github-actions-snippet.yml'),
    ciSnippet,
    force,
    targetDir,
    created,
    skipped,
  )

  const catalogResult = generateFlowsCatalog(
    {
      projectRoot: targetDir,
      flowsDir: 'tests/flows',
      catalogPath: 'tests/FLOWS-CATALOG.md',
    },
    { projectRoot: targetDir, check: false },
  )
  const catalogRel = normalizePosix(relative(targetDir, catalogResult.catalogPath))
  if (catalogResult.changed && !created.includes(catalogRel)) {
    created.push(catalogRel)
  }

  return {
    targetDir,
    createdFiles: created,
    skippedFiles: skipped,
  }
}
