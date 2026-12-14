import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createInventoryRepo, gitFixture as git, removeInventoryRepos, writeFixture as write } from './baseline-inventory.fixture.ts'
import { countAdHocAcceptance, findAdHocAcceptance, isKitUsageCorpus, scanAdHocAcceptance, verifyVerifyKitUsage } from './verify-verify-kit-usage.ts'

const baselinePath = 'scripts/verify-kit-usage.baseline.json'

afterEach(removeInventoryRepos)

function fixture(): string {
  const root = createInventoryRepo(baselinePath, 'export {}\n')
  write(root, 'tests/seed.mjs', 'export {}\n')
  git(root, 'add', '.')
  return root
}

function recordBaseline(root: string): void {
  write(root, baselinePath, `${JSON.stringify(countAdHocAcceptance(scanAdHocAcceptance(root)), null, 2)}\n`)
}

describe('ad-hoc acceptance syntax', () => {
  it.each([
    ['playwright import', "import { chromium } from 'playwright'\n", 'playwright-carrier'],
    ['playwright/test import', "import { test } from 'playwright/test'\n", 'playwright-carrier'],
    ['playwright-core import', "import pw from 'playwright-core'\n", 'playwright-carrier'],
    ['playwright test import', "import { test } from '@playwright/test'\n", 'playwright-carrier'],
    ['playwright require', "const { chromium } = require('playwright')\n", 'playwright-carrier'],
    ['playwright dynamic import', "const pw = await import('playwright')\n", 'playwright-carrier'],
    ['playwright re-export', "export { test } from '@playwright/test'\n", 'playwright-carrier'],
    ['chromium launch', "const browser = await chromium.launch({ headless: true })\n", 'browser-launch'],
    ['firefox launch', "const browser = await firefox.launch()\n", 'browser-launch'],
    ['password fill literal', "await page.locator('input[type=password]').fill('secret')\n", 'password-literal-fill'],
    ['password type literal', "await page.getByLabel('密码').type('secret')\n", 'password-literal-fill'],
    ['goto token concat', "await page.goto('http://127.0.0.1/?token=' + token)\n", 'token-url-goto'],
    ['goto token template', 'await page.goto(`http://host/?token=${token}`)\n', 'token-url-goto'],
  ])('detects %s', (_name, text, form) => {
    const findings = findAdHocAcceptance('tests/probe.mjs', text)
    expect(findings.length).toBeGreaterThan(0)
    expect(findings[0]?.form).toBe(form)
  })

  it.each([
    ['kit global usage', "const { test } = globalThis.__VERIFY_KIT__\ntest('x', async ({ page }) => { await page.goto('http://host/') })\n"],
    ['fill variable', "await page.locator('input[type=password]').fill(password)\n"],
    ['goto without token', "await page.goto('http://host/path')\n"],
    ['non-password fill', "await page.locator('input[type=text]').fill('admin')\n"],
    ['commented carrier', "// import { chromium } from 'playwright'\n"],
    ['string mention', "const note = 'playwright is retired'\n"],
    ['empty fill literal', "await page.locator('input[type=password]').fill('')\n"],
  ])('ignores %s', (_name, text) => {
    expect(findAdHocAcceptance('tests/probe.mjs', text)).toEqual([])
  })

  it('fingerprints survive formatting changes', () => {
    const a = findAdHocAcceptance('tests/probe.mjs', "import { chromium } from 'playwright'\n")
    const b = findAdHocAcceptance('tests/probe.mjs', "import {chromium} from 'playwright' // carrier\n")
    expect(a[0]?.fingerprint).toBeDefined()
    expect(a[0]?.fingerprint).toBe(b[0]?.fingerprint)
  })
})

