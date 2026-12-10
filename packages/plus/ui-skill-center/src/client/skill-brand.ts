/**
 * Brand-logo resolution for skill rows: a name-token needle table that maps a
 * skill to the brand it integrates or operates, plus the brand logo assets the
 * skill center renders when no served artwork answers.
 *
 * The brand needles run before the shared semantic resolver's description pass,
 * so a connector skill whose routing description mentions documents or sheets
 * (DingTalk, Feishu, WeCom) keeps its brand logo instead of a file badge. The
 * table is owned here in the skill center; the shared ui-primitives resolver and
 * the bot scope selector read their own name/description needles unchanged.
 *
 * Brand logos are trademarks of their owners, used nominatively to identify the
 * integration; see icon-library/manifest.json for per-asset source and license.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/skill-brand
 */
import deepseek from './assets/brands/deepseek.svg'
import dingtalk from './assets/brands/dingtalk.svg'
import docker from './assets/brands/docker.svg'
import egoLite from './assets/brands/ego-lite.svg'
import feishu from './assets/brands/feishu.svg'
import github from './assets/brands/github.svg'
import linear from './assets/brands/linear.svg'
import notion from './assets/brands/notion.svg'
import obsidian from './assets/brands/obsidian.svg'
import python from './assets/brands/python.svg'
import tencentDocs from './assets/brands/tencent-docs.svg'
import tencentMeeting from './assets/brands/tencent-meeting.svg'
import wechat from './assets/brands/wechat.svg'
import wecom from './assets/brands/wecom.svg'

/** A brand the skill center can draw a logo for. */
export type SkillBrand =
  | 'ego-lite' | 'dingtalk' | 'feishu' | 'wecom' | 'tencent-meeting' | 'tencent-docs'
  | 'notion' | 'linear' | 'github' | 'docker' | 'python' | 'obsidian' | 'wechat' | 'deepseek'

/** The brand logo asset URL for every brand, served through the package asset route. */
export const BRAND_ASSETS: Record<SkillBrand, string> = {
  'ego-lite': egoLite,
  dingtalk,
  feishu,
  wecom,
  'tencent-meeting': tencentMeeting,
  'tencent-docs': tencentDocs,
  notion,
  linear,
  github,
  docker,
  python,
  obsidian,
  wechat,
  deepseek,
}

/**
 * The ordered brand needle table, first match wins. Needles are lowercase name
 * substrings (English ids and the Chinese product names). Connector brands lead
 * so the description-needle misjudgment is fixed at the name pass; the remaining
 * brands answer any skill named for the product it integrates.
 */
const BRAND_NEEDLES: readonly (readonly [SkillBrand, readonly string[]])[] = [
  ['ego-lite', ['ego-browser', 'ego-lite', 'ego']],
  ['dingtalk', ['dingtalk', '钉钉']],
  ['feishu', ['feishu', 'lark', '飞书']],
  ['wecom', ['wecom', '企微', '企业微信']],
  ['tencent-meeting', ['tencent-meeting', '腾讯会议']],
  ['tencent-docs', ['tencent-docs', '腾讯文档']],
  ['notion', ['notion']],
  ['linear', ['linear']],
  ['github', ['github']],
  ['docker', ['docker']],
  ['python', ['python']],
  ['obsidian', ['obsidian']],
  ['wechat', ['wechat', '微信']],
  ['deepseek', ['deepseek']],
]

/**
 * Resolve the brand a skill name carries, before any description needle.
 * @param name - the skill name; matching is lowercase substring.
 * @returns the brand id, or undefined when the name carries no brand token.
 */
export function skillBrand(name: string): SkillBrand | undefined {
  const lower = name.toLowerCase()
  for (const [brand, needles] of BRAND_NEEDLES) {
    if (needles.some(needle => lower.includes(needle))) return brand
  }
  return undefined
}