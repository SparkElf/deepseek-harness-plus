/**
 * The public-market share of the plaza tab: browses the aggregated ClawHub and
 * LobeHub listings (plus the optional skills.sh adapter when configured) in the
 * same row shape as the built-in and personal sections — a category pill row, a semantic file icon, the name with
 * an inline source badge, one description line, and the install action on the
 * row's right edge where the invocation switch sits on installed rows. A
 * source that cannot answer (needs-auth, error, rate-limited) keeps an explicit
 * status row of the same shape naming its state. The merged listing pages
 * continuously at 24 rows across sources through the shared page-number pager,
 * keeping each row's source badge; the head count and category counts stay
 * global. An install posts only after
 * the user confirms the entry's source and risk notice in a dialog. The
 * internal DataOps plaza section renders beside it through the page's slot
 * when that plugin is mounted.
 *
 * The head is one row — title with the global count, the source status chips,
 * and the ordering dropdown at the right edge (LobeHub's sort-control form:
 * glyph, current label, chevron). The ordering re-sorts the merged cross-source
 * list, resets the pager to the first page, and leaves every count and badge
 * untouched; rows missing the active field sort last with a disclosed count.
 * The listing reloads on tab entry and search, so the head carries no manual
 * refresh action.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/MarketSection
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, IconChevronDownOutlineRegular, IconChevronsUpDownOutlineRegular, IconDownloadOutlineRegular, Menu, Modal, Pill } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { SkillApi } from './api.ts'
import type { MarketListing, MarketSkill, MarketSourceId, MarketSourceState } from './api.ts'
import { categoryCounts, classifySkill, type SkillCategory } from './categories.ts'
import { CategoryPill } from './CategoryPill.tsx'
import { ListPager, PAGE_SIZE } from './ListPager.tsx'
import { DEFAULT_MARKET_SORT, MARKET_SORTS, MARKET_SORT_LABEL_KEY, compareMarketSkills, hasSortField, type MarketSort } from './market-sort.ts'
import { SkillFileIcon } from './SkillFileIcon.tsx'
import { Burger } from './mobile.tsx'
import type { SkillCenterLocaleKey } from './locales.ts'
import css from './SkillCenterPage.module.css'

/** Source badge copy keys; the badge also carries the publish capability. */
const SOURCE_LABEL_KEY: Record<MarketSourceId, SkillCenterLocaleKey> = {
  'clawhub': 'market.source.clawhub',
  'lobehub': 'market.source.lobehub',
  'skills-sh': 'market.source.skills-sh',
}