describe('unified test-kit and literal governance', () => {
  it.each([
    'tests/run-auth.mjs',
    'tests/auth-3091-verify.mjs',
    'tests/plaza-3080-verify.mjs',
    'tests/deploy-plaza.sh',
  ])('rejects throwaway root acceptance script %s', (file) => {
    const findings = findAdHocAcceptance(file, 'export {}\n')
    expect(findings.map(finding => finding.form)).toContain('throwaway-root-script')
  })

  it('scans tests/*.sh even though baseline-inventory skips shell extensions', () => {
    const root = fixture()
    write(root, 'tests/deploy-plaza.sh', '#!/usr/bin/env bash\necho hi\n')
    expect(() => verifyVerifyKitUsage(root)).toThrow('tests/deploy-plaza.sh:1 (throwaway-root-script')
  })

  it.each([
    ['tests/flows/auth.flow.ts', "const repo = '/root/projects/dsh'\n", 'hardcoded-repo-path'],
    ['tests/journeys/auth.journey.ts', 'const root = `/root/projects/${name}`\n', 'hardcoded-repo-path'],
    ['tests/probe.mjs', "const file = 'file://wsl.localhost/Ubuntu-24.04/root/projects/dsh/x.mjs'\n", 'hardcoded-repo-path'],
    ['tests/flows/auth.flow.ts', "await session.goto('http://127.0.0.1:3080/login')\n", 'hardcoded-carrier-port'],
    ['tests/journeys/auth.journey.ts', 'const url = `http://localhost:3091/${path}`\n', 'hardcoded-carrier-port'],
    ['tests/journeys/journeys.spec.ts', 'const url = `${host}:3000/api`\n', 'hardcoded-carrier-port'],
    ['tests/probe.mjs', "const url = 'http://127.0.0.1:19999'\n", 'hardcoded-carrier-port'],
  ])('rejects hardcoded path or carrier port in %s', (file, text, form) => {
    const findings = findAdHocAcceptance(file, text)
    expect(findings.map(finding => finding.form)).toContain(form)
  })

  it('allows parameterized URLs, non-carrier ports, and adapter/config defaults', () => {
    expect(findAdHocAcceptance('tests/flows/auth.flow.ts', 'export const url = `${baseUrl}/login`\n')).toEqual([])
    expect(findAdHocAcceptance('tests/flows/auth.flow.ts', "const timeout = 'timeout: 3000ms'\n")).toEqual([])
    expect(findAdHocAcceptance('tests/flows/auth.flow.ts', "const big = 'http://host:30800'\n")).toEqual([])
    expect(findAdHocAcceptance('tests/adapters/dsh.adapter.ts', "export const defaultUrl = 'http://127.0.0.1:3091'\n")).toEqual([])
    expect(findAdHocAcceptance('tests/test-kit.config.ts', "export const baseUrl = 'http://127.0.0.1:3080'\n")).toEqual([])
  })

  it.each([
    ['tests/flows/auth.flow.ts (playwright)', 'tests/flows/auth.flow.ts', "import { chromium } from 'playwright'\n"],
    ['tests/flows/auth.flow.ts (@playwright/test)', 'tests/flows/auth.flow.ts', "import { test } from '@playwright/test'\n"],
    ['tests/flows/auth.flow.ts (playwright-core)', 'tests/flows/auth.flow.ts', "import pw from 'playwright-core'\n"],
    ['tests/flows/auth.flow.ts (playwright/test)', 'tests/flows/auth.flow.ts', "import { test } from 'playwright/test'\n"],
    ['tests/adapters/dsh.adapter.ts (playwright)', 'tests/adapters/dsh.adapter.ts', "import { chromium } from 'playwright'\n"],
    ['tests/adapters/dsh.adapter.ts (type-only)', 'tests/adapters/dsh.adapter.ts', "import type { Page } from 'playwright-core'\n"],
    ['tests/journeys/auth.journey.ts (@playwright/test)', 'tests/journeys/auth.journey.ts', "import { test } from '@playwright/test'\n"],
    ['tests/journeys/journeys.spec.ts (@playwright/test)', 'tests/journeys/journeys.spec.ts', "import { test, expect } from '@playwright/test'\n"],
    ['tests/journeys/run-ego-journey.mjs (playwright/test)', 'tests/journeys/run-ego-journey.mjs', "import { test } from 'playwright/test'\n"],
    ['tests/test-kit.config.ts (@playwright/test)', 'tests/test-kit.config.ts', "import { test } from '@playwright/test'\n"],
    ['scripts/custom-acceptance.ts (playwright/test)', 'scripts/custom-acceptance.ts', "import { test } from 'playwright/test'\n"],
    ['scripts/custom-acceptance.ts (re-export)', 'scripts/custom-acceptance.ts', "export { expect } from '@playwright/test'\n"],
    ['tools/agent-test-kit/core/playwright-runner.ts (@playwright/test)', 'tools/agent-test-kit/core/playwright-runner.ts', "import { test } from '@playwright/test'\n"],
    ['tools/agent-test-kit/core/carrier-session.ts (type-only playwright)', 'tools/agent-test-kit/core/carrier-session.ts', "import type { Page } from 'playwright'\n"],
    ['tools/agent-test-kit/core/carrier-session.ts (type-only playwright-core)', 'tools/agent-test-kit/core/carrier-session.ts', "import type { Page } from 'playwright-core'\n"],
    ['tools/agent-test-kit/core/define-journey.ts (@playwright/test)', 'tools/agent-test-kit/core/define-journey.ts', "import { test } from '@playwright/test'\n"],
    ['tools/agent-test-kit/core/define-journey.ts (type-only)', 'tools/agent-test-kit/core/define-journey.ts', "import type { TestType } from '@playwright/test'\n"],
    ['tools/agent-test-kit/core/ego-runner.ts (require)', 'tools/agent-test-kit/core/ego-runner.ts', "const pw = require('playwright')\n"],
    ['tools/agent-test-kit/core/ego-runner.ts (dynamic import)', 'tools/agent-test-kit/core/ego-runner.ts', "const pw = await import('playwright/test')\n"],
  ])('rejects playwright import everywhere in governed corpus: %s', (_label, file, text) => {
    const findings = findAdHocAcceptance(file, text)
    expect(findings.map(finding => finding.form)).toContain('playwright-carrier')
  })
})

