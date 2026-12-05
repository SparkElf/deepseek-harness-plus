/**
 * One agent template's detail as an inner page of the agent panel (not a
 * dialog): a back action, a header with the avatar, name, added badge and the
 * add/open action, the duty summary and source line, and an information card
 * rendering the persona preset as Markdown beside its facts. Design-referenced
 * from LobeHub's marketplace detail page.
 *
 * @module @sparkelf/dsh-bot-agent/client/BotTemplateDetail
 */
import { type ReactNode } from 'react'
import {
  Button,
  DetailDocument,
  useDetailDocumentLabels,
  BackLink,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { BotAvatar } from './BotAvatar.tsx'
import { CompositionSection } from './CompositionSection.tsx'
import type { BotTemplate, TemplateCategory, TemplateText } from './templates.ts'
import type { BotLocaleKey } from './locales.ts'
import css from './BotMarket.module.css'

/** Locale key naming each category. */
const CATEGORY_LABEL: Record<TemplateCategory, BotLocaleKey> = {
  coding: 'categoryCoding',
  design: 'categoryDesign',
  research: 'categoryResearch',
  product: 'categoryProduct',
  operations: 'categoryOperations',
  writing: 'categoryWriting',
}

/** Props of the template detail inner page. */
export interface BotTemplateDetailProps {
  template: BotTemplate
  resolveText: (text: TemplateText) => string
  t: (key: BotLocaleKey) => string
  /** Whether the user already copied this template into their own agents. */
  added: boolean
  adding: boolean
  /** The copied bot's id when added; its stored policies then display. */
  botId?: string | undefined
  onAdd: () => void
  onOpenBot: () => void
  onBack: () => void
}

/**
 * Render the template detail inner page.
 * @param props - the template, locale resolvers, added state, and actions.
 * @returns the detail page.
 */
export function BotTemplateDetail(
  { template, resolveText, t, added, adding, botId, onAdd, onOpenBot, onBack }: BotTemplateDetailProps,
): ReactNode {
  const labels = useDetailDocumentLabels({
    title: t('presetSection'), loading: t('loading'), retry: t('retry'),
    copy: t('detailCopy'), copied: t('detailCopied'), codeBlock: t('detailCodeBlock'),
    wrap: t('detailWrap'), unwrap: t('detailUnwrap'), footnotes: t('detailFootnotes'),
  })
  const markdown = [
    `## ${t('fieldIdentity')}`, resolveText(template.preset.identity),
    `## ${t('fieldDuties')}`, resolveText(template.preset.duties),
    `## ${t('fieldWorkStyle')}`, resolveText(template.preset.workStyle),
    `## ${t('fieldReplyStyle')}`, resolveText(template.preset.replyStyle),
    `## ${t('fieldRetrievalSummary')}`, resolveText(template.retrievalSummary),
  ].join('\n\n')

  return (
    <div className={css.detailPage} data-bot-detail={template.id}>
      <BackLink label={t('back')} onClick={onBack} />

      <div className={css.detailHead}>
        <BotAvatar avatar={template.avatar} size={56} />
        <div className={css.detailHeading}>
          <div className={css.detailName}>
            {resolveText(template.name)}
            <span className={added ? css.detailBadgeAdded : css.detailBadge}>{added ? t('added') : t('notAdded')}</span>
          </div>
          <div className={css.detailSummary}>{resolveText(template.summary)}</div>
          <div className={css.detailSource}>
            {t(CATEGORY_LABEL[template.category])} · {t('detailSourceValue')}
          </div>
        </div>
        <div className={css.detailActions}>
          {added
            ? <Button variant="primary" size="sm" onClick={onOpenBot}>{t('openInMine')}</Button>
            : <Button variant="primary" size="sm" disabled={adding} onClick={onAdd}>{adding ? t('adding') : t('addAssistant')}</Button>}
        </div>
      </div>

      <h2 className={css.detailInfoHeading}>{t('detailInfo')}</h2>
      <section className={css.detailInfoCard}>
        <DetailDocument state={{ status: 'found', markdown }} labels={labels} onRetry={() => {}} />
        <dl className={css.detailFacts}>
          <div className={css.detailFact}>
            <dt className={css.detailFactLabel}>{t('detailCategory')}</dt>
            <dd className={css.detailFactValue}>{t(CATEGORY_LABEL[template.category])}</dd>
          </div>
          <div className={css.detailFact}>
            <dt className={css.detailFactLabel}>{t('detailSource')}</dt>
            <dd className={css.detailFactValue}>{t('detailSourceValue')}</dd>
          </div>
        </dl>
      </section>

      <CompositionSection botId={botId} templateId={template.id} t={t} />
    </div>
  )
}
