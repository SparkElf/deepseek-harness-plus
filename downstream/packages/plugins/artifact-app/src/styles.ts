/**
 * Bundled cockpit style templates.
 *
 * The plugin ships one self-contained HTML skeleton per visual style under
 * `templates/<style>/`. Every skeleton shares the same layout grid and demo
 * script; only the token layer (colors/fonts/radii) and decorations differ.
 * Manifests declare the license: a style without a declared license is refused
 * (the library only accepts self-drawn or explicitly licensed material).
 *
 * @module styles
 */

import { readFile, readdir } from 'node:fs/promises'

/** One bundled style's manifest, as `templates/<id>/manifest.json` declares it. */
export interface CockpitStyleManifest {
  id: string
  name: string
  description: string
  theme: 'dark' | 'light'
  scenarios: string[]
  palette: Record<string, string>
  grid: string
  slots: string[]
  resolution: string
  license: string
  licenseNote?: string
  mapPolicy?: string
  demo?: string
  version: number
}

/** Style directory root; resolves from both `src/` (tsx) and the built `lib/`. */
const STYLES_ROOT = new URL('../templates/', import.meta.url)

/** Style ids are lowercase slugs; anything else never reaches the filesystem. */
const STYLE_ID = /^[a-z][a-z0-9-]{1,40}$/u

/**
 * Reject a style id that is not a bundled slug.
 * @param id - candidate style id from a route or tool argument.
 * @throws Error when the id cannot name a bundled style directory.
 */
export function assertCockpitStyleId(id: string): void {
  if (!STYLE_ID.test(id)) throw new Error('未知风格模板 id：' + id)
}

/** Read a string field the manifest must declare. */
const requiredString = (record: Record<string, unknown>, field: string, id: string): string => {
  const value = record[field]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('风格模板 ' + id + ' 的 manifest 缺少必填字段 ' + field)
  }
  return value
}

/** Read an optional string list; absent or malformed entries degrade to empty. */
const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '') : []

/**
 * Validate one parsed style manifest.
 * @param id - bundled style id the manifest must declare.
 * @param parsed - JSON value read from `manifest.json`.
 * @returns the manifest; `license` is mandatory and non-empty.
 * @throws Error when the manifest misses required fields or declares another id.
 */
export function parseCockpitStyleManifest(id: string, parsed: unknown): CockpitStyleManifest {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('风格模板 ' + id + ' 的 manifest 不是 JSON 对象')
  }
  const record = parsed as Record<string, unknown>
  const manifestId = requiredString(record, 'id', id)
  if (manifestId !== id) throw new Error('风格模板 manifest id 与目录不一致：' + manifestId + ' ≠ ' + id)
  const theme = requiredString(record, 'theme', id)
  if (theme !== 'dark' && theme !== 'light') throw new Error('风格模板 ' + id + ' 的 theme 必须是 dark/light')
  const palette: Record<string, string> = {}
  if (typeof record.palette === 'object' && record.palette !== null && !Array.isArray(record.palette)) {
    for (const [key, value] of Object.entries(record.palette as Record<string, unknown>)) {
      if (typeof value === 'string') palette[key] = value
    }
  }
  return {
    id: manifestId,
    name: requiredString(record, 'name', id),
    description: requiredString(record, 'description', id),
    theme,
    scenarios: stringList(record.scenarios),
    palette,
    grid: requiredString(record, 'grid', id),
    slots: stringList(record.slots),
    resolution: requiredString(record, 'resolution', id),
    license: requiredString(record, 'license', id),
    ...(typeof record.licenseNote === 'string' ? { licenseNote: record.licenseNote } : {}),
    ...(typeof record.mapPolicy === 'string' ? { mapPolicy: record.mapPolicy } : {}),
    ...(typeof record.demo === 'string' ? { demo: record.demo } : {}),
    version: typeof record.version === 'number' && Number.isInteger(record.version) && record.version > 0 ? record.version : 1,
  }
}

/**
 * Read and validate one bundled style manifest.
 * @param id - bundled style id (slug).
 * @returns the manifest; `license` is mandatory and non-empty.
 * @throws Error when the id is unknown or the manifest misses required fields.
 */
export async function readCockpitStyleManifest(id: string): Promise<CockpitStyleManifest> {
  assertCockpitStyleId(id)
  const parsed: unknown = JSON.parse(await readFile(new URL(id + '/manifest.json', STYLES_ROOT), 'utf8'))
  return parseCockpitStyleManifest(id, parsed)
}

/**
 * List every bundled style, ordered by id.
 * @returns validated manifests; a broken manifest fails the whole list loudly.
 */
export async function listCockpitStyles(): Promise<CockpitStyleManifest[]> {
  const entries = await readdir(STYLES_ROOT, { withFileTypes: true })
  const ids = entries.filter((entry) => entry.isDirectory() && STYLE_ID.test(entry.name)).map((entry) => entry.name).sort()
  return Promise.all(ids.map((id) => readCockpitStyleManifest(id)))
}

/**
 * Resolve the configured default style against the bundled library.
 * @param manifests - bundled style manifests.
 * @param configured - `defaultStyle` config value.
 * @returns the default style's manifest.
 * @throws Error when the config names a style the package does not bundle.
 */
export function resolveDefaultStyle(manifests: CockpitStyleManifest[], configured: string): CockpitStyleManifest {
  const found = manifests.find((manifest) => manifest.id === configured)
  if (found === undefined) {
    throw new Error('defaultStyle 不是内置风格模板：' + configured + '（可选：' + manifests.map((manifest) => manifest.id).join(' / ') + '）')
  }
  return found
}

/**
 * Read one bundled style's self-contained HTML skeleton.
 * @param id - bundled style id (slug).
 * @returns the document text, ready for the cockpit contract check and injection.
 */
export async function readCockpitStyleHtml(id: string): Promise<string> {
  assertCockpitStyleId(id)
  return readFile(new URL(id + '/index.html', STYLES_ROOT), 'utf8')
}
