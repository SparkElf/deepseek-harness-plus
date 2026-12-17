/** Resolve the packaging brand preset that replaces official product identity and artwork. */

import { readFileSync, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url))

/** Environment variable that selects a shipped brand preset; absent keeps official branding. */
export const DESKTOP_BRAND_ENV = 'DSH_DESKTOP_BRAND'

/** Official product name the runtime dictionaries and default packaging identity carry. */
export const OFFICIAL_PRODUCT_NAME = 'DeepSeek Harness'

const ARTIFACT_PREFIX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u

/** Shipped brand presets under `branding/` selectable through {@link DESKTOP_BRAND_ENV}. */
const SHIPPED_BRAND_PRESETS = ['plus', 'wanxiang']

function text(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`desktop brand: ${field} must be nonempty text`)
  }
  return value
}

function asset(directory, value, field) {
  const relative = text(value, field)
  if (isAbsolute(relative) || relative.split(/[\\/]/u).includes('..')) {
    throw new Error(`desktop brand: ${field} must stay inside the brand directory`)
  }
  const path = join(directory, relative)
  try {
    if (!statSync(path).isFile()) throw new Error('not a file')
  }
  catch {
    throw new Error(`desktop brand: ${field} must identify a readable file (${path})`)
  }
  return path
}

function assetGroup(directory, value, fields, field) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`desktop brand: ${field} must be an object`)
  }
  const group = {}
  for (const name of fields) {
    group[name] = asset(directory, value[name], `${field}.${name}`)
  }
  return group
}

/**
 * Load and validate one shipped brand preset, or keep official branding when unselected.
 * @param {NodeJS.ProcessEnv} env - Packaging environment naming the preset.
 * @param {string} appRoot - Desktop application directory holding `branding/`.
 * @returns {object | undefined} Validated brand with absolute asset paths, or undefined for official branding.
 */
export function resolveDesktopBrand(env, appRoot = APP_ROOT) {
  const selected = env[DESKTOP_BRAND_ENV]?.trim()
  if (selected === undefined || selected === '') return undefined
  if (!SHIPPED_BRAND_PRESETS.includes(selected)) {
    throw new Error(`desktop brand: unknown preset ${JSON.stringify(selected)}; shipped presets: ${SHIPPED_BRAND_PRESETS.join(', ')}`)
  }
  const directory = join(appRoot, 'branding', selected)
  let manifest
  try {
    manifest = JSON.parse(readFileSync(join(directory, 'brand.json'), 'utf8'))
  }
  catch (error) {
    throw new Error(`desktop brand: cannot read branding/${selected}/brand.json: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    throw new Error('desktop brand: brand.json must be an object')
  }
  if (manifest.id !== selected) throw new Error(`desktop brand: brand.json id must be ${JSON.stringify(selected)}`)
  const productName = text(manifest.productName, 'productName')
  const artifactPrefix = text(manifest.artifactPrefix, 'artifactPrefix')
  if (!ARTIFACT_PREFIX.test(artifactPrefix)) {
    throw new Error('desktop brand: artifactPrefix must be lowercase letters, digits, and single hyphens')
  }
  const installerStrings = manifest.installerStrings
  if (typeof installerStrings !== 'object' || installerStrings === null || Array.isArray(installerStrings)) {
    throw new Error('desktop brand: installerStrings must be an object keyed by installer locale')
  }
  for (const [locale, overrides] of Object.entries(installerStrings)) {
    if (!/^[a-z]{2}_[A-Z]{2}$/u.test(locale)) throw new Error(`desktop brand: invalid installer locale ${locale}`)
    if (typeof overrides !== 'object' || overrides === null || Array.isArray(overrides)) {
      throw new Error(`desktop brand: installerStrings.${locale} must be an object`)
    }
    for (const [key, value] of Object.entries(overrides)) {
      if (!/^INSTALLER_[A-Z_]+$/u.test(key)) throw new Error(`desktop brand: invalid installer string key ${key}`)
      text(value, `installerStrings.${locale}.${key}`)
    }
  }
  return {
    id: selected,
    directory,
    productName,
    artifactPrefix,
    protocolName: text(manifest.protocolName, 'protocolName'),
    microphoneUsageDescription: text(manifest.microphoneUsageDescription, 'microphoneUsageDescription'),
    icons: assetGroup(directory, manifest.icons, ['icon', 'windows', 'macos', 'trayWindows'], 'icons'),
    installerAssets: assetGroup(directory, manifest.installerAssets,
      ['brand', 'brand2x', 'brandDark', 'brandDark2x', 'uninstallerSidebar'], 'installerAssets'),
    welcomeBrand: asset(directory, manifest.welcomeBrand, 'welcomeBrand'),
    installerStrings,
  }
}

/**
 * Merge brand installer copy over the validated official locales.
 * @param {ReturnType<typeof import('./installer-locales.mjs').readInstallerLocales>} locales - Official installer resources.
 * @param {{ installerStrings: Record<string, Record<string, string>> } | undefined} brand - Resolved brand, or undefined for official copy.
 * @returns {typeof locales} Locales with brand overrides applied; unknown keys or locales fail loud.
 */
export function applyBrandInstallerStrings(locales, brand) {
  if (brand === undefined) return locales
  const ids = new Set(locales.map(locale => locale.id))
  for (const locale of Object.keys(brand.installerStrings)) {
    if (!ids.has(locale)) throw new Error(`desktop brand: installerStrings names unknown installer locale ${locale}`)
  }
  return locales.map(locale => {
    const overrides = brand.installerStrings[locale.id]
    if (overrides === undefined) return locale
    for (const key of Object.keys(overrides)) {
      if (!Object.hasOwn(locale.strings, key)) {
        throw new Error(`desktop brand: ${locale.id} override names unknown installer string ${key}`)
      }
    }
    return { ...locale, strings: { ...locale.strings, ...overrides } }
  })
}
