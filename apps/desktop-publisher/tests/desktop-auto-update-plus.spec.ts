import { describe, expect, it } from 'vitest'
import {
  resolveDesktopAutoUpdateConfig,
  resolveDesktopAutoUpdateEnvironment,
  resolveDesktopUploadConfig,
} from '@deepseek-ai/dsh-desktop-publisher/desktop-auto-update-environment.mjs'

const PLUS_ORIGIN = 'https://desktop-updates.sparkelf.example.com'

function plusEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { DSH_DESKTOP_AUTO_UPDATE_ENV: 'plus', DOWNLOAD_PLUS_ORIGIN: PLUS_ORIGIN, ...overrides }
}

describe('desktop auto-update plus deployment', () => {
  it('resolves the plus deployment name', () => {
    expect(resolveDesktopAutoUpdateEnvironment({ DSH_DESKTOP_AUTO_UPDATE_ENV: 'plus' })).toBe('plus')
  })

  it('requires a self-hosted HTTPS origin', () => {
    expect(() => resolveDesktopAutoUpdateConfig({ DSH_DESKTOP_AUTO_UPDATE_ENV: 'plus' }, 'win32', 'x64'))
      .toThrow(/DOWNLOAD_PLUS_ORIGIN/u)
    expect(() => resolveDesktopAutoUpdateConfig(plusEnvironment({ DOWNLOAD_PLUS_ORIGIN: 'http://updates.example.com' }), 'win32', 'x64'))
      .toThrow(/HTTPS origin/u)
    expect(() => resolveDesktopAutoUpdateConfig(plusEnvironment({ DOWNLOAD_PLUS_ORIGIN: 'https://updates.example.com/path' }), 'win32', 'x64'))
      .toThrow(/HTTPS origin/u)
  })

  it.each(['https://download.deepseek.com', 'https://download-test.deepseek.com', 'https://deepseek.com', 'https://anything.deepseek.com'])(
    'rejects the official DeepSeek download host %s', (origin) => {
      expect(() => resolveDesktopAutoUpdateConfig(plusEnvironment({ DOWNLOAD_PLUS_ORIGIN: origin }), 'win32', 'x64'))
        .toThrow(/official DeepSeek download host/u)
    })

  it.each(['develop', 'nightly'] as const)('rejects the %s channel', (channel) => {
    expect(() => resolveDesktopAutoUpdateConfig(plusEnvironment({ DSH_DESKTOP_UPDATE_CHANNEL: channel }), 'win32', 'x64'))
      .toThrow(/stable channel only/u)
  })

  it.each([['darwin', 'arm64', 'mac-arm64'], ['darwin', 'x64', 'mac-x64'], ['win32', 'x64', 'win-x64']] as const)(
    'stages %s %s feeds and binaries without a release ID', (platform, arch, target) => {
      expect(resolveDesktopAutoUpdateConfig(plusEnvironment(), platform, arch)).toEqual({
        environment: 'plus',
        channel: 'stable',
        target,
        origin: PLUS_ORIGIN,
        publicUrl: `${PLUS_ORIGIN}/dsh-desk/feeds/${target}/`,
        keyPrefix: `dsh-desk/feeds/${target}`,
        binaryKeyPrefix: `dsh-desk/bin/${target}/stable`,
      })
    })

  it('has no COS upload and names the staging script instead', () => {
    expect(() => resolveDesktopUploadConfig(plusEnvironment({
      DOWNLOAD_PROD_COS_BUCKET: 'bucket', DOWNLOAD_PROD_COS_SECRET_ID: 'id', DOWNLOAD_PROD_COS_SECRET_KEY: 'key',
    }), 'win32', 'x64')).toThrow(/stage-plus-feed/u)
  })

  it('leaves the official test and production deployments unchanged', () => {
    expect(resolveDesktopAutoUpdateConfig({
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'production',
    }, 'win32', 'x64').origin).toBe('https://download.deepseek.com')
    expect(resolveDesktopAutoUpdateEnvironment({})).toBe('test')
  })
})
