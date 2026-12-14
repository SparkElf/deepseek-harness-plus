import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { generateFlowsCatalog } from '../core/gen-catalog.ts'
import { formatLintResult, lintProject } from '../core/lint-engine.ts'
import type { TestKitConfig } from '../core/types.ts'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('lint-engine', () => {
  it('flags playwright imports, missing contracts, hardcoded URLs/paths, waitForTimeout, custom rules, catalog drift, and domain drift', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atk-lint-'))
    tempDirs.push(root)

    mkdirSync(join(root, 'tests/journeys'), { recursive: true })
    mkdirSync(join(root, 'tests/flows'), { recursive: true })
    mkdirSync(join(root, 'src/unmapped-feature'), { recursive: true })
    mkdirSync(join(root, 'src/auth'), { recursive: true })

    writeFileSync(
      join(root, 'tests/flows/bad.flow.ts'),
      `export async function badFlow(ui: any): Promise<void> {
  await ui.goto('http://localhost:4000/login')
  await ui.waitForTimeout(3500)
  // CUSTOM_FORBIDDEN_TOKEN
}
`,
      'utf8',
    )

    writeFileSync(
      join(root, 'tests/journeys/bad.journey.ts'),
      `import { test } from '@playwright/test'
export const badOne = defineJourney({
  id: 'auth.bad-one',
  domain: 'auth',
  title: 'Bad real-carrier journey',
  tier: 'both',
  async setup() {},
  async act(ui) {
    await ui.goto('/root/secret/file')
    await ui.waitForTimeout(5000)
  },
  async assertLive() {},
  async cleanup() {},
})

export const badTwo = defineJourney({
  id: 'auth.bad-non-mutation',
  domain: 'auth',
  title: 'Bad non-mutating journey',
  tier: 'real-carrier',
  mutatesState: false,
  async setup() {},
  async act() {},
  async assertLive() {},
  async cleanup() {},
})
`,
      'utf8',
    )

    writeFileSync(
      join(root, 'tests/impact-domains.yaml'),
      `domains:
  auth:
    paths:
      - src/auth/**
    journeys:
      - auth.bad-one
      - auth.does-not-exist
`,
      'utf8',
    )

    // Intentionally omit FLOWS-CATALOG.md to trigger freshness check too
    const config: TestKitConfig = {
      projectRoot: root,
      baseUrl: 'http://app.test',
      evidenceDir: join(root, 'evidence'),
      sourceRoots: ['src/*'],
      maxWaitForTimeoutMs: 2000,
      tiers: {},
      lintRules: [
        {
          id: 'custom-forbidden-token',
          description: 'Disallow CUSTOM_FORBIDDEN_TOKEN in flows',
          scope: 'flows',
          pattern: /CUSTOM_FORBIDDEN_TOKEN/,
        },
        {
          id: 'custom-ast-check',
          description: 'Flag test import identifier via AST hook',
          scope: 'journeys',
          check: (ctx) =>
            ctx.sourceFile.statements.length > 0 && ctx.sourceText.includes('badTwo')
              ? [{ file: ctx.relativePath, message: 'Custom AST rule hit badTwo' }]
              : [],
        },
      ],
      adapter: {
        async readBackendState<T>() { return null as T },
      },
    }

    const result = await lintProject(config)
    expect(result.passed).toBe(false)

    const ruleIds = new Set(result.violations.map((v) => v.ruleId))
    expect(ruleIds.has('forbidden-playwright-import')).toBe(true)
    expect(ruleIds.has('journey-missing-persistence-check')).toBe(true)
    expect(ruleIds.has('journey-missing-non-mutation-reason')).toBe(true)
    expect(ruleIds.has('no-hardcoded-localhost')).toBe(true)
    expect(ruleIds.has('no-hardcoded-root-path')).toBe(true)
    expect(ruleIds.has('no-excessive-wait-for-timeout')).toBe(true)
    expect(ruleIds.has('custom-forbidden-token')).toBe(true)
    expect(ruleIds.has('custom-ast-check')).toBe(true)
    expect(ruleIds.has('flows-catalog-stale')).toBe(true)
    expect(ruleIds.has('impact-unmapped-module')).toBe(true)
    expect(ruleIds.has('impact-unmapped-journey')).toBe(true)
    expect(ruleIds.has('impact-unknown-journey')).toBe(true)

    const formatted = formatLintResult(result)
    expect(formatted).toContain('FAILED')
  })

  it('rejects Playwright imports and the legacy headless tier even without disablePlaywright config (zero-exception sole carrier)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atk-lint-clean-'))
    tempDirs.push(root)

    mkdirSync(join(root, 'tests/journeys'), { recursive: true })
    mkdirSync(join(root, 'tests/flows'), { recursive: true })

    writeFileSync(
      join(root, 'tests/flows/ok.flow.ts'),
      `/** Navigate safely. */
export async function openHome(ui: any): Promise<void> {
  await ui.goto('/')
}
`,
      'utf8',
    )
    writeFileSync(
      join(root, 'tests/journeys/headless.journey.ts'),
      `import { expect } from '@playwright/test'
export const headlessOk = defineJourney({
  id: 'home.headless',
  domain: 'home',
  title: 'Headless only check',
  tier: 'headless',
  mutatesState: false,
  nonMutationReason: 'Only asserts static homepage banner in headless mode',
  async setup() {},
  async act(ui) { await ui.goto('/'); expect(true).toBe(true) },
  async assertLive() {},
  async cleanup() {},
})
`,
      'utf8',
    )
    writeFileSync(
      join(root, 'tests/impact-domains.yaml'),
      `domains:
  home:
    paths:
      - src/**
    journeys:
      - home.headless
`,
      'utf8',
    )
    generateFlowsCatalog({ projectRoot: root })

    const config: TestKitConfig = {
      projectRoot: root,
      baseUrl: 'http://app.test',
      evidenceDir: join(root, 'evidence'),
      tiers: {},
      adapter: { async readBackendState<T>() { return null as T } },
    }

    const res = await lintProject(config)
    expect(res.passed).toBe(false)
    const ruleIds = new Set(res.violations.map((v) => v.ruleId))
    expect(ruleIds.has('forbidden-playwright-import')).toBe(true)
    expect(ruleIds.has('journey-invalid-carrier-tier')).toBe(true)
  })

  it('rejects any Playwright import, legacy tiers, and disabled tier runners when disablePlaywright and enforceCarrier=ego are set', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atk-lint-ego-neg-'))
    tempDirs.push(root)

    mkdirSync(join(root, 'tests/journeys'), { recursive: true })
    mkdirSync(join(root, 'tests/flows'), { recursive: true })
    mkdirSync(join(root, 'tests/custom-adapters'), { recursive: true })

    writeFileSync(
      join(root, 'tests/flows/pw.flow.ts'),
      `import { chromium } from 'playwright'
/** Flow importing playwright. */
export async function launchPw(): Promise<void> {
  void chromium
}
`,
      'utf8',
    )

    writeFileSync(
      join(root, 'tests/custom-adapters/app.adapter.ts'),
      `import type { Page } from 'playwright-core'
export type UnusedPage = Page
`,
      'utf8',
    )

    writeFileSync(
      join(root, 'tests/test-kit.config.ts'),
      `import { test } from '@playwright/test'
export default { test }
`,
      'utf8',
    )

    writeFileSync(
      join(root, 'tests/journeys/headless.journey.ts'),
      `import { expect } from 'playwright/test'
export const headlessBad = defineJourney({
  id: 'home.headless',
  domain: 'home',
  title: 'Headless forbidden under ego enforcement',
  tier: 'headless',
  mutatesState: false,
  nonMutationReason: 'Read-only check for headless rejection',
  async setup() {},
  async act() { expect(true).toBe(true) },
  async assertLive() {},
  async cleanup() {},
})
`,
      'utf8',
    )

    writeFileSync(
      join(root, 'tests/journeys/both.journey.ts'),
      `export const bothOk = defineJourney({
  id: 'home.both',
  domain: 'home',
  title: 'Both lanes are valid under the sole ego carrier',
  tier: 'both',
  mutatesState: false,
  nonMutationReason: 'Read-only check for both lane acceptance',
  async setup() {},
  async act() {},
  async assertLive() {},
  async cleanup() {},
})
`,
      'utf8',
    )

    writeFileSync(
      join(root, 'tests/impact-domains.yaml'),
      `domains:
  home:
    paths:
      - src/**
    tiers:
      - headless
      - bogus-tier
    journeys:
      - home.headless
      - home.both
`,
      'utf8',
    )
    generateFlowsCatalog({ projectRoot: root })

    const config: TestKitConfig = {
      projectRoot: root,
      baseUrl: 'http://app.test',
      evidenceDir: join(root, 'evidence'),
      adaptersDir: 'tests/custom-adapters',
      enforceCarrier: 'ego',
      disablePlaywright: true,
      tiers: {
        unit: { command: 'pnpm', args: ['test'] },
        headless: { command: 'pnpm', args: ['exec', 'playwright', 'test'] },
      },
      adapter: { async readBackendState<T>() { return null as T } },
    }

    const res = await lintProject(config)
    expect(res.passed).toBe(false)

    const pwImportFiles = res.violations
      .filter((v) => v.ruleId === 'forbidden-playwright-import')
      .map((v) => v.file)
      .sort()
    expect(pwImportFiles).toEqual([
      'tests/custom-adapters/app.adapter.ts',
      'tests/flows/pw.flow.ts',
      'tests/journeys/headless.journey.ts',
      'tests/test-kit.config.ts',
    ])

    const ruleIds = new Set(res.violations.map((v) => v.ruleId))
    expect(ruleIds.has('journey-invalid-carrier-tier')).toBe(true)
    expect(ruleIds.has('tier-disabled-playwright')).toBe(true)
    expect(ruleIds.has('impact-disabled-tier')).toBe(true)
    expect(ruleIds.has('impact-unknown-tier')).toBe(true)

    // 'both' is a valid lane combination under the sole ego carrier: no violation for it.
    expect(res.violations.some((v) => v.file === 'tests/journeys/both.journey.ts')).toBe(false)
  })

  it('passes cleanly for ego-enforced Playwright-free projects', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atk-lint-ego-clean-'))
    tempDirs.push(root)

    mkdirSync(join(root, 'tests/journeys'), { recursive: true })
    mkdirSync(join(root, 'tests/flows'), { recursive: true })
    mkdirSync(join(root, 'tests/adapters'), { recursive: true })

    writeFileSync(
      join(root, 'tests/flows/ego.flow.ts'),
      `/** Open home safely. */
export async function openHome(ui: any): Promise<void> {
  await ui.goto('/')
}
`,
      'utf8',
    )
    writeFileSync(
      join(root, 'tests/adapters/app.adapter.ts'),
      `export const adapter = { readBackendState: async () => true }\n`,
      'utf8',
    )
    writeFileSync(
      join(root, 'tests/journeys/ego.journey.ts'),
      `export const egoOk = defineJourney({
  id: 'home.ego',
  domain: 'home',
  title: 'Ego journey smoke',
  tier: 'ci-ego',
  mutatesState: false,
  nonMutationReason: 'Read-only smoke check on ego carrier',
  async setup() {},
  async act(ui) { await ui.goto('/') },
  async assertLive() {},
  async cleanup() {},
})
`,
      'utf8',
    )
    writeFileSync(
      join(root, 'tests/impact-domains.yaml'),
      `domains:
  home:
    paths:
      - src/**
    tiers:
      - unit
      - journeys
    journeys:
      - home.ego
`,
      'utf8',
    )
    generateFlowsCatalog({ projectRoot: root })

    const config: TestKitConfig = {
      projectRoot: root,
      baseUrl: 'http://app.test',
      evidenceDir: join(root, 'evidence'),
      enforceCarrier: 'ego',
      disablePlaywright: true,
      tiers: {
        unit: { command: 'pnpm', args: ['test'] },
        journeys: { command: 'node', args: ['tests/journeys/run-ego.mjs'], carrier: 'ego' },
      },
      adapter: { async readBackendState<T>() { return null as T } },
    }

    const res = await lintProject(config)
    expect(res.violations).toEqual([])
    expect(res.passed).toBe(true)
  })
})