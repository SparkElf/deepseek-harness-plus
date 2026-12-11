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
 * @module @deepseek-ai/dsh-client-ui-primitives/client/semantic-file-icon-artwork
 */

/** The functional kinds drawn as gradient logo bodies instead of file artwork. */
export type SkillLogoKind =
  | 'chart' | 'cloud' | 'search' | 'shield' | 'design' | 'git'
  | 'office' | 'form' | 'book' | 'plugin' | 'layout' | 'memory' | 'component'
  | 'docker' | 'python' | 'shell'

/** One gradient logo: its viewBox and inner markup with `__ID__` gradient ids. */
export interface SkillLogoArtwork {
  /** Tight content bounds of the markup (strokes included); the body touches the viewBox edges. */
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

/** The gradient logo body for every functional skill kind, keyed by {@link SkillLogoKind}. */
export const SKILL_LOGO_ARTWORK: Record<SkillLogoKind, SkillLogoArtwork> = {
  // The user-supplied knowledge-base reference, verbatim geometry and stops.
  book: {
    viewBox: '14 18.75 100 87.25',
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
    viewBox: '4 3 16 18',
    markup:
      '<defs>' + grad('body', 12, 6, 12, 21, PINK) + grad('top', 4, 6, 20, 6, PINK_LIGHT) + '</defs>' +
      '<path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6Z" fill="url(#__ID__-body)"/>' +
      '<ellipse cx="12" cy="6" rx="8" ry="3" fill="url(#__ID__-top)"/>' +
      '<path d="M4 11.5c0 1.7 3.6 3 8 3s8-1.3 8-3M4 16c0 1.7 3.6 3 8 3s8-1.3 8-3" stroke="#FBCFE8" stroke-width="1.4" fill="none"/>',
  },
  plugin: {
    viewBox: '7 2 10 19.5',
    markup:
      '<defs>' + grad('body', 12, 7, 12, 15.5, YELLOW) + grad('cable', 12, 15.5, 8.8, 20.5, AMBER) + '</defs>' +
      '<path d="M9 3v4M15 3v4" stroke="#8A94A6" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M7 7h10v3.5a5 5 0 0 1-10 0Z" fill="url(#__ID__-body)"/>' +
      '<path d="M12 15.5v2.5c0 1.6-1.6 2.5-3.2 2.5" stroke="url(#__ID__-cable)" stroke-width="2" fill="none" stroke-linecap="round"/>',
  },
  chart: {
    viewBox: '3.3 7.5 17.4 13.7',
    markup:
      '<defs>' + grad('a', 6.7, 12, 6.7, 19, TEAL) + grad('b', 12, 7.5, 12, 19, BLUE) + grad('c', 17.3, 10, 17.3, 19, AMBER) + '</defs>' +
      '<rect x="5" y="12" width="3.4" height="7" rx="1" fill="url(#__ID__-a)"/>' +
      '<rect x="10.3" y="7.5" width="3.4" height="11.5" rx="1" fill="url(#__ID__-b)"/>' +
      '<rect x="15.6" y="10" width="3.4" height="9" rx="1" fill="url(#__ID__-c)"/>' +
      '<path d="M4 20.5h16" stroke="#8A94A6" stroke-width="1.4" stroke-linecap="round"/>',
  },
  layout: {
    viewBox: '5 3 14 18',
    markup:
      '<defs>' + grad('sheet', 12, 3, 12, 21, CYAN) + grad('block', 9.5, 10, 9.5, 14, TEAL) + '</defs>' +
      '<path d="M5 3h10l4 4v14H5Z" fill="url(#__ID__-sheet)"/>' +
      '<path d="M15 3v4h4Z" fill="#0E7490"/>' +
      '<rect x="7.5" y="10" width="4" height="4" rx="1" fill="url(#__ID__-block)"/>' +
      '<rect x="13" y="10" width="3.5" height="2" rx="0.8" fill="#FFC24D"/>' +
      '<rect x="13" y="13.5" width="3.5" height="4" rx="0.8" fill="#A5F3FC"/>',
  },
  component: {
    viewBox: '5 3 14 18',
    markup:
      '<defs>' + grad('sheet', 12, 3, 12, 21, INDIGO) + grad('block', 9.5, 10, 9.5, 14, CYAN) + '</defs>' +
      '<path d="M5 3h10l4 4v14H5Z" fill="url(#__ID__-sheet)"/>' +
      '<path d="M15 3v4h4Z" fill="#312E81"/>' +
      '<rect x="7.5" y="10" width="4" height="4" rx="1" fill="url(#__ID__-block)"/>' +
      '<rect x="13" y="10" width="3.5" height="2" rx="0.8" fill="#FFC24D"/>' +
      '<rect x="13" y="13.5" width="3.5" height="4" rx="0.8" fill="#C7D2FE"/>',
  },
  form: {
    viewBox: '5 3 14 18',
    markup:
      '<defs>' + grad('sheet', 12, 3, 12, 21, PURPLE) + grad('box', 9.5, 14.5, 9.5, 17.5, PINK_LIGHT) + '</defs>' +
      '<path d="M5 3h14v18H5Z" fill="url(#__ID__-sheet)"/>' +
      '<path d="M8 7.5h8M8 11h8" stroke="#EDE9FE" stroke-width="1.6" stroke-linecap="round"/>' +
      '<rect x="8" y="14.5" width="3" height="3" rx="0.8" fill="url(#__ID__-box)"/>' +
      '<path d="M8.7 16l0.8 0.8 1.6-1.6" stroke="#7C3AED" stroke-width="1.1" fill="none" stroke-linecap="round"/>' +
      '<path d="M13 16h3" stroke="#EDE9FE" stroke-width="1.6" stroke-linecap="round"/>',
  },
  search: {
    viewBox: '3.8 3.8 17.5 17.5',
    markup:
      '<defs>' + grad('glass', 6, 6, 15, 15, [['0%', '#BFE3FF'], ['100%', '#519FF8']]) + grad('ring', 5, 5, 16, 16, BLUE) + grad('handle', 14.6, 14.6, 20, 20, [['0%', '#1E6BFF'], ['100%', '#0D3196']]) + '</defs>' +
      '<circle cx="10.5" cy="10.5" r="5.5" fill="url(#__ID__-glass)"/>' +
      '<circle cx="10.5" cy="10.5" r="5.5" stroke="url(#__ID__-ring)" stroke-width="2.4" fill="none"/>' +
      '<path d="M14.6 14.6L20 20" stroke="url(#__ID__-handle)" stroke-width="2.6" stroke-linecap="round"/>',
  },
  shield: {
    viewBox: '4 2.5 16 19',
    markup:
      '<defs>' + grad('body', 12, 2.5, 12, 21.5, GREEN) + grad('shade', 12, 2.5, 20, 21.5, TEAL) + '</defs>' +
      '<path d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6Z" fill="url(#__ID__-body)"/>' +
      '<path d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10Z" fill="url(#__ID__-shade)"/>' +
      '<path d="M8.8 11.8l2.2 2.2 4.2-4.2" stroke="#EFFFF4" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  git: {
    viewBox: '3.4 3.4 16.6 17.2',
    markup:
      '<defs>' + grad('line', 6, 6, 17.4, 18, RED) + grad('nodeA', 6, 3.4, 6, 8.6, AMBER) + grad('nodeB', 6, 15.4, 6, 20.6, RED) + grad('nodeC', 17.4, 12.4, 17.4, 17.6, AMBER) + '</defs>' +
      '<path d="M6 8.6v6.8M6 12c0 3 6 3 9 3" stroke="url(#__ID__-line)" stroke-width="1.8" fill="none"/>' +
      '<circle cx="6" cy="6" r="2.6" fill="url(#__ID__-nodeA)"/>' +
      '<circle cx="6" cy="18" r="2.6" fill="url(#__ID__-nodeB)"/>' +
      '<circle cx="17.4" cy="15" r="2.6" fill="url(#__ID__-nodeC)"/>',
  },
  // Brand logo bodies without the generic pale tile the shared file artwork wraps them in.
  docker: {
    viewBox: '0 3.25 24 17.5',
    markup:
      '<path fill="#2496ED" d="M13.983 11.078h2.119a.186.186 0 00.186-.185V9.006a.186.186 0 00-.186-.186h-2.119a.185.185 0 00-.185.185v1.888c0 .102.083.185.185.185m-2.954-5.43h2.118a.186.186 0 00.186-.186V3.574a.186.186 0 00-.186-.185h-2.118a.185.185 0 00-.185.185v1.888c0 .102.082.185.185.185m0 2.716h2.118a.187.187 0 00.186-.186V6.29a.186.186 0 00-.186-.185h-2.118a.185.185 0 00-.185.185v1.887c0 .102.082.185.185.186m-2.93 0h2.12a.186.186 0 00.184-.186V6.29a.185.185 0 00-.185-.185H8.1a.185.185 0 00-.185.185v1.887c0 .102.083.185.185.186m-2.964 0h2.119a.186.186 0 00.185-.186V6.29a.185.185 0 00-.185-.185H5.136a.186.186 0 00-.186.185v1.887c0 .102.084.185.186.186m5.893 2.715h2.118a.186.186 0 00.186-.185V9.006a.186.186 0 00-.186-.186h-2.118a.185.185 0 00-.185.185v1.888c0 .102.082.185.185.185m-2.93 0h2.12a.185.185 0 00.184-.185V9.006a.185.185 0 00-.184-.186h-2.12a.185.185 0 00-.185.185v1.888c0 .102.083.185.185.185m-2.964 0h2.119a.185.185 0 00.185-.185V9.006a.185.185 0 00-.184-.186h-2.12a.186.186 0 00-.186.186v1.887c0 .102.084.185.186.185m-2.92 0h2.12a.185.185 0 00.184-.185V9.006a.185.185 0 00-.184-.186h-2.12a.185.185 0 00-.185.185v1.888c0 .102.082.185.185.185M23.763 9.89c-.065-.051-.672-.51-1.954-.51-.338.001-.676.03-1.01.087-.248-1.7-1.653-2.53-1.716-2.566l-.344-.199-.226.327c-.284.438-.49.922-.612 1.43-.23.97-.09 1.882.403 2.661-.595.332-1.55.413-1.744.42H.751a.751.751 0 00-.75.748 11.376 11.376 0 00.692 4.062c.545 1.428 1.355 2.48 2.41 3.124 1.18.723 3.1 1.137 5.275 1.137.983.003 1.963-.086 2.93-.266a12.248 12.248 0 003.823-1.389c.98-.567 1.86-1.288 2.61-2.136 1.252-1.418 1.998-2.997 2.553-4.4h.221c1.372 0 2.215-.549 2.68-1.009.309-.293.55-.65.707-1.046l.098-.288Z"/>',
  },
  python: {
    viewBox: '5.5 6.25 111.25 112.75',
    markup:
      '<path fill="#3776AB" d="M 60.510156,6.3979729 C 55.926503,6.4192712 51.549217,6.8101906 47.697656,7.4917229 C 36.35144,9.4962267 34.291407,13.691825 34.291406,21.429223 L 34.291406,31.647973 L 61.103906,31.647973 L 61.103906,35.054223 L 34.291406,35.054223 L 24.228906,35.054223 C 16.436447,35.054223 9.6131468,39.73794 7.4789058,48.647973 C 5.0170858,58.860939 4.9078907,65.233996 7.4789058,75.897973 C 9.3848341,83.835825 13.936449,89.491721 21.728906,89.491723 L 30.947656,89.491723 L 30.947656,77.241723 C 30.947656,68.391821 38.6048,60.585475 47.697656,60.585473 L 74.478906,60.585473 C 81.933857,60.585473 87.885159,54.447309 87.885156,46.960473 L 87.885156,21.429223 C 87.885156,14.162884 81.755176,8.7044455 74.478906,7.4917229 C 69.872919,6.7249976 65.093809,6.3766746 60.510156,6.3979729 z M 46.010156,14.616723 C 48.779703,14.616723 51.041406,16.915369 51.041406,19.741723 C 51.041404,22.558059 48.779703,24.835473 46.010156,24.835473 C 43.23068,24.835472 40.978906,22.558058 40.978906,19.741723 C 40.978905,16.91537 43.23068,14.616723 46.010156,14.616723 z"/>' +
      '<path fill="#FFD43B" d="M 91.228906,35.054223 L 91.228906,46.960473 C 91.228906,56.191228 83.403011,63.960472 74.478906,63.960473 L 47.697656,63.960473 C 40.361823,63.960473 34.291407,70.238956 34.291406,77.585473 L 34.291406,103.11672 C 34.291406,110.38306 40.609994,114.65704 47.697656,116.74172 C 56.184987,119.23733 64.323893,119.68835 74.478906,116.74172 C 81.229061,114.78733 87.885159,110.85411 87.885156,103.11672 L 87.885156,92.897973 L 61.103906,92.897973 L 61.103906,89.491723 L 87.885156,89.491723 L 101.29141,89.491723 C 109.08387,89.491723 111.98766,84.056315 114.69765,75.897973 C 117.49698,67.499087 117.37787,59.422197 114.69765,48.647973 C 112.77187,40.890532 109.09378,35.054223 101.29141,35.054223 L 91.228906,35.054223 z M 76.166406,99.710473 C 78.945884,99.710476 81.197656,101.98789 81.197656,104.80422 C 81.197654,107.63057 78.945881,109.92922 76.166406,109.92922 C 73.396856,109.92922 71.135156,107.63057 71.135156,104.80422 C 71.135158,101.98789 73.396853,99.710473 76.166406,99.710473 z"/>',
  },
  shell: {
    viewBox: '1.5 0 21 24',
    markup:
      '<path fill="#7EE787" d="M21.038 4.9l-7.577-4.498C13.009.134 12.505 0 12 0c-.505 0-1.009.134-1.462.403L2.961 4.9C2.057 5.437 1.5 6.429 1.5 7.503v8.995c0 1.073.557 2.066 1.462 2.603l7.577 4.497C10.991 23.866 11.495 24 12 24c.505 0 1.009-.134 1.461-.402l7.577-4.497c.904-.537 1.462-1.529 1.462-2.603V7.503c0-1.074-.557-2.066-1.462-2.603zM15.17 18.946l.013.646c.001.078-.05.167-.111.198l-.383.22c-.061.031-.111-.007-.112-.085l-.007-.635c-.328.136-.66.169-.872.084-.04-.016-.057-.075-.041-.142l.139-.584c.011-.046.036-.092.069-.121.012-.011.024-.02.036-.026.022-.011.043-.014.062-.006.229.077.521.041.802-.101.357-.181.596-.545.592-.907-.003-.328-.181-.465-.613-.468-.55.001-1.064-.107-1.072-.917-.007-.667.34-1.361.889-1.8l-.007-.652c-.001-.08.048-.168.111-.2l.37-.236c.061-.031.111.007.112.087l.006.653c.273-.109.511-.138.726-.088.047.012.067.076.048.151l-.144.578c-.011.044-.036.088-.065.116-.012.012-.025.021-.038.028-.019.01-.038.013-.057.009-.098-.022-.332-.073-.699.113-.385.195-.52.53-.517.778.003.297.155.387.681.396.7.012 1.003.318 1.01 1.023.007.667-.362 1.411-.928 1.857zm3.973-1.087c0 .06-.008.116-.058.145l-1.916 1.164c-.05.029-.09.004-.09-.056v-.494c0-.06.037-.093.087-.122l1.887-1.129c.05-.029.09-.004.09.056v.436zm1.316-11.062l-7.168 4.427c-.894.523-1.553 1.109-1.553 2.187v8.833c0 .645.26 1.063.66 1.184-.131.023-.264.039-.398.039-.42 0-.833-.114-1.197-.33L3.226 18.64c-.741-.44-1.201-1.261-1.201-2.142V7.503c0-.881.46-1.702 1.201-2.142l7.577-4.498c.363-.216.777-.33 1.197-.33.419 0 .833.114 1.197.33l7.577 4.498c.624.371 1.046 1.013 1.164 1.732-.314-.225-.88-.371-1.541.014z"/>',
  },
  cloud: {
    viewBox: '2.25 3.5 20.75 14.5',
    markup:
      '<defs>' + grad('body', 12, 7, 12, 18, SKY) + grad('base', 6.5, 15.5, 17.5, 15.5, [['0%', '#38BDF8'], ['100%', '#0369A1']]) + '</defs>' +
      '<path d="M7 18a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.6-1.4A4 4 0 0 1 17.5 18Z" fill="url(#__ID__-body)"/>' +
      '<path d="M6.5 15.5h11" stroke="url(#__ID__-base)" stroke-width="2" stroke-linecap="round"/>',
  },
  design: {
    viewBox: '4 5 15 15',
    markup:
      '<defs>' + grad('body', 16, 5, 8.2, 18.8, MAGENTA) + grad('nib', 4, 20, 7.2, 15.8, AMBER) + '</defs>' +
      '<path d="M4 20l1.2-4.2L16 5l3 3L8.2 18.8Z" fill="url(#__ID__-body)"/>' +
      '<path d="M4 20l1.2-4.2 3 3Z" fill="url(#__ID__-nib)"/>' +
      '<path d="M14.5 6.5l3 3" stroke="#F06AD8" stroke-width="1.6"/>',
  },
  office: {
    viewBox: '5 5 14 14',
    markup:
      '<defs>' + grad('r', 8.1, 5, 8.1, 11.2, RED) + grad('g', 15.9, 5, 15.9, 11.2, GREEN) + grad('b', 8.1, 12.8, 8.1, 19, BLUE) + grad('y', 15.9, 12.8, 15.9, 19, AMBER) + '</defs>' +
      '<rect x="5" y="5" width="6.2" height="6.2" rx="1.4" fill="url(#__ID__-r)"/>' +
      '<rect x="12.8" y="5" width="6.2" height="6.2" rx="1.4" fill="url(#__ID__-g)"/>' +
      '<rect x="5" y="12.8" width="6.2" height="6.2" rx="1.4" fill="url(#__ID__-b)"/>' +
      '<rect x="12.8" y="12.8" width="6.2" height="6.2" rx="1.4" fill="url(#__ID__-y)"/>',
  },
}
