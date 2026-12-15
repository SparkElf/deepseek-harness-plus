import { existsSync, globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createEgoSession } from '../core/carrier-session.ts'
import { defineJourney, JourneyContractError, JourneyExecutionError, runJourney } from '../core/journey.ts'
import { inspectTypeScriptFile } from '../core/journey-scanner.ts'
import type { EgoPageLike, TestKitConfig, UiFlowSession } from '../core/types.ts'

const KIT_ROOT = resolve(import.meta.dirname, '..')

const FORBIDDEN_BRAND_PATTERNS: readonly { name: string; regex: RegExp }[] = [
  { name: 'dsh', regex: /\bdsh\b/i },
  { name: 'cordis', regex: /\bcordis\b/i },
  { name: 'ego-browser', regex: /ego-browser/i },
  { name: ':3080', regex: /:3080\b/ },
  { name: ':3091', regex: /:3091\b/ },
  { name: '/root/.dsh', regex: /\/root\/\.dsh/i },
]

describe('portability and runtime boundary guards', () => {
  it('contains zero project-specific literals across core/** and skills/test-governance.generic.md', () => {
    const coreFiles = globSync('core/**/*.ts', { cwd: KIT_ROOT }).map((rel) => ({
      rel,
      abs: resolve(KIT_ROOT, rel),
    }))
    const files = [
      ...coreFiles,
      {
        rel: 'skills/test-governance.generic.md',
        abs: resolve(KIT_ROOT, 'skills/test-governance.generic.md'),
      },
    ]

    expect(coreFiles.length).toBeGreaterThanOrEqual(10)

    const violations: string[] = []
    for (const file of files) {
      const content = readFileSync(file.abs, 'utf8')
      for (const pattern of FORBIDDEN_BRAND_PATTERNS) {
        if (pattern.regex.test(content)) {
          violations.push(`${file.rel} matched forbidden literal '${pattern.name}'`)
        }
      }
    }

    expect(violations).toEqual([])
  })

  it('contains zero Playwright imports or runner exports across core/**, bin/**, and package.json', () => {
    const coreFiles = globSync('core/**/*.ts', { cwd: KIT_ROOT }).sort()
    const binFiles = globSync('bin/**/*.{mjs,js,ts}', { cwd: KIT_ROOT }).sort()
    const playwrightImportRe =
      /(?:from|import|require)\s*\(?\s*['"](?:@playwright\/test|@playwright\/[^'"]+|playwright(?:\/[^'"]*)?|playwright-core(?:\/[^'"]*)?)['"]/

    expect(existsSync(resolve(KIT_ROOT, 'core/playwright-runner.ts'))).toBe(false)

    for (const rel of coreFiles) {
      const abs = resolve(KIT_ROOT, rel)
      const content = readFileSync(abs, 'utf8')
      expect(content, `${rel} must not import Playwright`).not.toMatch(playwrightImportRe)
      expect(content, `${rel} must not reference createPlaywrightSession`).not.toContain('createPlaywrightSession')
      expect(content, `${rel} must not reference createBrowserSession`).not.toContain('createBrowserSession')

      const scanned = inspectTypeScriptFile(abs, KIT_ROOT)
      const pwSpecifiers = scanned.imports.filter((imp) =>
        /^(?:@playwright\/.*|playwright(?:\/.*)?|playwright-core(?:\/.*)?)$/.test(imp.specifier),
      )
      expect(pwSpecifiers, `${rel} AST imports must exclude Playwright`).toEqual([])
    }

    for (const rel of binFiles) {
      const content = readFileSync(resolve(KIT_ROOT, rel), 'utf8')
      expect(content, `${rel} must not import Playwright`).not.toMatch(playwrightImportRe)
    }

    const indexContent = readFileSync(resolve(KIT_ROOT, 'core/index.ts'), 'utf8')
    expect(indexContent).not.toContain('playwright-runner')

    const pkgJson = JSON.parse(readFileSync(resolve(KIT_ROOT, 'package.json'), 'utf8')) as {
      exports?: Record<string, string | { types?: string; default?: string }>
      files?: string[]
      private?: boolean
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    expect(pkgJson.exports?.['./playwright']).toBeUndefined()
    expect(pkgJson.exports?.['.']).toEqual({
      types: './dist/core/index.d.ts',
      default: './dist/core/index.js',
    })
    expect(pkgJson.exports?.['./core']).toEqual({
      types: './dist/core/index.d.ts',
      default: './dist/core/index.js',
    })
    expect(pkgJson.exports?.['./cli']).toEqual({
      types: './dist/core/cli.d.ts',
      default: './dist/core/cli.js',
    })
    expect(pkgJson.private).not.toBe(true)
    expect(pkgJson.files).toEqual(expect.arrayContaining(['bin/**', 'dist/**', 'skills/**', 'templates/**']))
    for (const deps of [pkgJson.dependencies ?? {}, pkgJson.devDependencies ?? {}]) {
      for (const name of Object.keys(deps)) {
        expect(name, 'package.json must not depend on Playwright').not.toMatch(/playwright/i)
      }
    }
  })

  it('enforces the single ego carrier: legacy headless tier fails at definition, non-ego session fails at setup', async () => {
    const config: TestKitConfig = {
      baseUrl: 'http://example.test',
      evidenceDir: '/tmp/agent-test-kit-ego-runner-test',
      enforceCarrier: 'ego',
      disablePlaywright: true,
      tiers: {},
      adapter: {
        async readBackendState<T>(_query: string): Promise<T> {
          return { persisted: true } as T
        },
      },
    }

    const egoJourney = defineJourney({
      id: 'auth.ego-smoke',
      domain: 'auth',
      title: 'Ego carrier smoke',
      tier: 'ci-ego',
      async setup() {},
      async act(ui) {
        await ui.goto('/dashboard')
      },
      async assertLive(ctx) {
        const backend = await ctx.readBackendState<{ persisted: boolean }>('check')
        expect(backend.persisted).toBe(true)
      },
      persistenceCheck: {
        mode: 'reload',
        async assertAfterRecovery(ctx) {
          const url = await ctx.ui.url()
          expect(url).toContain('/dashboard')
        },
      },
      async cleanup() {},
    })

    expect(() =>
      defineJourney({
        id: 'auth.headless-only',
        domain: 'auth',
        title: 'Headless only journey',
        tier: 'headless' as never,
        mutatesState: false,
        nonMutationReason: 'Only asserts static headless banner',
        async setup() {},
        async act() {},
        async assertLive() {},
        async cleanup() {},
      }),
    ).toThrowError(JourneyContractError)

    let currentUrl = 'http://example.test/'
    const egoPage: EgoPageLike = {
      url: () => currentUrl,
      goto: async (u: string) => { currentUrl = u },
      reload: async () => {},
      evaluate: async () => undefined as never,
      screenshot: async () => Buffer.from(''),
    }

    const egoSession = createEgoSession(egoPage, { baseUrl: 'http://example.test' })
    const res = await runJourney(egoJourney, { ui: egoSession, config })
    expect(res.passed).toBe(true)

    const nonEgoSession = { ...egoSession, carrier: 'playwright' } as unknown as UiFlowSession
    await expect(runJourney(egoJourney, { ui: nonEgoSession, config })).rejects.toThrowError(
      JourneyExecutionError,
    )
  })

  it('keeps the execution path free of bare package imports (ego loads WSL files over UNC where pnpm symlinks do not resolve)', () => {
    const executionModules = [
      'core/types.ts',
      'core/journey.ts',
      'core/carrier-session.ts',
      'core/ego-runtime-capture.ts',
    ]
    for (const rel of executionModules) {
      const scanned = inspectTypeScriptFile(resolve(KIT_ROOT, rel), KIT_ROOT)
      const bare = scanned.imports.filter((imp) => !imp.typeOnly && !imp.specifier.startsWith('.') && !imp.specifier.startsWith('node:'))
      expect(bare, `${rel} execution module must import only relative modules and node builtins`).toEqual([])
    }
  })
})
