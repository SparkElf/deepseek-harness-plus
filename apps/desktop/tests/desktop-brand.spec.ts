import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyBrandInstallerStrings, resolveDesktopBrand } from '../scripts/desktop-brand.mjs'
import { createElectronBuilderConfig } from '../scripts/electron-builder-config.mjs'
import { readInstallerLocales } from '../scripts/installer-locales.mjs'

const PLUS_ORIGIN = 'https://desktop-updates.sparkelf.example.com'

function plusMacEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    DSH_DESKTOP_APP_ID: 'com.sparkelf.dsh-plus',
    DSH_DESKTOP_BRAND: 'plus',
    DSH_DESKTOP_AUTO_UPDATE_ENV: 'plus',
    DOWNLOAD_PLUS_ORIGIN: PLUS_ORIGIN,
    DSH_DESKTOP_MACOS_SIGNING_IDENTITY: 'SparkElf (TEAMID1234)',
    DSH_DESKTOP_MACOS_TEAM_ID: 'TEAMID1234',
    APPLE_KEYCHAIN_PROFILE: 'plus-test',
    ...overrides,
  }
}

describe('desktop brand preset', () => {
  it('keeps official branding when unselected and rejects unknown presets', () => {
    expect(resolveDesktopBrand({})).toBeUndefined()
    expect(resolveDesktopBrand({ DSH_DESKTOP_BRAND: '' })).toBeUndefined()
    expect(() => resolveDesktopBrand({ DSH_DESKTOP_BRAND: 'other' }))
      .toThrow(/unknown preset .*shipped presets: plus, wanxiang/u)
  })

  it('loads the plus preset with absolute asset paths', () => {
    const brand = resolveDesktopBrand({ DSH_DESKTOP_BRAND: 'plus' })
    expect(brand).toMatchObject({ id: 'plus', productName: 'DSH Plus', artifactPrefix: 'dsh-plus', protocolName: 'DSH Plus' })
    expect(brand?.icons.windows.endsWith(join('branding', 'plus', 'icons', 'icon-windows.png'))).toBe(true)
    expect(brand?.installerAssets.brand.endsWith(join('branding', 'plus', 'installer-assets', 'brand.png'))).toBe(true)
    expect(brand?.welcomeBrand.endsWith(join('branding', 'plus', 'src', 'welcome-brand.svg'))).toBe(true)
    expect(Object.keys(brand?.installerStrings ?? {})).toHaveLength(8)
  })

  it('loads the wanxiang preset with its own name, assets, and installer copy', () => {
    const brand = resolveDesktopBrand({ DSH_DESKTOP_BRAND: 'wanxiang' })
    expect(brand).toMatchObject({
      id: 'wanxiang',
      productName: '万相',
      artifactPrefix: 'wanxiang',
      protocolName: '万相',
    })
    expect(brand?.icons.windows.endsWith(join('branding', 'wanxiang', 'icons', 'icon-windows.png'))).toBe(true)
    expect(brand?.icons.macos.endsWith(join('branding', 'wanxiang', 'icons', 'icon-macos.png'))).toBe(true)
    expect(brand?.icons.icon.endsWith(join('branding', 'wanxiang', 'icons', 'icon.png'))).toBe(true)
    expect(brand?.icons.trayWindows.endsWith(join('branding', 'wanxiang', 'icons', 'tray-windows.ico'))).toBe(true)
    for (const path of [...Object.values(brand!.icons), ...Object.values(brand!.installerAssets), brand!.welcomeBrand]) {
      expect(existsSync(path)).toBe(true)
    }
    expect(Object.keys(brand?.installerStrings ?? {})).toHaveLength(8)
    const branded = applyBrandInstallerStrings(readInstallerLocales(), brand)
    for (const locale of branded) {
      expect(locale.strings.INSTALLER_RUNNING).toContain('万相')
      expect(locale.strings.INSTALLER_RUNNING).not.toContain('DSH Plus')
    }
  })

  it('fails loud on a missing asset or malformed manifest', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-brand-test-'))
    const directory = join(root, 'branding', 'plus')
    mkdirSync(directory, { recursive: true })
    expect(() => resolveDesktopBrand({ DSH_DESKTOP_BRAND: 'plus' }, root)).toThrow(/brand\.json/u)
    const manifest = JSON.parse(readFileSync(new URL('../branding/plus/brand.json', import.meta.url), 'utf8')) as Record<string, unknown>
    writeFileSync(join(directory, 'brand.json'), JSON.stringify(manifest))
    expect(() => resolveDesktopBrand({ DSH_DESKTOP_BRAND: 'plus' }, root)).toThrow(/readable file/u)
    writeFileSync(join(directory, 'brand.json'), JSON.stringify({ ...manifest, artifactPrefix: 'Bad_Prefix' }))
    expect(() => resolveDesktopBrand({ DSH_DESKTOP_BRAND: 'plus' }, root)).toThrow(/artifactPrefix/u)
  })

  it('merges installer copy over the official locales and rejects unknown keys', () => {
    const locales = readInstallerLocales()
    const brand = resolveDesktopBrand({ DSH_DESKTOP_BRAND: 'plus' })
    const branded = applyBrandInstallerStrings(locales, brand)
    const english = branded.find(locale => locale.id === 'en_US')
    expect(english?.strings.INSTALLER_RUNNING).toContain('DSH Plus')
    expect(english?.strings.INSTALLER_RUNNING).not.toContain('DeepSeek Harness')
    expect(applyBrandInstallerStrings(locales, undefined)).toEqual(locales)
    expect(() => applyBrandInstallerStrings(locales, {
      ...brand!, installerStrings: { en_US: { INSTALLER_UNKNOWN: 'text' } },
    })).toThrow(/unknown installer string/u)
    expect(() => applyBrandInstallerStrings(locales, {
      ...brand!, installerStrings: { xx_YY: { INSTALLER_RUNNING: 'text' } },
    })).toThrow(/unknown installer locale/u)
  })
})

