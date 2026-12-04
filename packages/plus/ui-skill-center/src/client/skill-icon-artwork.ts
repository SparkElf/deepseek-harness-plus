/**
 * Multi-tone logo-style artwork for the functional skill icons: the graphic
 * body itself carries the colors (brand-logo thinking, like the connector
 * marks and the DSH file icons), with no background block — the mark stands
 * directly on the row surface. Every path is an original drawing in the
 * 24×24 viewBox; the tones are sampled from the product palette the file
 * artwork and the avatar catalog already use.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/skill-icon-artwork
 */

/** The functional kinds drawn as multi-tone logos instead of file artwork. */
export type SkillLogoKind =
  | 'chart' | 'cloud' | 'search' | 'shield' | 'design'
  | 'office' | 'form' | 'book' | 'plugin' | 'layout' | 'memory'

/** Inner SVG markup per kind; no ids, gradients, or background rect. */
export const SKILL_LOGO_ARTWORK: Record<SkillLogoKind, string> = {
  book:
    '<path d="M3 5.5c3-1.2 6-1.2 9 0v13c-3-1.2-6-1.2-9 0Z" fill="#0072F5"/>' +
    '<path d="M12 5.5c3-1.2 6-1.2 9 0v13c-3-1.2-6-1.2-9 0Z" fill="#519FF8"/>' +
    '<path d="M5.5 9.2h4M5.5 12.2h4" stroke="#CFE4FF" stroke-width="1.3" stroke-linecap="round"/>' +
    '<path d="M14.5 9.2h4M14.5 12.2h4" stroke="#E8F4FF" stroke-width="1.3" stroke-linecap="round"/>' +
    '<path d="M12 5.5v13" stroke="#0050B0" stroke-width="1.4"/>',
  memory:
    '<path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6Z" fill="#0072F5"/>' +
    '<ellipse cx="12" cy="6" rx="8" ry="3" fill="#519FF8"/>' +
    '<path d="M4 11.5c0 1.7 3.6 3 8 3s8-1.3 8-3M4 16c0 1.7 3.6 3 8 3s8-1.3 8-3" stroke="#9AD1FF" stroke-width="1.4" fill="none"/>',
  plugin:
    '<path d="M9 3v4M15 3v4" stroke="#777777" stroke-width="2" stroke-linecap="round"/>' +
    '<path d="M7 7h10v3.5a5 5 0 0 1-10 0Z" fill="#FF9927"/>' +
    '<path d="M12 15.5v2.5c0 1.6-1.6 2.5-3.2 2.5" stroke="#EC5E41" stroke-width="2" fill="none" stroke-linecap="round"/>',
  chart:
    '<rect x="5" y="12" width="3.4" height="7" rx="1" fill="#2FA28A"/>' +
    '<rect x="10.3" y="7.5" width="3.4" height="11.5" rx="1" fill="#0072F5"/>' +
    '<rect x="15.6" y="10" width="3.4" height="9" rx="1" fill="#FF9927"/>' +
    '<path d="M4 20.5h16" stroke="#777777" stroke-width="1.4" stroke-linecap="round"/>',
  layout:
    '<path d="M5 3h10l4 4v14H5Z" fill="#519FF8"/>' +
    '<path d="M15 3v4h4Z" fill="#0050B0"/>' +
    '<rect x="7.5" y="10" width="4" height="4" rx="1" fill="#E8F4FF"/>' +
    '<rect x="13" y="10" width="3.5" height="2" rx="0.8" fill="#FF9927"/>' +
    '<rect x="13" y="13.5" width="3.5" height="4" rx="0.8" fill="#2FA28A"/>',
  form:
    '<path d="M5 3h14v18H5Z" fill="#519FF8"/>' +
    '<path d="M8 7.5h8M8 11h8" stroke="#E8F4FF" stroke-width="1.6" stroke-linecap="round"/>' +
    '<rect x="8" y="14.5" width="3" height="3" rx="0.8" fill="#62C473"/>' +
    '<path d="M8.7 16l0.8 0.8 1.6-1.6" stroke="#EFFFF4" stroke-width="1.1" fill="none" stroke-linecap="round"/>' +
    '<path d="M13 16h3" stroke="#E8F4FF" stroke-width="1.6" stroke-linecap="round"/>',
  search:
    '<circle cx="10.5" cy="10.5" r="5.5" fill="#9AD1FF"/>' +
    '<circle cx="10.5" cy="10.5" r="5.5" stroke="#0072F5" stroke-width="2.4" fill="none"/>' +
    '<path d="M14.6 14.6L20 20" stroke="#0050B0" stroke-width="2.6" stroke-linecap="round"/>',
  shield:
    '<path d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6Z" fill="#62C473"/>' +
    '<path d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10Z" fill="#2FA28A"/>' +
    '<path d="M8.8 11.8l2.2 2.2 4.2-4.2" stroke="#EFFFF4" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  cloud:
    '<path d="M7 18a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.6-1.4A4 4 0 0 1 17.5 18Z" fill="#519FF8"/>' +
    '<path d="M6.5 15.5h11" stroke="#0072F5" stroke-width="2" stroke-linecap="round"/>',
  design:
    '<path d="M4 20l1.2-4.2L16 5l3 3L8.2 18.8Z" fill="#E34BA9"/>' +
    '<path d="M4 20l1.2-4.2 3 3Z" fill="#FF9927"/>' +
    '<path d="M14.5 6.5l3 3" stroke="#BD54C6" stroke-width="1.6"/>',
  office:
    '<rect x="5" y="5" width="6.2" height="6.2" rx="1.4" fill="#EC5E41"/>' +
    '<rect x="12.8" y="5" width="6.2" height="6.2" rx="1.4" fill="#62C473"/>' +
    '<rect x="5" y="12.8" width="6.2" height="6.2" rx="1.4" fill="#0072F5"/>' +
    '<rect x="12.8" y="12.8" width="6.2" height="6.2" rx="1.4" fill="#FF9927"/>',
}
