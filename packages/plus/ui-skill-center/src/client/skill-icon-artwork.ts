/**
 * The skill logo artwork is shared with the bot scope selector through
 * ui-primitives; this module re-exports it so the skill center and the
 * primitives renderer draw from one source.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/skill-icon-artwork
 */
export {
  SKILL_LOGO_ARTWORK,
  type SkillLogoArtwork,
  type SkillLogoKind,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
