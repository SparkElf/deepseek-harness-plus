/**
 * One skill's detail as an inner page of the skill panel (not a dialog): a back
 * action, a header with the semantic icon, name, status badge and actions, the
 * description and source line, and an information card rendering the skill's
 * own SKILL.md as Markdown beside its facts. Design-referenced from LobeHub's
 * marketplace detail page.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillDetail
 */
import { useEffect, useState, type ReactNode } from 'react'
import {
  Button,
  DetailDocument,
  detailDocumentState,
  useDetailDocumentLabels,
  IconChevronLeftOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './SkillCenterPage.module.css'
import { SkillFileIcon } from './SkillFileIcon.tsx'
import type { SkillCategory } from './categories.ts'
import type { SkillApi, SkillEntry } from './api.ts'
import { canSubmit, type PlazaShare } from './plaza.ts'
import type { SkillCenterLocaleKey } from './locales.ts'

/** The detail page's read of the skill body. */
type BodyRead =
  | { status: 'loading' }
  | { status: 'ready'; markdown: string | undefined }
  | { status: 'error'; message: string }

/** Props of the skill detail inner page. */
export interface SkillDetailProps {
  skill: SkillEntry
  category: SkillCategory
  api: SkillApi
  cwd: string | undefined
  t: (key: SkillCenterLocaleKey) => string
  share: PlazaShare
  shareBusy: boolean
  shareDisabled: boolean
  onBack: () => void
  onToggle: (skill: SkillEntry, enabled: boolean) => void
  onDelete: (skill: SkillEntry) => void
  onShare: (skill: SkillEntry) => void
  onUnshare: (skill: SkillEntry, id: number) => void
}

/**
 * Render the skill detail inner page.
 * @param props - the skill, its category, the API client, viewing context, share state, and actions.
 * @returns the detail page.
 */
export function SkillDetail({
  skill, category, api, cwd, t, share, shareBusy, shareDisabled, onBack, onToggle, onDelete, onShare, onUnshare,
}: SkillDetailProps): ReactNode {
  const [read, setRead] = useState<BodyRead>({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    setRead({ status: 'loading' })
    void api.content(skill.name, skill.path, cwd)
      .then((payload) => { if (!cancelled) setRead({ status: 'ready', markdown: payload.content }) })
      .catch((error: unknown) => {
        if (!cancelled) setRead({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => { cancelled = true }
  }, [api, skill.name, skill.path, cwd])

  const labels = useDetailDocumentLabels({
    title: t('detail.content'), loading: t('content.loading'), retry: t('detail.retry'),
    copy: t('detail.copy'), copied: t('detail.copied'), codeBlock: t('detail.codeBlock'),
    wrap: t('detail.wrap'), unwrap: t('detail.unwrap'), footnotes: t('detail.footnotes'),
  })

  const shareLabel = share.status === 'approved' ? t('plaza.statusApproved')
    : share.status === 'pending' ? t('plaza.statusPending')
      : share.status === 'rejected' ? t('plaza.statusRejected') : t('plaza.statusLocal')
  const deletable = skill.path !== undefined && skill.linked !== true
  const facts: { key: SkillCenterLocaleKey; value: string }[] = []
  if (skill.whenToUse !== undefined) facts.push({ key: 'detail.whenToUse', value: skill.whenToUse })
  facts.push({ key: 'detail.category', value: t(('category.' + category) as SkillCenterLocaleKey) })
  facts.push({ key: 'detail.source', value: skill.level })
  if (skill.provider !== undefined) facts.push({ key: 'detail.provider', value: skill.provider })
  if (skill.path !== undefined) facts.push({ key: 'detail.path', value: skill.path })

  return (
    <div className={css.detailPage} data-skill-detail={skill.name}>
      <button type="button" className={css.detailBack} aria-label={t('detail.back')} onClick={onBack}>
        <IconChevronLeftOutlineRegular size={18} />
      </button>

      <div className={css.detailPageHead}>
        <SkillFileIcon name={skill.name} category={category} description={skill.description} size={56} />
        <div className={css.detailPageHeading}>
          <div className={css.detailPageName}>
            {skill.i18n?.title ?? skill.name}
            <span className={css.plazaBadge + ' ' + (share.status === 'approved' ? css.plazaBadgeApproved : share.status === 'rejected' ? css.plazaBadgeRejected : share.status === 'pending' ? css.plazaBadgePending : css.plazaBadgeLocal)}>
              {shareLabel}
            </span>
          </div>
          <div className={css.detailPageSummary}>{skill.i18n?.summary ?? skill.description}</div>
          <div className={css.detailPageSource}>{t('detail.source')}: {skill.level}{skill.provider === undefined ? '' : ' · ' + skill.provider}</div>
        </div>
        <div className={css.detailPageActions}>
          <button
            type="button"
            className={skill.modelInvocable ? css.switch + ' ' + css.switchOn : css.switch}
            aria-label={skill.modelInvocable ? t('skill.disabled') : t('skill.enabled')}
            aria-pressed={skill.modelInvocable}
            onClick={() => { onToggle(skill, !skill.modelInvocable) }}
          />
          {canSubmit(share.status) ? (
            <Button variant="primary" size="sm" disabled={shareBusy || shareDisabled} onClick={() => { onShare(skill) }}>
              {share.status === 'rejected' ? t('plaza.resubmit') : t('plaza.share')}
            </Button>
          ) : null}
          {share.sharedByMe && share.record !== undefined ? (
            <Button size="sm" disabled={shareBusy} onClick={() => { if (share.record !== undefined) onUnshare(skill, share.record.id) }}>{t('plaza.unshare')}</Button>
          ) : null}
          {deletable ? (
            <Button variant="outline" size="sm" onClick={() => { onDelete(skill) }}>{t('action.delete')}</Button>
          ) : null}
        </div>
      </div>

      <h2 className={css.infoHeading}>{t('detail.info')}</h2>
      <section className={css.infoCard}>
        <DetailDocument state={detailDocumentState(read)} labels={labels} onRetry={() => {
          setRead({ status: 'loading' })
          void api.content(skill.name, skill.path, cwd)
            .then((payload) => { setRead({ status: 'ready', markdown: payload.content }) })
            .catch((error: unknown) => { setRead({ status: 'error', message: error instanceof Error ? error.message : String(error) }) })
        }} />
        <dl className={css.detailFacts}>
          {facts.map(item => (
            <div className={css.detailFact} key={item.key}>
              <dt className={css.detailFactLabel}>{t(item.key)}</dt>
              <dd className={css.detailFactValue}>{item.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  )
}