describe('corpus boundary', () => {
  it.each([
    ['tests/probe.mjs', true],
    ['scripts/probe.mjs', true],
    ['tools/agent-test-kit/core/define-journey.ts', true],
    ['tools/agent-test-kit/core/playwright-runner.ts', true],
    ['tests/adapters/dsh.adapter.ts', true],
    ['tests/flows/auth.flow.ts', true],
    ['tests/journeys/journeys.spec.ts', true],
    ['tests/test-kit.config.ts', true],
    ['scripts/deploy/verify-kit/ego-login.mjs', false],
    ['scripts/verify-verify-kit-usage.ts', false],
    ['scripts/verify-verify-kit-usage.spec.ts', false],
    ['tests/plus-web/plus-web.spec.mjs', false],
    ['tests/bot-scope-web/suite.spec.mjs', false],
    ['tests/bot-self-profile-web/suite.spec.mjs', false],
    ['packages/core/agent/src/index.ts', false],
  ])('admits %s = %s', (file, admitted) => {
    expect(isKitUsageCorpus(file)).toBe(admitted)
  })

  it('excluded directories are not scanned', () => {
    const root = fixture()
    write(root, 'scripts/deploy/verify-kit/probe.mjs', "import { chromium } from 'playwright'\n")
    write(root, 'tests/plus-web/probe.mjs', "import { chromium } from 'playwright'\n")
    write(root, 'tests/bot-scope-web/probe.mjs', "import { chromium } from 'playwright'\n")
    write(root, 'tests/bot-self-profile-web/probe.mjs', "import { chromium } from 'playwright'\n")
    expect(scanAdHocAcceptance(root)).toEqual([])
  })

  it('refuses a corpus without tests/', () => {
    const root = createInventoryRepo(baselinePath, 'export {}\n')
    expect(() => scanAdHocAcceptance(root)).toThrow('omitted tests/')
  })
})

describe('inventory enforcement', () => {
  it('passes with the recorded legacy inventory and rejects new findings', () => {
    const root = fixture()
    write(root, 'tests/legacy.mjs', "import { chromium } from 'playwright'\n")
    recordBaseline(root)
    expect(verifyVerifyKitUsage(root)).toBe(1)
    write(root, 'tests/new.mjs', "await page.goto('http://host/?token=' + t)\n")
    expect(() => verifyVerifyKitUsage(root)).toThrow('new ad-hoc acceptance code is forbidden')
  })

  it('prunes retired allowances only after a clean scan', () => {
    const root = fixture()
    write(root, 'tests/legacy.mjs', "import { chromium } from 'playwright'\n")
    recordBaseline(root)
    write(root, 'tests/legacy.mjs', 'export {}\n')
    expect(() => verifyVerifyKitUsage(root)).toThrow()
    expect(verifyVerifyKitUsage(root, true)).toBe(0)
    expect(JSON.parse(readFileSync(join(root, baselinePath), 'utf8'))).toEqual({})
  })
})