/** Whether a source's market accepts publishing; skills.sh is a read-only index. */
const SOURCE_PUBLISHABLE: Record<MarketSourceId, boolean> = {
  'clawhub': true,
  'lobehub': false,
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

/** The source states that keep an explicit status row beside the listing. */
const BLOCKED_STATES: readonly MarketSourceState[] = ['needs-auth', 'error', 'rate-limited']

/** Props the plaza tab passes to the market section. */
export interface MarketSectionProps {
  /** The page's current search text, shared with every other section. */
  query: string
  /** Translate one skill-center message key. */
  t: (key: SkillCenterLocaleKey, params?: Record<string, unknown>) => string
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
  const [category, setCategory] = useState<SkillCategory | 'all'>('all')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<MarketSort>(DEFAULT_MARKET_SORT)
  const [sortOpen, setSortOpen] = useState(false)
  const listRef = useRef<HTMLUListElement>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      setState({ kind: 'ready', listing: await api.market(query) })
    } catch {
      setState({ kind: 'failed' })
    }
  }, [api, query])

  useEffect(() => { void load() }, [load])

  // A new query, category, or ordering reads the listing from the first page.
  useEffect(() => { setPage(1) }, [query, category, sort])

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

  const toggleDrawer = useCallback(() => { setDrawerOpen(value => !value) }, [])
  const selectAllCategory = useCallback(() => { setCategory('all') }, [])
  const selectCategory = useCallback((value: SkillCategory) => { setCategory(value) }, [])
  const openConfirm = useCallback((skill: MarketSkill) => { setConfirm(skill) }, [])
  const toggleSort = useCallback(() => { setSortOpen(value => !value) }, [])
  const closeSort = useCallback(() => { setSortOpen(false) }, [])
  const selectSort = useCallback((id: string) => { setSort(id as MarketSort); setSortOpen(false) }, [])

  const head = (count: number | null, chips?: ReactNode, sortControl?: ReactNode): ReactNode => (
    <div className={css.marketHead + (chips === undefined ? '' : ' ' + css.marketHeadGrid)} data-market-head>
      <h2 className={css.groupTitle}>
        {t('market.title')}
        {count === null ? null : <span className={css.groupCount}>{count}</span>}
      </h2>
      {chips}
      {sortControl === undefined ? null : <span className={css.marketSort}>{sortControl}</span>}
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
  const classified = listing.skills.map(skill => ({ skill, category: classifySkill({ name: skill.name, description: skill.description }) }))
  const counts = categoryCounts(classified.map(row => row.category))
  const shown = category === 'all' ? classified : classified.filter(row => row.category === category)
  const ordered = [...shown].sort((a, b) => compareMarketSkills(a.skill, b.skill, sort))
  const missing = sort === 'name' ? 0 : ordered.filter(row => !hasSortField(row.skill, sort)).length
  const pageCount = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE))
  const current = Math.min(page, pageCount)
  const paged = ordered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
  const blocked = listing.sources.filter(status => BLOCKED_STATES.includes(status.state))
  const chips = (
    <div className={css.marketSources} data-market-sources>
      {listing.sources.map(status => (
        <span key={status.source} className={css.sourceChip} data-market-source={status.source} data-market-state={status.state}>
          <strong>{t(SOURCE_LABEL_KEY[status.source])}</strong>
          <span>{t(STATE_KEY[status.state])}</span>
          {status.state === 'ok' || status.state === 'stale' ? <span className={css.pillCount}>{countOf(status.source)}</span> : null}
        </span>
      ))}
    </div>
  )
  const sortControl = (
    <Menu
      open={sortOpen}
      onClose={closeSort}
      align="end"
      selectedId={sort}
      selection="check"
      items={MARKET_SORTS.map(id => ({ id, label: t(MARKET_SORT_LABEL_KEY[id]) }))}
      onSelect={selectSort}
      anchor={(
        <button
          type="button"
          className={css.sortTrigger}
          data-market-sort-trigger
          aria-haspopup="listbox"
          aria-expanded={sortOpen}
          aria-label={t('market.sort.label')}
          onClick={toggleSort}
        >
          <IconChevronsUpDownOutlineRegular size={14} />
          <span>{t(MARKET_SORT_LABEL_KEY[sort])}</span>
          <IconChevronDownOutlineRegular size={12} />
        </button>
      )}
    />
  )
  return (
    <section data-market-section>
      {head(listing.skills.length, chips, sortControl)}
      {missing === 0 ? null : <p className={css.sortMissing} role="status" data-market-sort-missing>{t('market.sort.missing', { n: missing })}</p>}
      {notice === null ? null : <p className={css.status} role="status">{notice}</p>}
      {counts.length > 0 ? (
        <Burger open={drawerOpen} onToggle={toggleDrawer} label={t('filter.label')}>
          <div className={css.pills} role="group" aria-label={t('filter.label')} data-market-categories>
            <Pill active={category === 'all'} onClick={selectAllCategory}>{t('filter.all')}</Pill>
            {counts.map(({ category: value, count }) => (
              <CategoryPill
                key={value}
                value={value}
                active={category === value}
                count={count}
                label={t(('category.' + value) as SkillCenterLocaleKey)}
                onSelect={selectCategory}
              />
            ))}
          </div>
        </Burger>
      ) : null}
      {blocked.length === 0 ? null : (
        <ul className={css.cards} data-market-source-rows>
          {blocked.map(status => (
            <li
              key={status.source}
              className={css.row}
              data-market-source={status.source}
              data-market-state={status.state}
              {...status.message === undefined ? {} : { title: status.message }}
            >
              <div className={css.rowMainStatic}>
                <SkillFileIcon name={status.source} category="general" size={40} />
                <span className={css.rowBody}>
                  <span className={css.rowTitleRow}>
                    <span className={css.rowTitle}>{t(SOURCE_LABEL_KEY[status.source])}</span>
                  </span>
                  <span className={css.rowSummary}>{t(STATE_KEY[status.state])}</span>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {shown.length === 0 ? <div className={css.status}>{t('market.empty')}</div> : (
        <>
          <ul className={css.cards} data-market-list ref={listRef}>
            {paged.map(({ skill, category: skillCategory }) => (
              <li key={skill.source + ':' + skill.id} className={css.row} data-market-card={skill.name} data-market-source={skill.source} data-category={skillCategory}>
                <button type="button" className={css.rowMain} onClick={() => { openConfirm(skill) }}>
                  <SkillFileIcon name={skill.name} category={skillCategory} description={skill.description} size={40} />
                  <span className={css.rowBody}>
                    <span className={css.rowTitleRow}>
                      <span className={css.rowTitle}>{skill.displayName ?? skill.name}</span>
                      <span className={css.marketBadge} data-market-badge={skill.source}>
                        {t(SOURCE_LABEL_KEY[skill.source])}
                        <span className={css.marketBadgeCapability}>{SOURCE_PUBLISHABLE[skill.source] ? t('market.publishable') : t('market.readOnly')}</span>
                      </span>
                    </span>
                    <span className={css.rowSummary}>{skill.description ?? ''}</span>
                  </span>
                </button>
                <div className={css.rowEnd}>
                  <Button variant="outline" size="sm" icon={<IconDownloadOutlineRegular size={14} />} disabled={busy} onClick={() => { openConfirm(skill) }}>
                    {t('market.install')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <ListPager page={current} pageCount={pageCount} t={t} onPageChange={setPage} listRef={listRef} />
        </>
      )}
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
