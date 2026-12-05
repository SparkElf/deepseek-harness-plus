import { defineConfig } from 'playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: ['bot-scope.spec.mjs'],
  outputDir: '../../.cache/bot-scope-web/test-results',
  globalSetup: './global-setup.mjs',
  globalTeardown: './global-teardown.mjs',
  timeout: 10 * 60_000,
  expect: { timeout: 30_000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [
    ['list'],
    ['html', { outputFolder: '../../.cache/bot-scope-web/report', open: 'never' }],
  ],
  use: {
    baseURL: process.env.DSH_BOT_SCOPE_BASE_URL ?? 'http://127.0.0.1:3085',
    locale: 'zh-CN',
    viewport: { width: 1680, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
})