/**
 * Gradient logo artwork for the functional skill icons: the graphic body
 * itself carries multi-stop linear gradients (the user-supplied open-book
 * reference for the knowledge base, original gradient drawings for the rest),
 * with no background block inside the mark. Each kind wears its semantic hue
 * family — green shield, blue search, pink-purple memory, cyan page, purple
 * form, yellow plug, sky cloud, indigo component, orange-red git, multi-color
 * chart — so rows read apart at a glance. Gradient ids carry the `__ID__`
 * token, which the renderer replaces per instance so repeated rows never share
 * one gradient definition, the CodeFileIcon recipe.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/skill-icon-artwork
 */

/** The functional kinds drawn as gradient logo bodies instead of file artwork. */
export type SkillLogoKind =
  | 'chart' | 'cloud' | 'search' | 'shield' | 'design' | 'git'
  | 'office' | 'form' | 'book' | 'plugin' | 'layout' | 'memory' | 'component'

/** One gradient logo: its viewBox and inner markup with `__ID__` gradient ids. */
export interface SkillLogoArtwork {
  /** The artwork's own viewBox; the book reference ships 128, the rest 24. */
  viewBox: string
  /** Inner SVG markup (defs + paths), no background rect. */
  markup: string
}

/** One userSpaceOnUse linear gradient with the instance id token. */
function grad(name: string, x1: number, y1: number, x2: number, y2: number, stops: readonly (readonly [string, string])[]): string {
  const body = stops.map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join('')
  return `<linearGradient id="__ID__-${name}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" gradientUnits="userSpaceOnUse">${body}</linearGradient>`
}

const BLUE: readonly (readonly [string, string])[] = [['0%', '#38A6FF'], ['55%', '#1E6BFF'], ['100%', '#1A4BE0']]
const TEAL: readonly (readonly [string, string])[] = [['0%', '#69F7CE'], ['55%', '#22E0B8'], ['100%', '#00B8D4']]
const AMBER: readonly (readonly [string, string])[] = [['0%', '#FFC24D'], ['100%', '#FF7A00']]
const GREEN: readonly (readonly [string, string])[] = [['0%', '#7FE08A'], ['100%', '#1FA85C']]
const MAGENTA: readonly (readonly [string, string])[] = [['0%', '#F06AD8'], ['100%', '#C2299E']]
const RED: readonly (readonly [string, string])[] = [['0%', '#FF7A5C'], ['100%', '#E03A20']]
const PINK: readonly (readonly [string, string])[] = [['0%', '#F584E0'], ['100%', '#9333EA']]
const PINK_LIGHT: readonly (readonly [string, string])[] = [['0%', '#FBCFE8'], ['100%', '#E879F9']]
const YELLOW: readonly (readonly [string, string])[] = [['0%', '#FFE066'], ['100%', '#FFB300']]
const CYAN: readonly (readonly [string, string])[] = [['0%', '#67E8F9'], ['100%', '#0891B2']]
const PURPLE: readonly (readonly [string, string])[] = [['0%', '#C084FC'], ['100%', '#7C3AED']]
const SKY: readonly (readonly [string, string])[] = [['0%', '#7DD3FC'], ['100%', '#0284C7']]
const INDIGO: readonly (readonly [string, string])[] = [['0%', '#818CF8'], ['100%', '#4338CA']]

