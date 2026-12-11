/**
 * Icon-library asset generator and sync tool.
 *
 * The committed SVG files under brands/ and gradients/ are the shipped assets;
 * this script reproduces them from the recorded sources and the gradient subject
 * templates, writes manifest.json (per-asset source, license, brand, skill
 * mapping, and SHA-256), and syncs copies to their consuming skill directories
 * and the client brand-asset folder. Run it after editing a source or a mapping;
 * the focused manifest test verifies the committed files still match.
 *
 * Usage:
 *   node icon-library/build-icons.mjs            # regenerate assets + manifest
 *   node icon-library/build-icons.mjs --sync     # also copy assets to skill dirs
 *   node icon-library/build-icons.mjs --check    # verify committed files match (no write)
 *
 * @module @sparkelf/dsh-client-ui-skill-center/icon-library/build-icons
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const LIB = dirname(fileURLToPath(import.meta.url))
const PKG = resolve(LIB, '..')
const REPO = resolve(PKG, '../../..')
const MODE = process.argv[2] ?? '--write'

/** One gradient stop pair. */
const stop = (offset, color) => [offset, color]

/** Semantic hue families, each a multi-stop linear gradient (light → saturated). */
const HUES = {
  blue: [stop('0%', '#5EB8FF'), stop('55%', '#2E7BFF'), stop('100%', '#1A4BE0')],
  sky: [stop('0%', '#7DD3FC'), stop('100%', '#0284C7')],
  cyan: [stop('0%', '#67E8F9'), stop('100%', '#0891B2')],
  teal: [stop('0%', '#5EEAD4'), stop('100%', '#0D9488')],
  green: [stop('0%', '#7FE08A'), stop('55%', '#2FBF71'), stop('100%', '#128A4C')],
  amber: [stop('0%', '#FFC24D'), stop('100%', '#FF7A00')],
  yellow: [stop('0%', '#FFE066'), stop('100%', '#FFB300')],
  red: [stop('0%', '#FF7A5C'), stop('100%', '#E03A20')],
  rose: [stop('0%', '#FB7185'), stop('100%', '#E11D48')],
  magenta: [stop('0%', '#F06AD8'), stop('100%', '#C2299E')],
  purple: [stop('0%', '#C084FC'), stop('100%', '#7C3AED')],
  violet: [stop('0%', '#A78BFA'), stop('100%', '#6D28D9')],
  indigo: [stop('0%', '#818CF8'), stop('100%', '#4338CA')],
  pink: [stop('0%', '#F584E0'), stop('100%', '#9333EA')],
  slate: [stop('0%', '#AEB9C7'), stop('100%', '#6B7787')],
}

/** A light detail gradient for folds/contrast strokes. */
const LIGHT = [stop('0%', '#F8FAFC'), stop('100%', '#E2E8F0')]

/**
 * Render one userSpaceOnUse linearGradient definition.
 * @param {string} id gradient id (unique within the file).
 * @param {number[]} coords x1,y1,x2,y2.
 * @param {Array<[string,string]>} stops offset/color pairs.
 * @returns {string} SVG linearGradient markup.
 */
function grad(id, coords, stops) {
  const [x1, y1, x2, y2] = coords
  const body = stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')
  return `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" gradientUnits="userSpaceOnUse">${body}</linearGradient>`
}

/**
 * Gradient subject templates: each returns { defs, body, viewBox } on a 36×36
 * drawing canvas; the viewBox is the tight content bounds of the body.
 * The graphic body carries the gradient; no background rect, rounded geometry,
 * light detail strokes for contrast — the established skill-icon language.
 * @param {string} p unique gradient-id prefix.
 * @param {Array<[string,string]>} hue main hue stops.
 * @param {Array<[string,string]>} [accent] secondary hue (defaults to a lighter tint).
 */
