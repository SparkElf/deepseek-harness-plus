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
    ['playwright-core import', "import pw from 'playwright-core'\n", 'playwright-carrier'],
    ['playwright test import', "import { test } from '@playwright/test'\n", 'playwright-carrier'],
    ['playwright require', "const { chromium } = require('playwright')\n", 'playwright-carrier'],
    ['playwright dynamic import', "const pw = await import('playwright')\n", 'playwright-carrier'],
    ['chromium launch', "const browser = await chromium.launch({ headless: true })\n", 'browser-launch'],
    ['firefox launch', "const browser = await firefox.launch()\n", 'browser-launch'],
    ['password fill literal', "await page.locator('input[type=password]').fill('secret')\n", 'password-literal-fill'],
    ['password type literal', "await page.getByLabel('密码').type('secret')\n", 'password-literal-fill'],
    ['goto token concat', "await page.goto('http://127.0.0.1:3091/?token=' + token)\n", 'token-url-goto'],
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

describe('corpus boundary', () => {
  it.each([
    ['tests/probe.mjs', true],
    ['scripts/probe.mjs', true],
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