describe('branded electron-builder configuration', () => {
  it('brands a signed macOS wanxiang build with its product name and artwork', () => {
    const config = createElectronBuilderConfig({
      ...plusMacEnvironment(),
      DSH_DESKTOP_BRAND: 'wanxiang',
      DSH_DESKTOP_APP_ID: 'com.sparkelf.wanxiang',
    }, 'darwin', 'arm64')
    expect(config.productName).toBe('万相')
    expect(config.protocols).toEqual([{ name: '万相', schemes: ['dsh'] }])
    expect(config.artifactName.startsWith('wanxiang-${version}')).toBe(true)
    expect(config.extraMetadata.dshDesktopBrand).toBe('万相')
    expect(config.mac.icon.endsWith(join('branding', 'wanxiang', 'icons', 'icon-macos.png'))).toBe(true)
    expect(config.mac.extendInfo.NSMicrophoneUsageDescription).toContain('万相')
    expect(config.files).toContainEqual({
      from: expect.stringContaining(join('branding', 'wanxiang', 'src', 'welcome-brand.svg')),
      to: 'renderer/assets/welcome-brand.svg',
    })
  })

  it('brands the signed macOS plus release and its self-hosted feed', () => {
    const config = createElectronBuilderConfig(plusMacEnvironment(), 'darwin', 'arm64')
    expect(config.productName).toBe('DSH Plus')
    expect(config.protocols).toEqual([{ name: 'DSH Plus', schemes: ['dsh'] }])
    expect(config.artifactName.startsWith('dsh-plus-${version}')).toBe(true)
    expect(config.extraMetadata.dshDesktopBrand).toBe('DSH Plus')
    expect(config.publish).toEqual([{ provider: 'generic', url: `${PLUS_ORIGIN}/dsh-desk/feeds/mac-arm64/`, channel: 'stable' }])
    expect(config.mac.icon.endsWith(join('branding', 'plus', 'icons', 'icon-macos.png'))).toBe(true)
    expect(config.mac.extendInfo.NSMicrophoneUsageDescription).toContain('DSH Plus')
    expect(config.files).toContainEqual({ from: expect.stringContaining(join('branding', 'plus', 'src', 'welcome-brand.svg')), to: 'renderer/assets/welcome-brand.svg' })
  })

  it('omits the mandatory policy when the plus origin is unset and embeds it when configured', () => {
    const disabled = createElectronBuilderConfig(plusMacEnvironment(), 'darwin', 'arm64')
    expect(disabled.extraMetadata).not.toHaveProperty('dshMandatoryUpdatePolicy')
    const enabled = createElectronBuilderConfig(plusMacEnvironment({
      DSH_DESKTOP_MANDATORY_UPDATE_PLUS_ORIGIN: 'https://policy.sparkelf.example.com',
    }), 'darwin', 'arm64')
    expect(enabled.extraMetadata.dshMandatoryUpdatePolicy).toMatchObject({
      origin: 'https://policy.sparkelf.example.com', authentication: 'anonymous',
    })
  })

  it('brands the unsigned Windows dev build without a feed', () => {
    const config = createElectronBuilderConfig({
      DSH_DESKTOP_APP_ID: 'com.sparkelf.dsh-plus',
      DSH_DESKTOP_BRAND: 'plus',
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'plus',
      DSH_DESKTOP_UNSIGNED: '1',
      DSH_DESKTOP_UPDATE_CHANNEL: 'develop',
    }, 'win32', 'x64')
    expect(config.productName).toBe('DSH Plus')
    expect(config.artifactName).toBe('dsh-plus-${version}-${os}-${arch}-unsigned.${ext}')
    expect(config.publish).toBeNull()
    expect(config.extraMetadata.dshDesktopUpdateChannel).toBe('develop')
    expect(config.win.icon.endsWith(join('branding', 'plus', 'icons', 'icon-windows.png'))).toBe(true)
    expect(config.extraResources).toContainEqual({ from: expect.stringContaining(join('branding', 'plus', 'icons', 'tray-windows.ico')), to: 'tray.ico' })
  })

  it('bakes the installer builder Wanxiang URL into the packaged manifest', () => {
    const config = createElectronBuilderConfig(plusMacEnvironment({
      DSH_DESKTOP_WANXIANG_URL: 'https://wanxiang.example.com/',
      DSH_DESKTOP_WANXIANG_WEB_URL: 'https://portal.example.com',
    }), 'darwin', 'arm64')
    expect(config.extraMetadata.dshDesktopWanxiang).toEqual({
      baseUrl: 'https://wanxiang.example.com', webBaseUrl: 'https://portal.example.com',
    })
    const single = createElectronBuilderConfig(plusMacEnvironment({
      DSH_DESKTOP_WANXIANG_URL: 'https://wanxiang.example.com',
    }), 'darwin', 'arm64')
    expect(single.extraMetadata.dshDesktopWanxiang).toEqual({
      baseUrl: 'https://wanxiang.example.com', webBaseUrl: 'https://wanxiang.example.com',
    })
    expect(() => createElectronBuilderConfig(plusMacEnvironment({
      DSH_DESKTOP_WANXIANG_URL: 'https://wanxiang.example.com/path',
    }), 'darwin', 'arm64')).toThrow(/DSH_DESKTOP_WANXIANG_URL/u)
    expect(createElectronBuilderConfig(plusMacEnvironment(), 'darwin', 'arm64').extraMetadata)
      .not.toHaveProperty('dshDesktopWanxiang')
  })

  it('supports a skip-configuration team build without a Wanxiang URL', () => {
    const config = createElectronBuilderConfig(plusMacEnvironment({
      DSH_DESKTOP_EDITION: 'team',
      DSH_DESKTOP_WANXIANG_URL: '',
    }), 'darwin', 'arm64')
    expect(config.extraMetadata.dshDesktopEdition).toBe('team')
    expect(config.extraMetadata).not.toHaveProperty('dshDesktopWanxiang')
    expect(() => createElectronBuilderConfig(plusMacEnvironment({ DSH_DESKTOP_EDITION: 'other' }), 'darwin', 'arm64'))
      .toThrow(/DSH_DESKTOP_EDITION/u)
  })

  it('keeps official identity and artifacts when no brand is selected', () => {
    const config = createElectronBuilderConfig({
      DSH_DESKTOP_APP_ID: 'com.deepseek.harness',
      DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN: 'https://policy.example.com',
      DSH_DESKTOP_MANDATORY_UPDATE_CONFIG: JSON.stringify({ allowedAuthOrigins: ['https://login.example.com'] }),
      DSH_DESKTOP_UNSIGNED: '1',
    }, 'win32', 'x64')
    expect(config.productName).toBe('DeepSeek Harness')
    expect(config.artifactName.startsWith('deepseek-harness-${version}')).toBe(true)
    expect(config.extraMetadata).not.toHaveProperty('dshDesktopBrand')
  })
})
