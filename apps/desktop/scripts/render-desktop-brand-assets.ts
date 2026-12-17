/**
 * Render one shipped desktop brand preset's raster assets from its vector sources.
 *
 * The committed PNG and ICO files under `branding/<preset>/` are the output; rerun
 * `pnpm run render:plus-brand` or `pnpm run render:wanxiang-brand` in `apps/desktop`
 * after changing a vector source. The Plus wordmark paths were drawn from the
 * repository-bundled Montserrat Medium (SIL OFL, packages/client/ui-theme); the
 * Wanxiang wordmark paths were outlined from Noto Sans CJK SC Bold (SIL OFL).
 */

import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { packIco, TRAY_ICON_SIZES } from './render-tray-icon.ts'

/** Presets with vector sources and their non-shared raster edge lengths. */
const BRAND_ICON_EDGES = { plus: 1104, wanxiang: 1024 } as const

/**
 * Raster outputs for one preset and their vector sources.
 * @param iconEdge - Rendered pixel edge of the shared application icon.
 * @returns Relative source and output paths with declared pixel sizes.
 */
function outputsFor(iconEdge: number) {
  return [
    { source: 'src/icon.svg', output: 'icons/icon.png', edge: iconEdge },
    { source: 'src/icon.svg', output: 'icons/icon-windows.png', edge: 1024 },
    { source: 'src/icon.svg', output: 'icons/icon-macos.png', edge: 1024 },
    { source: 'src/installer-brand.svg', output: 'installer-assets/brand.png', width: 600, height: 196 },
    { source: 'src/installer-brand.svg', output: 'installer-assets/brand-2x.png', width: 1200, height: 392 },
    { source: 'src/installer-brand-dark.svg', output: 'installer-assets/brand-dark.png', width: 600, height: 196 },
    { source: 'src/installer-brand-dark.svg', output: 'installer-assets/brand-dark-2x.png', width: 1200, height: 392 },
    { source: 'src/uninstaller-sidebar.svg', output: 'installer-assets/uninstaller-sidebar.png', width: 164, height: 314 },
  ] as const
}

/**
 * Rasterize one vector source at the output's exact pixel size.
 * @param source - SVG document with its own width/height viewBox.
 * @param width - Output pixel width.
 * @param height - Output pixel height.
 * @returns PNG bytes at the declared size.
 */
async function renderPng(source: Buffer, width: number, height: number): Promise<Buffer> {
  const viewBox = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/u.exec(source.toString('utf8'))
  if (viewBox === null) throw new Error('desktop brand: SVG source requires a numeric viewBox')
  const density = 72 * width / Number(viewBox[1])
  return sharp(source, { density }).resize(width, height).png().toBuffer()
}

async function main(): Promise<void> {
  const preset = process.argv[2]
  if (preset === undefined || !Object.hasOwn(BRAND_ICON_EDGES, preset)) {
    throw new Error(`desktop brand render: expected one of ${Object.keys(BRAND_ICON_EDGES).join(', ')}`)
  }
  const brandRoot = fileURLToPath(new URL(`../branding/${preset}/`, import.meta.url))
  const iconEdge = BRAND_ICON_EDGES[preset as keyof typeof BRAND_ICON_EDGES]
  for (const output of outputsFor(iconEdge)) {
    const source = await readFile(join(brandRoot, output.source))
    const width = 'edge' in output ? output.edge : output.width
    const height = 'edge' in output ? output.edge : output.height
    await writeFile(join(brandRoot, output.output), await renderPng(source, width, height))
    console.info(`desktop brand (${preset}): wrote ${output.output} (${String(width)}x${String(height)})`)
  }
  const tray = await readFile(join(brandRoot, 'src/tray.svg'))
  const entries = await Promise.all(TRAY_ICON_SIZES.map(async size => ({
    size,
    png: await renderPng(tray, size, size),
  })))
  await writeFile(join(brandRoot, 'icons/tray-windows.ico'), packIco(entries))
  console.info(`desktop brand (${preset}): wrote icons/tray-windows.ico with ${entries.map(entry => String(entry.size)).join(', ')} px bitmaps`)
}

await main()
