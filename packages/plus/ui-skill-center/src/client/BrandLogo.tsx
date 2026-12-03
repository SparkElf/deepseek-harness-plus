/**
 * One connector's brand mark: the vendor logo from `@lobehub/icons` (MIT) on
 * the market's dark tile, or a self-written monogram tile for vendors the icon
 * set does not carry. The tile recipe (dark fill, hairline, quarter radius)
 * matches the skill avatar tile so both markets read as one surface.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/BrandLogo
 */
import type { ComponentType, ReactNode } from 'react'
import {
  siCaldotcom,
  siClickup,
  siConfluence,
  siDiscord,
  siDropbox,
  siFigma,
  siGmail,
  siGooglecalendar,
  siJira,
  siLinear,
  siSlack,
  siTelegram,
  siWechat,
  siWhatsapp,
  siX,
  siYoutube,
  siZoom,
} from 'simple-icons'
// Per-brand Mono entries: the aggregate index and each brand index re-export
// avatar wrappers that pull `antd-style`, a dependency this plugin does not
// carry. The Mono marks themselves are plain SVG components.
import Anthropic from '@lobehub/icons/es/Anthropic/components/Mono'
import Aws from '@lobehub/icons/es/Aws/components/Mono'
import Azure from '@lobehub/icons/es/Azure/components/Mono'
import Cloudflare from '@lobehub/icons/es/Cloudflare/components/Mono'
import Github from '@lobehub/icons/es/Github/components/Mono'
import Google from '@lobehub/icons/es/Google/components/Mono'
import Microsoft from '@lobehub/icons/es/Microsoft/components/Mono'
import Notion from '@lobehub/icons/es/Notion/components/Mono'
import OpenAI from '@lobehub/icons/es/OpenAI/components/Mono'
import Tencent from '@lobehub/icons/es/Tencent/components/Mono'
import TencentCloud from '@lobehub/icons/es/TencentCloud/components/Mono'
import css from './SkillCenterPage.module.css'

/** One brand mark: a component, a CC0 path, or neither (monogram fallback). */
interface BrandMark {
  /** Lowercase needles matched against id, name, and vendor. */
  needles: readonly string[]
  /** Exact catalogue ids matched before the needles. */
  ids?: readonly string[]
  /** A provider mark from `@lobehub/icons` (MIT). */
  Icon?: ComponentType<{ size?: number }>
  /** A brand path from `simple-icons` (CC0-1.0), drawn in its brand color. */
  path?: string
  /** The brand color hex without the leading hash. */
  hex?: string
}

/** The brand marks this module maps; the first match wins. */
const BRAND_MARKS: readonly BrandMark[] = [
  { needles: ['gmail'], path: siGmail.path, hex: siGmail.hex },
  { needles: ['google calendar', 'googlecalendar'], path: siGooglecalendar.path, hex: siGooglecalendar.hex },
  { needles: ['slack'], path: siSlack.path, hex: siSlack.hex },
  { needles: ['linear'], path: siLinear.path, hex: siLinear.hex },
  { needles: ['jira'], path: siJira.path, hex: siJira.hex },
  { needles: ['youtube'], path: siYoutube.path, hex: siYoutube.hex },
  { needles: ['whatsapp'], path: siWhatsapp.path, hex: siWhatsapp.hex },
  { needles: ['twitter', 'x.com'], ids: ['x'], path: siX.path, hex: siX.hex },
  { needles: ['wechat', 'weixin'], path: siWechat.path, hex: siWechat.hex },
  { needles: ['clickup'], path: siClickup.path, hex: siClickup.hex },
  { needles: ['cal.com', 'caldotcom'], path: siCaldotcom.path, hex: siCaldotcom.hex },
  { needles: ['figma'], path: siFigma.path, hex: siFigma.hex },
  { needles: ['confluence'], path: siConfluence.path, hex: siConfluence.hex },
  { needles: ['dropbox'], path: siDropbox.path, hex: siDropbox.hex },
  { needles: ['zoom'], path: siZoom.path, hex: siZoom.hex },
  { needles: ['discord'], path: siDiscord.path, hex: siDiscord.hex },
  { needles: ['telegram'], path: siTelegram.path, hex: siTelegram.hex },
  { needles: ['notion'], Icon: Notion },
  { needles: ['github'], Icon: Github },
  { needles: ['google'], Icon: Google },
  { needles: ['microsoft', 'outlook', 'office'], Icon: Microsoft },
  { needles: ['tencent-cloud', 'tencentcloud'], Icon: TencentCloud },
  { needles: ['tencent'], Icon: Tencent },
  { needles: ['cloudflare'], Icon: Cloudflare },
  { needles: ['aws', 'amazon'], Icon: Aws },
  { needles: ['azure'], Icon: Azure },
  { needles: ['openai'], Icon: OpenAI },
  { needles: ['anthropic', 'claude'], Icon: Anthropic },
]

/** Props of one brand mark. */
export interface BrandLogoProps {
  /** Catalogue id, matched before the display text. */
  id: string
  /** Display name; its first character seeds the monogram fallback. */
  name: string
  /** Vendor text, matched alongside the id and name. */
  vendor?: string | undefined
  /** Tile edge length in pixels. */
  size: number
}

/**
 * Render the brand tile.
 * @param props - the connector identity and the tile edge size.
 * @returns the logo tile, or a monogram tile when no brand icon matches.
 */
export function BrandLogo({ id, name, vendor, size }: BrandLogoProps): ReactNode {
  const haystack = [id, name, vendor ?? ''].join(' ').toLowerCase()
  const brand = BRAND_MARKS.find(entry =>
    entry.ids?.includes(id) === true || entry.needles.some(needle => haystack.includes(needle)))
  const Icon = brand?.Icon
  const glyph = Math.round(size * 0.6)
  return (
    <span
      className={css.brandTile}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.25) }}
      data-brand-logo={id}
      data-brand-kind={Icon !== undefined ? 'icon' : brand?.path !== undefined ? 'path' : 'monogram'}
      aria-hidden="true"
    >
      {Icon !== undefined ? <Icon size={glyph} /> : brand?.path !== undefined ? (
        <svg width={glyph} height={glyph} viewBox="0 0 24 24" aria-hidden="true">
          <path d={brand.path} fill={`#${brand.hex}`} />
        </svg>
      ) : (
        <span className={css.brandMonogram} style={{ fontSize: Math.round(size * 0.42) }}>{name.slice(0, 1)}</span>
      )}
    </span>
  )
}
