/**
 * Self-drawn avatar catalog for the copilot indicator: an independent copy of the
 * bot-agent avatar recipe (one filled shape + one palette color + two eyes on a dark
 * rounded tile). The two packages stay independently mountable; no external image
 * dependency, so the indicator renders offline in both the DSH client and the share
 * shell. CSS alias tokens carry fallbacks for the share shell's plain dark theme.
 *
 * @module client/copilot/avatar
 */

/** One avatar shape: a filled 24×24 path and the center its two eyes sit on. */
interface AvatarShape {
  path: string
  eyes: readonly [number, number]
}

/** The shape set copied from the bot-agent catalog: blob, hexagon, ghost, star, cat, book, cup, cloud, bulb, lens. */
const AVATAR_SHAPES: readonly AvatarShape[] = [
  { path: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Z', eyes: [12, 12] },
  { path: 'M12 2.6l8.2 4.7v9.4L12 21.4l-8.2-4.7V7.3L12 2.6Z', eyes: [12, 12] },
  { path: 'M12 3a7.2 7.2 0 0 1 7.2 7.2V20l-2.4-1.9-2.4 1.9-2.4-1.9L9.6 20l-2.4-1.9L4.8 20v-9.8A7.2 7.2 0 0 1 12 3Z', eyes: [12, 11] },
  { path: 'M12 2.6l2.7 5.7 6.3.8-4.6 4.3 1.2 6.2-5.6-3.1-5.6 3.1 1.2-6.2L3 9.1l6.3-.8L12 2.6Z', eyes: [12, 11.5] },
  { path: 'M4.4 3.4l4.4 3.2h6.4l4.4-3.2v9.4a7.6 7.6 0 0 1-15.2 0V3.4Z', eyes: [12, 12] },
  { path: 'M12 5.2C10.4 3.9 8.3 3.2 5.6 3.2c-1 0-1.9.1-2.6.3v14.9c.7-.2 1.6-.3 2.6-.3 2.7 0 4.8.7 6.4 2 1.6-1.3 3.7-2 6.4-2 1 0 1.9.1 2.6.3V3.5c-.7-.2-1.6-.3-2.6-.3-2.7 0-4.8.7-6.4 2Z', eyes: [12, 11] },
  { path: 'M4 5.4h13.2v3.8a6.6 6.6 0 0 1-13.2 0V5.4Zm13.2 1.2h1.6a2.6 2.6 0 0 1 0 5.2h-1.9a6.6 6.6 0 0 0 .3-1.9V6.6ZM5.4 19.4h10.4a1 1 0 0 1 0 2H5.4a1 1 0 0 1 0-2Z', eyes: [10.6, 9.4] },
  { path: 'M7.2 18.6a4.6 4.6 0 0 1-.6-9.2 6.2 6.2 0 0 1 12-1.4 4.2 4.2 0 0 1-.4 8.4H7.2Z', eyes: [12, 13] },
  { path: 'M12 2.8a6.4 6.4 0 0 1 3.9 11.5c-.8.6-1.3 1.5-1.3 2.5h-5.2c0-1-.5-1.9-1.3-2.5A6.4 6.4 0 0 1 12 2.8Zm-2.6 15.6h5.2v.8a2.6 2.6 0 0 1-5.2 0v-.8Z', eyes: [12, 9.6] },
  { path: 'M10.2 3a7.2 7.2 0 1 1-5.1 12.3L3 17.4 4.6 19l2.1-2.1A7.2 7.2 0 0 1 10.2 3Z', eyes: [10.2, 10.2] },
]

/** The glyph palette copied from the bot-agent catalog. */
const AVATAR_PALETTE: readonly string[] = [
  '#2FA28A', '#777777', '#BD54C6', '#519FF8', '#FF9927',
  '#EE3A6A', '#EC5E41', '#E34BA9', '#0072F5', '#62C473',
]

/** One avatar definition: a catalog key, its shape index, and its palette color. */
interface AvatarDef {
  key: string
  shape: number
  color: string
}

/** The curated set; `super` is the built-in assistant avatar the indicator uses. */
const AVATARS: readonly AvatarDef[] = [
  { key: 'super', shape: 0, color: '#0072F5' },
  { key: 'spark', shape: 3, color: '#FF9927' },
  { key: 'orbit', shape: 9, color: '#519FF8' },
  { key: 'leaf', shape: 7, color: '#62C473' },
  { key: 'wave', shape: 1, color: '#2FA28A' },
  { key: 'peak', shape: 4, color: '#EC5E41' },
  { key: 'prism', shape: 1, color: '#BD54C6' },
  { key: 'comet', shape: 2, color: '#EE3A6A' },
  { key: 'bloom', shape: 5, color: '#E34BA9' },
  { key: 'anchor', shape: 6, color: '#777777' },
  { key: 'quill', shape: 5, color: '#FF9927' },
  { key: 'beacon', shape: 8, color: '#EC5E41' },
]

/** FNV-1a over the key text; stable across renders. */
function hashKey(key: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/** Resolve an avatar key to its definition, seeding unknown keys stably. */
function avatarDef(key: string): AvatarDef {
  const catalog = AVATARS.find((avatar) => avatar.key === key)
  if (catalog !== undefined) return catalog
  const hash = hashKey(key)
  const shape = hash % AVATAR_SHAPES.length
  return { key, shape, color: AVATAR_PALETTE[Math.floor(hash / AVATAR_SHAPES.length) % AVATAR_PALETTE.length] as string }
}

/**
 * Render one avatar tile as an SVG string (the bot-agent recipe: dark rounded tile,
 * 0.8-scaled colored mark, white eye pair with base-colored pupils).
 * @param key - catalog avatar key; the indicator uses `super`.
 * @param size - edge length in pixels.
 * @returns the SVG markup, safe to insert as trusted static markup.
 */
export function avatarSvg(key: string, size: number): string {
  const def = avatarDef(key)
  const mark = AVATAR_SHAPES[def.shape] as AvatarShape
  const [cx, cy] = mark.eyes
  const stroke = 24 / size
  return '<svg width="' + String(size) + '" height="' + String(size) + '" viewBox="0 0 24 24" aria-hidden="true" style="display:block;flex:none" data-copilot-avatar="' + def.key + '">'
    + '<rect x="0.5" y="0.5" width="23" height="23" rx="6" style="fill:var(--dsw-alias-bg-layer-2,#161d2c);stroke:var(--dsw-alias-border-l2,rgba(255,255,255,.14))" stroke-width="' + String(stroke) + '"/>'
    + '<g transform="translate(12 12) scale(0.8) translate(-12 -12)">'
    + '<path d="' + mark.path + '" fill="' + def.color + '"/>'
    + '<circle cx="' + String(cx - 2.7) + '" cy="' + String(cy) + '" r="2.3" fill="#fff"/>'
    + '<circle cx="' + String(cx + 2.7) + '" cy="' + String(cy) + '" r="2.3" fill="#fff"/>'
    + '<circle cx="' + String(cx - 2.7) + '" cy="' + String(cy) + '" r="1.05" style="fill:var(--dsw-alias-bg-base,#060a14)"/>'
    + '<circle cx="' + String(cx + 2.7) + '" cy="' + String(cy) + '" r="1.05" style="fill:var(--dsw-alias-bg-base,#060a14)"/>'
    + '</g></svg>'
}