export const SKILL_LOGO_ARTWORK: Record<SkillLogoKind, SkillLogoArtwork> = {
  // The user-supplied knowledge-base reference, verbatim geometry and stops.
  book: {
    viewBox: '0 0 128 128',
    markup:
      '<defs>' +
      grad('backCover', 14, 70, 114, 70, [['0%', '#1A5BFF'], ['44%', '#0D3196'], ['56%', '#0D3196'], ['100%', '#1A5BFF']]) +
      grad('midLeft', 21, 30, 64, 96, [['0%', '#308BFF'], ['72%', '#1854E8'], ['100%', '#1036A6']]) +
      grad('midRight', 107, 30, 64, 96, [['0%', '#2E89FF'], ['72%', '#1751E2'], ['100%', '#1036A6']]) +
      grad('frontLeft', 30, 20, 64, 98, BLUE) +
      grad('frontRight', 98, 18, 64, 100, TEAL) +
      '</defs>' +
      '<path d="M 14 45 C 14 42 16.5 40 19.5 40.5 C 35 42.5 51 48 64 60 C 77 48 93 42.5 108.5 40.5 C 111.5 40 114 42 114 45 L 114 91 C 114 93.8 111.5 96 108.5 95.8 C 93 94.5 76 97.5 64 106 C 52 97.5 35 94.5 19.5 95.8 C 16.5 96 14 93.8 14 91 Z" fill="url(#__ID__-backCover)"/>' +
      '<path d="M 64 102 C 52 89 38 83 25 81 C 22.5 80.6 21 78.8 21 76.2 L 21 34 C 21 31.2 23.4 29.3 26.2 30 C 41 34 54 43 64 56 Z" fill="url(#__ID__-midLeft)"/>' +
      '<path d="M 64 102 C 76 89 90 83 103 81 C 105.5 80.6 107 78.8 107 76.2 L 107 34 C 107 31.2 104.6 29.3 101.8 30 C 87 34 74 43 64 56 Z" fill="url(#__ID__-midRight)"/>' +
      '<path d="M 64 100 C 57 82 46 72 34 67 C 31.8 66 30.5 64 30.5 61.5 L 30.5 22.5 C 30.5 19.8 33.2 18 35.8 19.2 C 49 25.5 59 35 64 50 Z" fill="url(#__ID__-frontLeft)"/>' +
      '<path d="M 63.6 100 C 71 82 82 72 94 67 C 96.2 66 97.5 64 97.5 61.5 L 97.5 22.5 C 97.5 19.8 94.8 18 92.2 19.2 C 79 25.5 69 35 63.6 50 Z" fill="url(#__ID__-frontRight)"/>',
  },
  memory: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('body', 12, 6, 12, 21, PINK) + grad('top', 4, 6, 20, 6, PINK_LIGHT) + '</defs>' +
      '<path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6Z" fill="url(#__ID__-body)"/>' +
      '<ellipse cx="12" cy="6" rx="8" ry="3" fill="url(#__ID__-top)"/>' +
      '<path d="M4 11.5c0 1.7 3.6 3 8 3s8-1.3 8-3M4 16c0 1.7 3.6 3 8 3s8-1.3 8-3" stroke="#FBCFE8" stroke-width="1.4" fill="none"/>',
  },
  plugin: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('body', 12, 7, 12, 15.5, YELLOW) + grad('cable', 12, 15.5, 8.8, 20.5, AMBER) + '</defs>' +
      '<path d="M9 3v4M15 3v4" stroke="#8A94A6" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M7 7h10v3.5a5 5 0 0 1-10 0Z" fill="url(#__ID__-body)"/>' +
      '<path d="M12 15.5v2.5c0 1.6-1.6 2.5-3.2 2.5" stroke="url(#__ID__-cable)" stroke-width="2" fill="none" stroke-linecap="round"/>',
  },
  chart: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('a', 6.7, 12, 6.7, 19, TEAL) + grad('b', 12, 7.5, 12, 19, BLUE) + grad('c', 17.3, 10, 17.3, 19, AMBER) + '</defs>' +
      '<rect x="5" y="12" width="3.4" height="7" rx="1" fill="url(#__ID__-a)"/>' +
      '<rect x="10.3" y="7.5" width="3.4" height="11.5" rx="1" fill="url(#__ID__-b)"/>' +
      '<rect x="15.6" y="10" width="3.4" height="9" rx="1" fill="url(#__ID__-c)"/>' +
      '<path d="M4 20.5h16" stroke="#8A94A6" stroke-width="1.4" stroke-linecap="round"/>',
  },
  layout: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('sheet', 12, 3, 12, 21, CYAN) + grad('block', 9.5, 10, 9.5, 14, TEAL) + '</defs>' +
      '<path d="M5 3h10l4 4v14H5Z" fill="url(#__ID__-sheet)"/>' +
      '<path d="M15 3v4h4Z" fill="#0E7490"/>' +
      '<rect x="7.5" y="10" width="4" height="4" rx="1" fill="url(#__ID__-block)"/>' +
      '<rect x="13" y="10" width="3.5" height="2" rx="0.8" fill="#FFC24D"/>' +
      '<rect x="13" y="13.5" width="3.5" height="4" rx="0.8" fill="#A5F3FC"/>',
  },
  component: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('sheet', 12, 3, 12, 21, INDIGO) + grad('block', 9.5, 10, 9.5, 14, CYAN) + '</defs>' +
      '<path d="M5 3h10l4 4v14H5Z" fill="url(#__ID__-sheet)"/>' +
      '<path d="M15 3v4h4Z" fill="#312E81"/>' +
      '<rect x="7.5" y="10" width="4" height="4" rx="1" fill="url(#__ID__-block)"/>' +
      '<rect x="13" y="10" width="3.5" height="2" rx="0.8" fill="#FFC24D"/>' +
      '<rect x="13" y="13.5" width="3.5" height="4" rx="0.8" fill="#C7D2FE"/>',
  },
  form: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('sheet', 12, 3, 12, 21, PURPLE) + grad('box', 9.5, 14.5, 9.5, 17.5, PINK_LIGHT) + '</defs>' +
      '<path d="M5 3h14v18H5Z" fill="url(#__ID__-sheet)"/>' +
      '<path d="M8 7.5h8M8 11h8" stroke="#EDE9FE" stroke-width="1.6" stroke-linecap="round"/>' +
      '<rect x="8" y="14.5" width="3" height="3" rx="0.8" fill="url(#__ID__-box)"/>' +
      '<path d="M8.7 16l0.8 0.8 1.6-1.6" stroke="#7C3AED" stroke-width="1.1" fill="none" stroke-linecap="round"/>' +
      '<path d="M13 16h3" stroke="#EDE9FE" stroke-width="1.6" stroke-linecap="round"/>',
  },
  search: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('glass', 6, 6, 15, 15, [['0%', '#BFE3FF'], ['100%', '#519FF8']]) + grad('ring', 5, 5, 16, 16, BLUE) + grad('handle', 14.6, 14.6, 20, 20, [['0%', '#1E6BFF'], ['100%', '#0D3196']]) + '</defs>' +
      '<circle cx="10.5" cy="10.5" r="5.5" fill="url(#__ID__-glass)"/>' +
      '<circle cx="10.5" cy="10.5" r="5.5" stroke="url(#__ID__-ring)" stroke-width="2.4" fill="none"/>' +
      '<path d="M14.6 14.6L20 20" stroke="url(#__ID__-handle)" stroke-width="2.6" stroke-linecap="round"/>',
  },
  shield: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('body', 12, 2.5, 12, 21.5, GREEN) + grad('shade', 12, 2.5, 20, 21.5, TEAL) + '</defs>' +
      '<path d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6Z" fill="url(#__ID__-body)"/>' +
      '<path d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10Z" fill="url(#__ID__-shade)"/>' +
      '<path d="M8.8 11.8l2.2 2.2 4.2-4.2" stroke="#EFFFF4" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  git: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('line', 6, 6, 17.4, 18, RED) + grad('nodeA', 6, 3.4, 6, 8.6, AMBER) + grad('nodeB', 6, 15.4, 6, 20.6, RED) + grad('nodeC', 17.4, 12.4, 17.4, 17.6, AMBER) + '</defs>' +
      '<path d="M6 8.6v6.8M6 12c0 3 6 3 9 3" stroke="url(#__ID__-line)" stroke-width="1.8" fill="none"/>' +
      '<circle cx="6" cy="6" r="2.6" fill="url(#__ID__-nodeA)"/>' +
      '<circle cx="6" cy="18" r="2.6" fill="url(#__ID__-nodeB)"/>' +
      '<circle cx="17.4" cy="15" r="2.6" fill="url(#__ID__-nodeC)"/>',
  },
  cloud: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('body', 12, 7, 12, 18, SKY) + grad('base', 6.5, 15.5, 17.5, 15.5, [['0%', '#38BDF8'], ['100%', '#0369A1']]) + '</defs>' +
      '<path d="M7 18a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.6-1.4A4 4 0 0 1 17.5 18Z" fill="url(#__ID__-body)"/>' +
      '<path d="M6.5 15.5h11" stroke="url(#__ID__-base)" stroke-width="2" stroke-linecap="round"/>',
  },
  design: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('body', 16, 5, 8.2, 18.8, MAGENTA) + grad('nib', 4, 20, 7.2, 15.8, AMBER) + '</defs>' +
      '<path d="M4 20l1.2-4.2L16 5l3 3L8.2 18.8Z" fill="url(#__ID__-body)"/>' +
      '<path d="M4 20l1.2-4.2 3 3Z" fill="url(#__ID__-nib)"/>' +
      '<path d="M14.5 6.5l3 3" stroke="#F06AD8" stroke-width="1.6"/>',
  },
  office: {
    viewBox: '0 0 24 24',
    markup:
      '<defs>' + grad('r', 8.1, 5, 8.1, 11.2, RED) + grad('g', 15.9, 5, 15.9, 11.2, GREEN) + grad('b', 8.1, 12.8, 8.1, 19, BLUE) + grad('y', 15.9, 12.8, 15.9, 19, AMBER) + '</defs>' +
      '<rect x="5" y="5" width="6.2" height="6.2" rx="1.4" fill="url(#__ID__-r)"/>' +
      '<rect x="12.8" y="5" width="6.2" height="6.2" rx="1.4" fill="url(#__ID__-g)"/>' +
      '<rect x="5" y="12.8" width="6.2" height="6.2" rx="1.4" fill="url(#__ID__-b)"/>' +
      '<rect x="12.8" y="12.8" width="6.2" height="6.2" rx="1.4" fill="url(#__ID__-y)"/>',
  },
}
