import { defineConfig } from 'playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: ['bot-self-profile.spec.mjs'],
  outputDir: '../../.cache/bot-self-profile-web/test-results',
  globalSetup: './global-setup.mjs',
  globalTeardown: './global-teardown.mjs',
  timeout: 12 * 60_000,
  expect: { timeout: 30_000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [
    ['list'],
    ['html', { outputFolder: '../../.cache/bot-self-profile-web/report', open: 'never' }],
  ],
  use: {
    baseURL: process.env.DSH_BOT_SELF_PROFILE_BASE_URL ?? 'http://127.0.0.1:3087',
    actionTimeout: 30_000,
    // User constraint: never download or launch the bundled chromium; the
    // system Chrome channel is the only browser this suite drives.
    channel: 'chrome',
    locale: 'zh-CN',
    viewport: { width: 1680, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
})