const SUBJECTS = {
  // A document sheet with a folded corner and text lines.
  doc: (p, hue) => ({
    viewBox: '6 4 22 30',
    defs: grad(`${p}-sheet`, [18, 3, 18, 33], hue) + grad(`${p}-fold`, [24, 3, 30, 12], LIGHT),
    body:
      `<path d="M8 4h13l7 7v21a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" fill="url(#${p}-sheet)"/>` +
      `<path d="M21 4v5a2 2 0 0 0 2 2h5Z" fill="url(#${p}-fold)" fill-opacity="0.9"/>` +
      `<path d="M11 17h14M11 22h14M11 27h9" stroke="#F8FAFC" stroke-width="1.8" stroke-linecap="round" opacity="0.92"/>`,
  }),
  // A code angle bracket pair with a slash.
  code: (p, hue) => ({
    viewBox: '4.25 6.25 27.5 23.5',
    defs: grad(`${p}-body`, [6, 8, 30, 28], hue),
    body:
      `<path d="M12 10l-6 8 6 8M24 10l6 8-6 8" stroke="url(#${p}-body)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>` +
      `<path d="M20 8l-4 20" stroke="url(#${p}-body)" stroke-width="3.2" stroke-linecap="round" opacity="0.75"/>`,
  }),
  // A shield with a check.
  shield: (p, hue) => ({
    viewBox: '6 3 24 28.5',
    defs: grad(`${p}-body`, [18, 3, 18, 33], hue) + grad(`${p}-shade`, [18, 3, 30, 33], LIGHT),
    body:
      `<path d="M18 3l12 4.5v9c0 7.5-5.2 12.8-12 15-6.8-2.2-12-7.5-12-15v-9Z" fill="url(#${p}-body)"/>` +
      `<path d="M18 3l12 4.5v9c0 7.5-5.2 12.8-12 15Z" fill="url(#${p}-shade)" fill-opacity="0.18"/>` +
      `<path d="M12.5 18l3.6 3.6 7.4-7.4" stroke="#F8FAFC" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  }),
  // A design pen nib.
  pen: (p, hue, accent = HUES.amber) => ({
    viewBox: '6 7.5 22.5 22.5',
    defs: grad(`${p}-body`, [24, 6, 11, 27], hue) + grad(`${p}-nib`, [6, 30, 11, 23], accent),
    body:
      `<path d="M6 30l1.8-6.3L24 7.5l4.5 4.5L12.3 28.2Z" fill="url(#${p}-body)"/>` +
      `<path d="M6 30l1.8-6.3 4.5 4.5Z" fill="url(#${p}-nib)"/>` +
      `<path d="M21.8 9.7l4.5 4.5" stroke="#F8FAFC" stroke-width="1.6" opacity="0.8"/>`,
  }),
  // A layout panel with blocks.
  layout: (p, hue, accent = HUES.teal) => ({
    viewBox: '5 4 26 28',
    defs: grad(`${p}-sheet`, [18, 4, 18, 32], hue) + grad(`${p}-block`, [13, 15, 13, 21], accent),
    body:
      `<rect x="5" y="4" width="26" height="28" rx="3" fill="url(#${p}-sheet)"/>` +
      `<path d="M5 11h26" stroke="#F8FAFC" stroke-width="1.6" opacity="0.85"/>` +
      `<rect x="9" y="15" width="8" height="7" rx="1.6" fill="url(#${p}-block)"/>` +
      `<rect x="20" y="15" width="7" height="3" rx="1.2" fill="#F8FAFC" opacity="0.9"/>` +
      `<rect x="20" y="20.5" width="7" height="6.5" rx="1.4" fill="#F8FAFC" opacity="0.55"/>`,
  }),
  // An electric plug (plugin).
  plugin: (p, hue, accent = HUES.amber) => ({
    viewBox: '10 2.5 16 29.25',
    defs: grad(`${p}-body`, [18, 9, 18, 22], hue) + grad(`${p}-cable`, [18, 22, 12, 31], accent),
    body:
      `<path d="M13 4v6M23 4v6" stroke="#94A3B8" stroke-width="2.6" stroke-linecap="round"/>` +
      `<path d="M10 10h16v5a8 8 0 0 1-16 0Z" fill="url(#${p}-body)"/>` +
      `<path d="M18 23v3.5c0 2.4-2.4 3.8-4.8 3.8" stroke="url(#${p}-cable)" stroke-width="2.6" fill="none" stroke-linecap="round"/>`,
  }),
  // A rocket (deploy / upgrade).
  rocket: (p, hue, accent = HUES.amber) => ({
    viewBox: '7 3 22 29',
    defs: grad(`${p}-body`, [18, 4, 18, 28], hue) + grad(`${p}-flame`, [18, 26, 18, 33], accent),
    body:
      `<path d="M18 3c5 4 7.5 9.5 7.5 15.5L21 24h-6l-4.5-5.5C10.5 12.5 13 7 18 3Z" fill="url(#${p}-body)"/>` +
      `<circle cx="18" cy="14" r="3" fill="#F8FAFC" opacity="0.92"/>` +
      `<path d="M11 19l-4 5 5-1M25 19l4 5-5-1" fill="url(#${p}-body)"/>` +
      `<path d="M15.5 25h5l-2.5 7Z" fill="url(#${p}-flame)"/>`,
  }),
  // A speedometer (performance).
  speed: (p, hue, accent = HUES.red) => ({
    viewBox: '4.25 11 27.5 17.75',
    defs: grad(`${p}-arc`, [6, 26, 30, 10], hue),
    body:
      `<path d="M6 27a12 12 0 1 1 24 0" stroke="url(#${p}-arc)" stroke-width="3.4" fill="none" stroke-linecap="round"/>` +
      `<path d="M18 26l7-9" stroke="url(#${p}-arc)" stroke-width="2.8" stroke-linecap="round"/>` +
      `<circle cx="18" cy="26" r="2.6" fill="url(#${p}-arc)"/>` +
      `<path d="M9 20l1.5 1M27 20l-1.5 1M18 12v2" stroke="#94A3B8" stroke-width="1.6" stroke-linecap="round"/>`,
  }),
  // Two linked rings (bridge / discovery).
  link: (p, hue, accent = HUES.blue) => ({
    viewBox: '2.5 9.5 31 17',
    defs: grad(`${p}-a`, [8, 14, 20, 26], hue) + grad(`${p}-b`, [16, 10, 28, 22], accent),
    body:
      `<path d="M14 22l-2 2a5 5 0 0 1-7-7l4-4a5 5 0 0 1 7 0" stroke="url(#${p}-a)" stroke-width="3" fill="none" stroke-linecap="round"/>` +
      `<path d="M22 14l2-2a5 5 0 0 1 7 7l-4 4a5 5 0 0 1-7 0" stroke="url(#${p}-b)" stroke-width="3" fill="none" stroke-linecap="round"/>` +
      `<path d="M13 23l10-10" stroke="#94A3B8" stroke-width="2.2" stroke-linecap="round" opacity="0.7"/>`,
  }),
  // A circular loop arrow (cycle / closeout loop).
  loop: (p, hue) => ({
    viewBox: '6.25 4.25 23.5 25.5',
    defs: grad(`${p}-body`, [8, 8, 28, 28], hue),
    body:
      `<path d="M28 18a10 10 0 1 1-3-7.1" stroke="url(#${p}-body)" stroke-width="3.2" fill="none" stroke-linecap="round"/>` +
      `<path d="M28 6v6h-6" stroke="url(#${p}-body)" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  }),
  // An archive box.
  archive: (p, hue) => ({
    viewBox: '4 5 28 27',
    defs: grad(`${p}-box`, [18, 12, 18, 32], hue) + grad(`${p}-lid`, [18, 5, 18, 12], LIGHT),
    body:
      `<rect x="6" y="12" width="24" height="20" rx="2.5" fill="url(#${p}-box)"/>` +
      `<rect x="4" y="5" width="28" height="7" rx="2" fill="url(#${p}-lid)"/>` +
      `<path d="M14 18h8" stroke="#F8FAFC" stroke-width="2.2" stroke-linecap="round"/>`,
  }),
  // A key (signing / credentials).
  key: (p, hue) => ({
    viewBox: '4 4 27.5 25.5',
    defs: grad(`${p}-body`, [10, 8, 28, 28], hue),
    body:
      `<circle cx="12" cy="12" r="6.5" stroke="url(#${p}-body)" stroke-width="3" fill="none"/>` +
      `<path d="M16.5 16.5L28 28M24 24l3-3M27 27l3-3" stroke="url(#${p}-body)" stroke-width="3" stroke-linecap="round"/>`,
  }),
  // Scissors (trim / cutout / simplify).
  scissors: (p, hue, accent = HUES.sky) => ({
    viewBox: '3.5 3.5 28 29',
    defs: grad(`${p}-a`, [10, 6, 26, 26], hue) + grad(`${p}-b`, [10, 30, 26, 10], accent),
    body:
      `<circle cx="9" cy="9" r="4" stroke="url(#${p}-a)" stroke-width="2.6" fill="none"/>` +
      `<circle cx="9" cy="27" r="4" stroke="url(#${p}-b)" stroke-width="2.6" fill="none"/>` +
      `<path d="M12 12l18 16M12 24l18-16" stroke="url(#${p}-a)" stroke-width="2.8" stroke-linecap="round"/>`,
  }),
  // A magnifier (search / lint / research).
  search: (p, hue) => ({
    viewBox: '5.5 5.5 25.25 25.25',
    defs: grad(`${p}-glass`, [9, 9, 21, 21], LIGHT) + grad(`${p}-ring`, [7, 7, 23, 23], hue),
    body:
      `<circle cx="15" cy="15" r="8" fill="url(#${p}-glass)" fill-opacity="0.35"/>` +
      `<circle cx="15" cy="15" r="8" stroke="url(#${p}-ring)" stroke-width="3" fill="none"/>` +
      `<path d="M21 21l8 8" stroke="url(#${p}-ring)" stroke-width="3.4" stroke-linecap="round"/>`,
  }),
  // An upward signal chart (growth / research signals).
  signal: (p, hue, accent = HUES.amber) => ({
    viewBox: '5.75 4.75 26.5 25.25',
    defs: grad(`${p}-bar`, [18, 12, 18, 30], hue) + grad(`${p}-arrow`, [8, 22, 30, 8], accent),
    body:
      `<rect x="7" y="20" width="5" height="10" rx="1.6" fill="url(#${p}-bar)"/>` +
      `<rect x="15.5" y="15" width="5" height="15" rx="1.6" fill="url(#${p}-bar)"/>` +
      `<rect x="24" y="10" width="5" height="20" rx="1.6" fill="url(#${p}-bar)"/>` +
      `<path d="M7 16l9-6 8 3 7-7" stroke="url(#${p}-arrow)" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  }),
  // Four rounded bars with progressive height and hue (data analysis).
  bars: (p) => ({
    viewBox: '4 5 30.5 26',
    defs: grad(`${p}-a`, [7.25, 20, 7.25, 31], HUES.teal) + grad(`${p}-b`, [15.25, 15, 15.25, 31], HUES.sky) + grad(`${p}-c`, [23.25, 10, 23.25, 31], [stop('0%', '#A5B4FC'), stop('100%', '#4F46E5')]) + grad(`${p}-d`, [31.25, 5, 31.25, 31], [stop('0%', '#D8B4FE'), stop('100%', '#9333EA')]),
    body:
      `<rect x="4" y="20" width="6.5" height="11" rx="3" fill="url(#${p}-a)"/>` +
      `<rect x="12" y="15" width="6.5" height="16" rx="3" fill="url(#${p}-b)"/>` +
      `<rect x="20" y="10" width="6.5" height="21" rx="3" fill="url(#${p}-c)"/>` +
      `<rect x="28" y="5" width="6.5" height="26" rx="3" fill="url(#${p}-d)"/>`,
  }),
  // A play button in a rounded screen (course / video).
  play: (p, hue) => ({
    viewBox: '5 6 26 25.25',
    defs: grad(`${p}-screen`, [18, 6, 18, 30], hue),
    body:
      `<rect x="5" y="6" width="26" height="20" rx="3.5" fill="url(#${p}-screen)"/>` +
      `<path d="M15 12l8 4-8 4Z" fill="#F8FAFC"/>` +
      `<path d="M12 30h12" stroke="#94A3B8" stroke-width="2.4" stroke-linecap="round"/>`,
  }),
  // A film strip / GIF frame.
  film: (p, hue, accent = HUES.amber) => ({
    viewBox: '5 7 26 22',
    defs: grad(`${p}-frame`, [18, 6, 18, 30], hue),
    body:
      `<rect x="5" y="7" width="26" height="22" rx="3" fill="url(#${p}-frame)"/>` +
      `<path d="M5 12h26M5 24h26" stroke="#F8FAFC" stroke-width="1.4" opacity="0.7"/>` +
      `<path d="M15 14.5l7 3.5-7 3.5Z" fill="#F8FAFC"/>` +
      `<circle cx="9" cy="9.5" r="1" fill="#F8FAFC"/><circle cx="27" cy="9.5" r="1" fill="#F8FAFC"/>`,
  }),
  // Two opposing arrows / diff compare.
  diff: (p, hue, accent = HUES.teal) => ({
    viewBox: '4.5 8.5 27 19',
    defs: grad(`${p}-a`, [8, 10, 20, 26], hue) + grad(`${p}-b`, [16, 10, 28, 26], accent),
    body:
      `<path d="M6 13h13l-3-3M19 13l-3 3" stroke="url(#${p}-a)" stroke-width="2.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M30 23H17l3-3M17 23l3 3" stroke="url(#${p}-b)" stroke-width="2.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M6 13v6M30 23v-6" stroke="url(#${p}-a)" stroke-width="2.8" stroke-linecap="round" opacity="0.6"/>`,
  }),
  // Parallel branching nodes (parallel dev / subagents).
  parallel: (p, hue, accent = HUES.purple) => ({
    viewBox: '6 5 21 24',
    defs: grad(`${p}-line`, [8, 8, 28, 28], hue) + grad(`${p}-node`, [8, 8, 28, 28], accent),
    body:
      `<path d="M9 9v18M9 18c0 5 8 4 12 6M9 14c0 4 8 3 12 5" stroke="url(#${p}-line)" stroke-width="2.4" fill="none" stroke-linecap="round"/>` +
      `<circle cx="9" cy="8" r="3" fill="url(#${p}-node)"/>` +
      `<circle cx="24" cy="20" r="3" fill="url(#${p}-node)"/>` +
      `<circle cx="24" cy="26" r="3" fill="url(#${p}-node)"/>`,
  }),
  // A clock (timebox).
  clock: (p, hue) => ({
    viewBox: '4.5 4.5 27 27',
    defs: grad(`${p}-ring`, [8, 8, 28, 28], hue),
    body:
      `<circle cx="18" cy="18" r="12" stroke="url(#${p}-ring)" stroke-width="3" fill="none"/>` +
      `<path d="M18 11v7l5 3" stroke="url(#${p}-ring)" stroke-width="2.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  }),
  // A server / box stack (box operations).
  server: (p, hue) => ({
    viewBox: '5.75 5 24.25 27',
    defs: grad(`${p}-body`, [18, 5, 18, 31], hue),
    body:
      `<rect x="6" y="5" width="24" height="9" rx="2.4" fill="url(#${p}-body)"/>` +
      `<rect x="6" y="16" width="24" height="9" rx="2.4" fill="url(#${p}-body)"/>` +
      `<rect x="6" y="27" width="24" height="5" rx="2" fill="url(#${p}-body)" opacity="0.8"/>` +
      `<circle cx="11" cy="9.5" r="1.5" fill="#F8FAFC"/><circle cx="11" cy="20.5" r="1.5" fill="#F8FAFC"/>` +
      `<path d="M17 9.5h8M17 20.5h8" stroke="#F8FAFC" stroke-width="1.6" stroke-linecap="round" opacity="0.85"/>`,
  }),
  // An upload / transfer arrow into a tray.
  transfer: (p, hue) => ({
    viewBox: '5.5 4.5 25 28',
    defs: grad(`${p}-arrow`, [18, 5, 18, 24], hue) + grad(`${p}-tray`, [8, 26, 28, 31], LIGHT),
    body:
      `<path d="M18 22V6M18 6l-6 6M18 6l6 6" stroke="url(#${p}-arrow)" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M7 24v4a3 3 0 0 0 3 3h16a3 3 0 0 0 3-3v-4" stroke="url(#${p}-tray)" stroke-width="2.8" fill="none" stroke-linecap="round"/>`,
  }),
  // A palette (theme).
  palette: (p, hue) => ({
    viewBox: '5 5 26 27.5',
    defs: grad(`${p}-body`, [8, 6, 28, 30], hue),
    body:
      `<path d="M18 5c7.2 0 13 5.4 13 12 0 4-3 6.5-6.5 6.5H21c-1.7 0-3 1.3-3 3 0 .8.3 1.5.8 2 .4.5.6 1 .6 1.6 0 1.3-1 2.4-2.4 2.4C10.4 32.5 5 26.4 5 18.5 5 11 10.8 5 18 5Z" fill="url(#${p}-body)"/>` +
      `<circle cx="12" cy="14" r="2" fill="#F8FAFC"/><circle cx="18" cy="11" r="2" fill="#FDE68A"/><circle cx="24" cy="14" r="2" fill="#FBCFE8"/><circle cx="12" cy="21" r="2" fill="#A7F3D0"/>`,
  }),
  // A browser window with a code/visual block (frontend).
  frontend: (p, hue, accent = HUES.green) => ({
    viewBox: '5 5 26 26',
    defs: grad(`${p}-win`, [18, 5, 18, 31], hue) + grad(`${p}-block`, [13, 16, 13, 26], accent),
    body:
      `<rect x="5" y="5" width="26" height="26" rx="3.5" fill="url(#${p}-win)"/>` +
      `<path d="M5 12h26" stroke="#F8FAFC" stroke-width="1.5" opacity="0.8"/>` +
      `<circle cx="9" cy="8.5" r="1.1" fill="#F8FAFC"/><circle cx="13" cy="8.5" r="1.1" fill="#F8FAFC" opacity="0.7"/>` +
      `<path d="M13 17l-3 4 3 4M23 17l3 4-3 4" stroke="#F8FAFC" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  }),
  // A container / image cube (workspace image).
  container: (p, hue) => ({
    viewBox: '6 4 24 27',
    defs: grad(`${p}-top`, [18, 5, 18, 14], LIGHT) + grad(`${p}-body`, [18, 12, 18, 31], hue),
    body:
      `<path d="M18 4l12 6-12 6-12-6Z" fill="url(#${p}-top)"/>` +
      `<path d="M6 10v14l12 7V16Z" fill="url(#${p}-body)"/>` +
      `<path d="M30 10v14l-12 7V16Z" fill="url(#${p}-body)" opacity="0.78"/>`,
  }),
  // A flag (closeout / milestone).
  flag: (p, hue) => ({
    viewBox: '7.5 2.5 19.5 31',
    defs: grad(`${p}-flag`, [10, 6, 28, 18], hue),
    body:
      `<path d="M9 4v28" stroke="#94A3B8" stroke-width="2.6" stroke-linecap="round"/>` +
      `<path d="M9 6h18l-3.5 6L27 18H9Z" fill="url(#${p}-flag)"/>`,
  }),
  // A disk / database cylinder (disk reclaim).
  disk: (p, hue) => ({
    viewBox: '5.25 5 25.5 26',
    defs: grad(`${p}-body`, [18, 6, 18, 30], hue) + grad(`${p}-top`, [8, 6, 28, 12], LIGHT),
    body:
      `<path d="M6 9v18c0 2.2 5.4 4 12 4s12-1.8 12-4V9Z" fill="url(#${p}-body)"/>` +
      `<ellipse cx="18" cy="9" rx="12" ry="4" fill="url(#${p}-top)"/>` +
      `<path d="M6 18c0 2.2 5.4 4 12 4s12-1.8 12-4" stroke="#F8FAFC" stroke-width="1.5" fill="none" opacity="0.8"/>`,
  }),
  // Four office squares.
  office: (p) => ({
    viewBox: '5.75 6 24.25 24',
    defs: grad(`${p}-r`, [12, 6, 12, 16], HUES.red) + grad(`${p}-g`, [24, 6, 24, 16], HUES.green) + grad(`${p}-b`, [12, 20, 12, 30], HUES.blue) + grad(`${p}-y`, [24, 20, 24, 30], HUES.amber),
    body:
      `<rect x="6" y="6" width="11" height="11" rx="2.4" fill="url(#${p}-r)"/>` +
      `<rect x="19" y="6" width="11" height="11" rx="2.4" fill="url(#${p}-g)"/>` +
      `<rect x="6" y="19" width="11" height="11" rx="2.4" fill="url(#${p}-b)"/>` +
      `<rect x="19" y="19" width="11" height="11" rx="2.4" fill="url(#${p}-y)"/>`,
  }),
  // A layered projection / session stack.
  projection: (p, hue, accent = HUES.cyan) => ({
    viewBox: '4.5 5 27 25.5',
    defs: grad(`${p}-a`, [18, 6, 18, 16], hue) + grad(`${p}-b`, [18, 14, 18, 24], accent) + grad(`${p}-c`, [18, 22, 18, 31], LIGHT),
    body:
      `<path d="M18 5l12 6-12 6-12-6Z" fill="url(#${p}-a)"/>` +
      `<path d="M6 17l12 6 12-6" stroke="url(#${p}-b)" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M6 23l12 6 12-6" stroke="url(#${p}-c)" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="0.8"/>`,
  }),
  // A translation glyph (two language characters / arrows).
  translate: (p, hue, accent = HUES.purple) => ({
    viewBox: '4.75 4.75 25.5 26.5',
    defs: grad(`${p}-a`, [8, 6, 18, 20], hue) + grad(`${p}-b`, [18, 16, 28, 30], accent),
    body:
      `<path d="M6 9h12M12 6v3M9 9c0 5 3 8 7 9M15 9c0 4-3 7-7 9" stroke="url(#${p}-a)" stroke-width="2.4" fill="none" stroke-linecap="round"/>` +
      `<path d="M19 30l5-13 5 13M20.5 26h7" stroke="url(#${p}-b)" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  }),
  // An agent spark / experience star.
  agent: (p, hue, accent = HUES.pink) => ({
    viewBox: '6 5 26.5 24',
    defs: grad(`${p}-body`, [18, 5, 18, 31], hue) + grad(`${p}-spark`, [26, 6, 31, 12], accent),
    body:
      `<path d="M18 5l3.2 8.8L30 17l-8.8 3.2L18 29l-3.2-8.8L6 17l8.8-3.2Z" fill="url(#${p}-body)"/>` +
      `<path d="M28 6l1.2 3.3L32.5 10.5l-3.3 1.2L28 15l-1.2-3.3L23.5 10.5l3.3-1.2Z" fill="url(#${p}-spark)"/>`,
  }),
  // A dashboard gauge panel.
  dashboard: (p, hue, accent = HUES.amber) => ({
    viewBox: '5 5 26 26',
    defs: grad(`${p}-panel`, [18, 5, 18, 31], hue) + grad(`${p}-gauge`, [12, 16, 24, 26], accent),
    body:
      `<rect x="5" y="5" width="26" height="26" rx="3.5" fill="url(#${p}-panel)"/>` +
      `<path d="M11 24a7 7 0 0 1 14 0" stroke="#F8FAFC" stroke-width="2.2" fill="none" stroke-linecap="round"/>` +
      `<path d="M18 24l4-5" stroke="url(#${p}-gauge)" stroke-width="2.4" stroke-linecap="round"/>` +
      `<path d="M11 12h6M11 16h3" stroke="#F8FAFC" stroke-width="1.8" stroke-linecap="round" opacity="0.85"/>` +
      `<rect x="22" y="11" width="5" height="6" rx="1.2" fill="#F8FAFC" opacity="0.6"/>`,
  }),
  // A git branch gradient (reuse base git geometry, standalone).
  git: (p) => ({
    viewBox: '5 5 25 26',
    defs: grad(`${p}-line`, [9, 9, 26, 27], HUES.red) + grad(`${p}-na`, [9, 5, 9, 13], HUES.amber) + grad(`${p}-nb`, [9, 23, 9, 31], HUES.red) + grad(`${p}-nc`, [26, 18, 26, 26], HUES.amber),
    body:
      `<path d="M9 13v10M9 18c0 4.5 9 4.5 13.5 4.5" stroke="url(#${p}-line)" stroke-width="2.6" fill="none"/>` +
      `<circle cx="9" cy="9" r="3.9" fill="url(#${p}-na)"/>` +
      `<circle cx="9" cy="27" r="3.9" fill="url(#${p}-nb)"/>` +
      `<circle cx="26" cy="22.5" r="3.9" fill="url(#${p}-nc)"/>`,
  }),
}

/**
 * Wrap one subject's defs+body into a standalone SVG document at the subject's
 * tight content viewBox (the graphic body touches the viewBox edges).
 * @param {string} name asset base name (gradient-id prefix).
 * @param {{defs:string,body:string}} art subject render.
 * @returns {string} complete SVG file content.
 */
function svgDoc(name, art) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="${art.viewBox}" fill="none">\n  <defs>${art.defs}</defs>\n  ${art.body}\n</svg>\n`
}

/**
 * The gradient skill-icon plan: skill name → subject + hue (+ optional accent).
 * Skills whose icon already ships on master are listed with `reuse` instead and
 * are copied verbatim, not redrawn.
 */
const GRADIENT_PLAN = {
  // Wanxiang DataOps skill group (functional, semantic hue per skill).
  'dataops-box-operations': { subject: 'server', hue: 'blue' },
  'dataops-intranet-transfer': { subject: 'transfer', hue: 'teal' },
  'dataops-portal-theme': { subject: 'palette', hue: 'purple' },
  'dataops-web-frontend': { subject: 'frontend', hue: 'sky', accent: 'green' },
  'dataops-workspace-image-customization': { subject: 'container', hue: 'sky' },
  'wanxiang-closeout': { subject: 'flag', hue: 'blue' },
  'dataops-push': { subject: 'git' },
  // DSH development workflow skills.
  'dsh-doc': { subject: 'doc', hue: 'blue' },
  'dsh-doc-writing': { subject: 'doc', hue: 'sky' },
  'dsh-create-upgrade-guide': { subject: 'doc', hue: 'indigo' },
  'dsh-prose-standard': { subject: 'doc', hue: 'cyan' },
  'dsh-translate-docs': { subject: 'translate', hue: 'blue', accent: 'purple' },
  'dsh-archive-agent-notes': { subject: 'archive', hue: 'amber' },
  'dsh-base-upgrade': { subject: 'rocket', hue: 'sky' },
  'dsh-promote-deployment': { subject: 'rocket', hue: 'indigo' },
  'dsh-supervisor-restart': { subject: 'loop', hue: 'sky' },
  'dsh-speed-up-perf': { subject: 'speed', hue: 'amber' },
  'dsh-ci-test-reliability': { subject: 'shield', hue: 'green' },
  'dsh-error-handling': { subject: 'shield', hue: 'red' },
  'dsh-client-ui-ux': { subject: 'layout', hue: 'cyan' },
  'dsh-responsive-ui': { subject: 'layout', hue: 'teal' },
  'dsh-official-plugin-artwork': { subject: 'pen', hue: 'magenta' },
  'dsh-plugin-ownership-and-distribution': { subject: 'plugin', hue: 'yellow' },
  'dsh-session-projection': { subject: 'projection', hue: 'indigo' },
  'dsh-skill-discovery-links': { subject: 'link', hue: 'teal' },
  'dsh-find-simplifications': { subject: 'scissors', hue: 'teal', accent: 'sky' },
  'dsh-trim-cot-leakage': { subject: 'scissors', hue: 'red', accent: 'amber' },
  'dsh-cua-macos-signing': { subject: 'key', hue: 'amber' },
  'dsh-pre-push-checks': { subject: 'git' },
  'dsh-code-review': { subject: 'code', hue: 'indigo' },
  'dsh-pr-description': { subject: 'git' },
  'dsh-repo-release-pr': { subject: 'git' },
  'dsh-merging-stacked-prs': { subject: 'git' },
  // Generic workflow / process skills.
  'architecture-planning': { subject: 'layout', hue: 'indigo' },
  'product-design': { subject: 'pen', hue: 'purple' },
  'design-taste-frontend': { subject: 'pen', hue: 'magenta', accent: 'amber' },
  'implementation': { subject: 'code', hue: 'blue' },
  'code-review': { subject: 'code', hue: 'teal' },
  'verification': { subject: 'shield', hue: 'green' },
  'test-governance': { subject: 'shield', hue: 'teal' },
  'triad-design-loop': { subject: 'loop', hue: 'purple' },
  'agent-experience': { subject: 'agent', hue: 'violet' },
  'cordis-styling-nitpicking': { subject: 'search', hue: 'cyan' },
  'chroma-key-cutout': { subject: 'scissors', hue: 'green', accent: 'magenta' },
  'session-bridge': { subject: 'link', hue: 'sky' },
  'office-monthly-progress-report': { subject: 'doc', hue: 'blue' },
  'online-course-automation': { subject: 'play', hue: 'sky' },
  'online-exam-automation': { subject: 'shield', hue: 'green' },
  'record-browser-gif': { subject: 'film', hue: 'rose', accent: 'amber' },
  // User-level skills.
  'baseline-worktree-failure-set-diff': { subject: 'diff', hue: 'indigo', accent: 'teal' },
  'fanout-timeboxed-closeout': { subject: 'clock', hue: 'amber' },
  'guardian-send-verify': { subject: 'shield', hue: 'pink' },
  'parallel-dev-subagents-lead-deploys': { subject: 'parallel', hue: 'indigo', accent: 'purple' },
  'research-growth-signals': { subject: 'signal', hue: 'teal', accent: 'amber' },
  'restart-recovery-check-concurrency': { subject: 'loop', hue: 'cyan' },
  'officecli': { subject: 'office' },
  'officecli-xlsx': { reuse: 'excel' },
  'wsl-disk-reclaim': { subject: 'disk', hue: 'sky' },
  // Bundled skills needing a per-skill mark distinct from the package icon.
  'data-dashboard': { subject: 'dashboard', hue: 'indigo', accent: 'amber' },
  'data-insight-analysis': { subject: 'bars' },
  'design-md-spec': { subject: 'pen', hue: 'purple', accent: 'sky' },
  'extract-design-md': { subject: 'search', hue: 'magenta' },
  'modern-web-guidance': { subject: 'frontend', hue: 'cyan', accent: 'blue' },
  'knowledge-base': { reuse: 'book' },
}

/** Assets reused verbatim from master (source path relative to repo root). */
const REUSE = {
  excel: 'downstream/packages/plugins/officecli/skills/excel/icon.svg',
  word: 'downstream/packages/plugins/officecli/skills/word/icon.svg',
  pptx: 'downstream/packages/plugins/officecli/skills/pptx/icon.svg',
  memory: 'downstream/packages/plugins/knowledge-base/skills/memory/icon.svg',
  book: 'downstream/packages/plugins/knowledge-base/icon.svg',
  'skill-authoring': 'packages/plus/ui-skill-center/skills/skill-authoring/icon.svg',
}

export { HUES, SUBJECTS, GRADIENT_PLAN, REUSE, svgDoc, grad, LIB, PKG, REPO, MODE }