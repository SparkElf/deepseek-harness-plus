/** Desktop-owned Wanxiang address storage and the Host profile overlay it produces. */

import { mkdir, readFile, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { parseWanxiangConnectionConfig, type WanxiangConnectionConfig } from './desktop-wanxiang.ts'

function quoteYaml(value: string): string {
  return JSON.stringify(value)
}

/**
 * Render the desktop overlay that configures dataops-managed from the saved Wanxiang address.
 * An unconfigured overlay is an empty patch list so removing the address removes the override.
 * @param config - normalized Wanxiang origins, or undefined to clear the override.
 * @returns YAML patch text for the Host profile overlay.
 */
export function renderWanxiangOverlay(config: WanxiangConnectionConfig | undefined): string {
  if (config === undefined) return '[]\n'
  return [
    '- id: dataops-managed',
    '  config:',
    `    baseUrl: ${quoteYaml(config.baseUrl)}`,
    `    webBaseUrl: ${quoteYaml(config.webBaseUrl)}`,
    '    authMode: standalone',
    '',
  ].join('\n')
}

/** Reads and writes the user's Wanxiang address and its Host overlay file. */
export class DesktopWanxiangSettings {
  /** JSON document holding the user-overridden Wanxiang origins. */
  readonly path: string
  /** Host `--patch` overlay derived from the saved origins. */
  readonly overlayPath: string

  /** @param userData - Electron userData directory. */
  constructor(userData: string) {
    const directory = join(userData, 'desktop')
    this.path = join(directory, 'wanxiang.json')
    this.overlayPath = join(directory, 'wanxiang.patch.yml')
  }

  /**
   * Read the saved user override; a missing or invalid file is treated as unconfigured.
   * @returns normalized origins, or undefined when the user has not configured an address.
   */
  async read(): Promise<WanxiangConnectionConfig | undefined> {
    let raw: string
    try {
      raw = await readFile(this.path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      console.warn(`desktop Wanxiang: settings could not be read: ${this.path}`, error)
      return undefined
    }
    try {
      return parseWanxiangConnectionConfig(JSON.parse(raw) as unknown, 'desktop Wanxiang settings')
    } catch (error) {
      console.warn(`desktop Wanxiang: ignoring invalid settings: ${this.path}`, error)
      return undefined
    }
  }

  /**
   * Persist the user override and rewrite the Host overlay while holding the settings file lock.
   * @param config - normalized origins, or undefined to clear the user override.
   * @returns after both files are written.
   */
  async save(config: WanxiangConnectionConfig | undefined): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 })
    await withFileLock(this.path, async () => {
      if (config === undefined) {
        try { await unlink(this.path) } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
      } else {
        await writeFileAtomic(this.path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
      }
      await writeFileAtomic(this.overlayPath, renderWanxiangOverlay(config), { mode: 0o600 })
    })
  }

  /**
   * Rewrite only the Host overlay from a resolved configuration, creating the directory if needed.
   * @param config - effective origins from manifest or user settings, or undefined.
   * @returns after the overlay is written.
   */
  async writeOverlay(config: WanxiangConnectionConfig | undefined): Promise<void> {
    await mkdir(dirname(this.overlayPath), { recursive: true, mode: 0o700 })
    await withFileLock(this.path, async () => {
      await writeFileAtomic(this.overlayPath, renderWanxiangOverlay(config), { mode: 0o600 })
    })
  }
}
