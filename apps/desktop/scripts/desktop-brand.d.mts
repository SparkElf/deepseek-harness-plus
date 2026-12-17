import type { InstallerLocale } from './installer-locales.mjs'

/** Environment variable that selects a shipped brand preset; absent keeps official branding. */
export const DESKTOP_BRAND_ENV: 'DSH_DESKTOP_BRAND'

/** Official product name the runtime dictionaries and default packaging identity carry. */
export const OFFICIAL_PRODUCT_NAME: 'DeepSeek Harness'

/** Validated brand preset with absolute asset paths. */
export interface DesktopBrand {
  id: 'plus' | 'wanxiang'
  /** Brand directory holding brand.json and the asset files. */
  directory: string
  productName: string
  /** Lowercase artifact filename prefix replacing `deepseek-harness`. */
  artifactPrefix: string
  protocolName: string
  microphoneUsageDescription: string
  icons: { icon: string, windows: string, macos: string, trayWindows: string }
  installerAssets: { brand: string, brand2x: string, brandDark: string, brandDark2x: string, uninstallerSidebar: string }
  /** SVG wordmark replacing renderer/assets/welcome-brand.svg in the packaged app. */
  welcomeBrand: string
  /** Per-locale overrides of official INSTALLER_* strings. */
  installerStrings: Record<string, Record<string, string>>
}

/**
 * Load and validate one shipped brand preset, or keep official branding when unselected.
 * @param env - Packaging environment naming the preset.
 * @param appRoot - Desktop application directory holding `branding/`.
 * @returns Validated brand with absolute asset paths, or undefined for official branding.
 */
export function resolveDesktopBrand(env: NodeJS.ProcessEnv, appRoot?: string): DesktopBrand | undefined

/**
 * Merge brand installer copy over the validated official locales.
 * @param locales - Official installer resources.
 * @param brand - Resolved brand, or undefined for official copy.
 * @returns Locales with brand overrides applied; unknown keys or locales fail loud.
 */
export function applyBrandInstallerStrings(locales: InstallerLocale[], brand: DesktopBrand | undefined): InstallerLocale[]
