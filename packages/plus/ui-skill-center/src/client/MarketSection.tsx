/**
 * The public-market share of the plaza tab: browses the aggregated ClawHub and
 * optional skills.sh listings, and installs one entry only after the user
 * confirms its source and risk notice in a dialog. The internal DataOps plaza
 * section renders beside it through the page's slot when that plugin is mounted.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/MarketSection
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, IconDownloadOutlineRegular, IconRefreshOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { SkillApi } from './api.ts'
import type { MarketListing, MarketSkill, MarketSourceId, MarketSourceState } from './api.ts'
import type { SkillCenterLocaleKey } from './locales.ts'
import css from './SkillCenterPage.module.css'

/** Source badge copy keys; the badge also carries the publish capability. */
const SOURCE_LABEL_KEY: Record<MarketSourceId, SkillCenterLocaleKey> = {
  'clawhub': 'market.source.clawhub',
  'skills-sh': 'market.source.skills-sh',
}

/** Whether a source's market accepts publishing; skills.sh is a read-only index. */
const SOURCE_PUBLISHABLE: Record<MarketSourceId, boolean> = {
  'clawhub': true,
  'skills-sh': false,
}

/** The status copy key for one source state. */
const STATE_KEY: Record<MarketSourceState, SkillCenterLocaleKey> = {
  'ok': 'market.sourceOk',
  'stale': 'market.sourceStale',
  'error': 'market.sourceError',
  'needs-auth': 'market.needsAuth',
  'rate-limited': 'market.sourceRateLimited',
}

/** Props the plaza tab passes to the market section. */
export interface MarketSectionProps {
  /** The page's current search text, shared with every other section. */
  query: string
  /** Translate one skill-center message key. */
  t: (key: SkillCenterLocaleKey) => string
  /** Reload the local skill list after an install landed. */
  onInstalled: () => void
}

/**
 * Browse and install public-market skills.
 * @param props - the shared query, the translator, and the install callback.
 * @returns the market section.
 */
export function MarketSection({ query, t, onInstalled }: MarketSectionProps): ReactNode {
  const api = useMemo(() => new SkillApi(), [])
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'ready'; listing: MarketListing } | { kind: 'failed' }>({ kind: 'loading' })
  const [confirm, setConfirm] = useState<MarketSkill | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setState({ kind: 'ready', listing: await api.market(query) })
    } catch {
      setState({ kind: 'failed' })
    }
  }, [api, query])

  useEffect(() => { void load() }, [load])

  const install = async (): Promise<void> => {
    if (confirm === null || busy) return
    setBusy(true)
    setNotice(null)
    try {
      await api.marketInstall({ source: confirm.source, id: confirm.id, confirmed: true })
      setNotice(t('market.installed'))
      setConfirm(null)
      onInstalled()
      await load()
    } catch {
      setNotice(t('market.installFailed'))
    } finally {
      setBusy(false)
    }
  }

  const head = (count: number | null): ReactNode => (
    <div className={css.marketHead}>
      <h2 className={css.groupTitle}>
        {t('market.title')}
        {count === null ? null : <span className={css.groupCount}>{count}</span>}
      </h2>
      <button type="button" className={css.iconButton} aria-label={t('market.refresh')} title={t('market.refresh')} onClick={() => { void load() }}>
        <IconRefreshOutlineRegular size={14} />
      </button>
    </div>
  )

  if (state.kind === 'loading') return <section data-market-section>{head(null)}<div className={css.status}>{t('state.loading')}</div></section>
  if (state.kind === 'failed') {
    return (
      <section data-market-section>
        {head(null)}
        <div className={css.status} role="alert">
          {t('market.failed')}
          <Button variant="outline" size="sm" onClick={() => { void load() }}>{t('market.retry')}</Button>
        </div>
      </section>
    )
  }

  const { listing } = state
  const countOf = (source: MarketSourceId): number => listing.skills.filter(skill => skill.source === source).length
  return (
    <section data-market-section>
      {head(listing.skills.length)}
      <div className={css.marketSources} data-market-sources>
        {listing.sources.map(status => (
          <span key={status.source} className={css.sourceChip} data-market-source={status.source} data-market-state={status.state}>
            <strong>{t(SOURCE_LABEL_KEY[status.source])}</strong>
            <span>{t(STATE_KEY[status.state])}</span>
            {status.state === 'ok' || status.state === 'stale' ? <span className={css.pillCount}>{countOf(status.source)}</span> : null}
          </span>
        ))}
      </div>
      {notice === null ? null : <p className={css.status} role="status">{notice}</p>}
      {listing.skills.length === 0 ? <div className={css.status}>{t('market.empty')}</div> : null}
      <ul className={css.cards}>
        {listing.skills.map(skill => (
          <li key={skill.source + ':' + skill.id} className={css.marketCard} data-market-card={skill.name} data-market-source={skill.source}>
            <div className={css.marketCardTop}>
              <span className={css.marketName}>{skill.displayName ?? skill.name}</span>
              <span className={css.marketBadge} data-market-badge={skill.source}>
                {t(SOURCE_LABEL_KEY[skill.source])}
                <span className={css.marketBadgeCapability}>{SOURCE_PUBLISHABLE[skill.source] ? t('market.publishable') : t('market.readOnly')}</span>
              </span>
            </div>
            {skill.origin === undefined ? null : <div className={css.marketOrigin}>{skill.origin}</div>}
            <div className={css.marketDesc}>{skill.description ?? ''}</div>
            <div className={css.marketMeta}>
              {skill.installs === undefined ? null : <span>{t('market.installs')} {skill.installs}</span>}
              {skill.tags.map(tag => <span key={tag} className={css.mark}>{tag}</span>)}
            </div>
            <div className={css.marketEnd}>
              <Button variant="outline" size="sm" icon={<IconDownloadOutlineRegular size={14} />} disabled={busy} onClick={() => { setConfirm(skill) }}>
                {t('market.install')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Modal
        open={confirm !== null}
        onClose={() => { if (!busy) setConfirm(null) }}
        title={t('market.confirmTitle')}
        closeLabel={t('action.close')}
        className={css.dialog as string}
        footer={(
          <>
            <Button variant="outline" disabled={busy} onClick={() => { setConfirm(null) }}>{t('action.cancel')}</Button>
            <Button variant="primary" disabled={busy} data-market-confirm onClick={() => { void install() }}>{t('market.confirm')}</Button>
          </>
        )}
      >
        {confirm === null ? null : (
          <div className={css.form} data-market-confirm-dialog>
            <div className={css.marketConfirmRow}><strong>{confirm.displayName ?? confirm.name}</strong></div>
            <div className={css.marketConfirmRow}>
              {t('market.source')}：{t(SOURCE_LABEL_KEY[confirm.source])}
              <span className={css.marketBadgeCapability}>{SOURCE_PUBLISHABLE[confirm.source] ? t('market.publishable') : t('market.readOnly')}</span>
            </div>
            {confirm.origin === undefined ? null : <div className={css.marketConfirmRow}>{t('market.origin')}：{confirm.origin}</div>}
            {confirm.url === undefined ? null : <div className={css.marketConfirmRow}><a href={confirm.url} target="_blank" rel="noreferrer">{confirm.url}</a></div>}
            <p className={css.riskWarning} role="alert">{t('market.riskWarning')}</p>
            {confirm.risk?.suspicious === true || confirm.risk?.verdict === 'suspicious' ? <p className={css.riskWarning} role="alert">{t('market.riskSuspicious')}</p> : null}
            <p className={css.marketOverwriteHint}>{t('market.overwriteHint')}</p>
          </div>
        )}
      </Modal>
    </section>
  )
}
