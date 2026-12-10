/**
 * Render the committed Plus brand raster assets from `branding/plus/src/` vector sources.
 *
 * The committed PNG and ICO files under `branding/plus/` are the output; rerun
 * `pnpm run render:plus-brand` in `apps/desktop` after changing a vector source.
 * The wordmark paths in `welcome-brand.svg` and the installer lockups were drawn
 * from the repository-bundled Montserrat Medium (SIL OFL, packages/client/ui-theme).
 */

import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { packIco, TRAY_ICON_SIZES } from './render-tray-icon.ts'

const BRAND_ROOT = fileURLToPath(new URL('../branding/plus/', import.meta.url))

/** Raster outputs and their vector sources, rendered at the declared pixel edge. */
const OUTPUTS = [
  { source: 'src/icon.svg', output: 'icons/icon.png', edge: 1104 },
  { source: 'src/icon.svg', output: 'icons/icon-windows.png', edge: 1024 },
  { source: 'src/icon.svg', output: 'icons/icon-macos.png', edge: 1024 },
  { source: 'src/installer-brand.svg', output: 'installer-assets/brand.png', width: 600, height: 196 },
  { source: 'src/installer-brand.svg', output: 'installer-assets/brand-2x.png', width: 1200, height: 392 },
  { source: 'src/installer-brand-dark.svg', output: 'installer-assets/brand-dark.png', width: 600, height: 196 },
  { source: 'src/installer-brand-dark.svg', output: 'installer-assets/brand-dark-2x.png', width: 1200, height: 392 },
  { source: 'src/uninstaller-sidebar.svg', output: 'installer-assets/uninstaller-sidebar.png', width: 164, height: 314 },
] as const

/**
 * Rasterize one vector source at the output's exact pixel size.
 * @param source - SVG document with its own width/height viewBox.
 * @param width - Output pixel width.
 * @param height - Output pixel height.
 * @returns PNG bytes at the declared size.
 */
async function renderPng(source: Buffer, width: number, height: number): Promise<Buffer> {
  const viewBox = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/u.exec(source.toString('utf8'))
  if (viewBox === null) throw new Error('plus brand: SVG source requires a numeric viewBox')
  const density = 72 * width / Number(viewBox[1])
  return sharp(source, { density }).resize(width, height).png().toBuffer()
}

async function main(): Promise<void> {
  for (const output of OUTPUTS) {
    const source = await readFile(join(BRAND_ROOT, output.source))
    const width = 'edge' in output ? output.edge : output.width
    const height = 'edge' in output ? output.edge : output.height
    await writeFile(join(BRAND_ROOT, output.output), await renderPng(source, width, height))
    console.info(`plus brand: wrote ${output.output} (${String(width)}x${String(height)})`)
  }
  const tray = await readFile(join(BRAND_ROOT, 'src/tray.svg'))
  const entries = await Promise.all(TRAY_ICON_SIZES.map(async size => ({
    size,
    png: await renderPng(tray, size, size),
  })))
  await writeFile(join(BRAND_ROOT, 'icons/tray-windows.ico'), packIco(entries))
  console.info(`plus brand: wrote icons/tray-windows.ico with ${entries.map(entry => String(entry.size)).join(', ')} px bitmaps`)
}

await main()
