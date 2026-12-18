/**
 * Skill center page. Browses the loaded skills as a market: semantic file icons,
 * source groups with a six-row preview and view-all, a text category filter, and a
 * local-first search that also offers to add a pasted GitHub repository. Complete
 * lists page at 24 rows through one shared page-number pager. Each
 * row toggles model invocation and carries an overflow menu with the plaza
 * publish/unshare, detail, and delete actions; a deletion asks for confirmation
 * in a dialog and reports a failure to the app-wide notice overlay. The detail
 * inner page carries the package preview, the skill's facts, and its actions.
 *
 * Rows carry semantic file icons (document artwork or a functional glyph
 * tile), the filter pills are text plus count, and the column opens flush
 * after the sidebar. Design-referenced from LobeHub's skill market with
 * original components, glyphs, and copy; no LobeHub application code is copied.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillCenterPage
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Button,
  CardGrid,
  FileTypeIcon,
  IconChevronRightOutlineRegular,
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
  IconSearchOutlineRegular,
  Input,
  Modal,
  Pill,
  StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { TextSearchIndex, type SearchKeys } from '@deepseek-ai/dsh-util-text-search'
import type { PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from './slot-contract.ts'
import css from './SkillCenterPage.module.css'
import { CloseGlyph } from './glyphs.tsx'
import { CategoryPill } from './CategoryPill.tsx'
import { ListPager, PAGE_SIZE } from './ListPager.tsx'
import { SkillRow } from './SkillRow.tsx'
import { SkillDetail } from './SkillDetail.tsx'
import { MarketSection } from './MarketSection.tsx'
import { Burger, SafeArea, TabBar } from './mobile.tsx'
import {
  categoryCounts, classifySkill, parseGitHubRepo, sourceLabelKey, sourcePathKey,
  type SkillCategory,
} from './categories.ts'
import { SkillApi, type ListPayload, type SkillEntry, type TranslationProgress } from './api.ts'
import { BUNDLED_LEVEL } from './api.ts'
import type { SkillCenterLocaleKey } from './locales.ts'
import { PlazaUnavailableError, type PlazaSkill } from './api.ts'
import { shareOf } from './plaza.ts'
import {
  allowedVisibilities, ownDepartment, readAccountIdentity, readSavedScope,
  sanitizeChoice, scopeRole, scopeStorageKey, writeSavedScope,
  type Department, type PlazaVisibility, type ReviewScope,
} from './scope.ts'

/** What the panel needs from its slot: the dictionary resolver. */
export interface SkillCenterPageProps {
  t(key: SkillCenterLocaleKey, params?: Record<string, unknown>): string
}

/** What the panel reports to the app-wide deletion notice. */
export interface SkillCenterInjected {
  /** Report one failed deletion; the `shell.overlay` entry shows it as a warning banner. */
  reportDeleteFailure: (message: string) => void
}

/** One workspace row as the root seat publishes it. */
interface WorkspaceRow {
  readonly path: string
  readonly sessionIds: readonly string[]
}

/**
 * The root seat `ui-workspace` publishes through `slots.provideRoot`.
 *
 * Declared structurally rather than imported: the seat's owning package is not a
 * dependency of this one, and the panel only needs the row fields it reads.
 */
type WorkspaceSeat = (selector: (snapshot: { items: readonly WorkspaceRow[] }) => readonly WorkspaceRow[]) => readonly WorkspaceRow[]

/** Client-side group shape, as the list route serves it. */
interface Group {
  key: string
  title: string
  skills: SkillEntry[]
}

/** One skill carrying its source group and resolved market category. */
type TabSkill = SkillEntry & { groupKey: string; category: SkillCategory }

/** The three top-level sections of the page. */
type SkillCenterTab = 'builtin' | 'personal' | 'plaza'

/** Group preview cap (2×3) per the design reference; complete lists page at PAGE_SIZE. */
const PREVIEW_LIMIT = 6
/** Keystroke settle delay before the query applies. */
const DEBOUNCE_MS = 250

/** How the panel is currently showing the list. */
type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; payload: ListPayload }
  | { kind: 'failed'; message: string }

/** Search keys: name and translated title fuzzily, routing text and path as substrings. */
function skillKeys(skill: SkillEntry): SearchKeys {
  return {
    fuzzy: [skill.name, skill.i18n?.title],
    substring: [skill.summary, skill.description, skill.i18n?.description, skill.whenToUse, skill.path],
  }
}

/**
 * One labelled create-form field.
 * @param props - the field's label and the control it wraps.
 * @returns the labelled field.
 */
function DraftField({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <div className={css.field}>
      <span className={css.fieldLabel}>{label}</span>
      {children}
    </div>
  )
}

/** One source group's render inputs. */
interface SkillGroupSectionProps {
  group: Group
  expanded: boolean
  t: (key: SkillCenterLocaleKey, params?: Record<string, unknown>) => string
  onToggle: (key: string) => void
  renderRow: (skill: SkillEntry, category: SkillCategory, groupKey: string) => ReactNode
}

/**
 * Render one source group with its preview/expand toggle. The expanded list
 * pages at PAGE_SIZE; collapsing returns to the preview and resets the page.
 * @param props - the group, expansion state, translator, toggle, and row renderer.
 * @returns the group section.
 */
function SkillGroupSection({ group, expanded, t, onToggle, renderRow }: SkillGroupSectionProps): ReactNode {
  const [page, setPage] = useState(1)
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => { if (!expanded) setPage(1) }, [expanded])
  const pageCount = Math.max(1, Math.ceil(group.skills.length / PAGE_SIZE))
  const current = Math.min(page, pageCount)
  const shown = expanded
    ? group.skills.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
    : group.skills.slice(0, PREVIEW_LIMIT)
  return (
    <div className={css.group}>
      <h2 className={css.groupTitle}>
        {t(sourceLabelKey(group.key))}
        {sourcePathKey(group.key) === undefined ? null : (
          <span className={css.groupPath}>{t(sourcePathKey(group.key) as SkillCenterLocaleKey)}</span>
        )}
        <span className={css.groupCount}>{group.skills.length}</span>
        {group.skills.length > PREVIEW_LIMIT ? (
          <button type="button" className={css.viewAll} data-view-all={group.key} onClick={() => { onToggle(group.key) }}>
            {expanded ? t('group.viewLess') : t('group.viewAll')}
            <IconChevronRightOutlineRegular size={14} />
          </button>
        ) : null}
      </h2>
      <CardGrid listRef={listRef}>
        {group.skills.length === 0 ? null : shown.map(skill => renderRow(skill, classifySkill(skill), group.key))}
      </CardGrid>
      {expanded ? <ListPager page={current} pageCount={pageCount} t={t} onPageChange={setPage} listRef={listRef} /> : null}
    </div>
  )
}

/**
 * The skill center panel.
 * @param props - the slot's runtime share: the dictionary resolver and the workspace rows.
 * @returns the rendered panel.
 */
export function SkillCenterPage({
  t,
  renderSlot,
  reportDeleteFailure,
  ...runtime
}: PropsRuntime<'main'> & PropsRenderSlots<'skill-center.section'> & SkillCenterPageProps & SkillCenterInjected): ReactNode {
  const api = useMemo(() => new SkillApi(), [])
  const [state, setState] = useState<LoadState>({ kind: 'loading' })
  const [tab, setTab] = useState<SkillCenterTab>('builtin')
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<SkillCategory | 'all'>('all')
  const [flatPage, setFlatPage] = useState(1)
  const flatListRef = useRef<HTMLUListElement>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [drawerOpen, setDrawerOpen] = useState(false)
  // The detail page resolves its entry from the live list on every render, so a
  // toggle or share submitted while it is open repaints from the reloaded list
  // instead of a snapshot taken when the row was clicked.
  const [detailRef, setDetailRef] = useState<{ groupKey: string; name: string } | null>(null)
  const [progress, setProgress] = useState<TranslationProgress | undefined>(undefined)
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState({ name: '', description: '', whenToUse: '', content: '', root: 'user' as 'user' | 'project' })
  // The row's delete action opens this confirmation; the request itself runs
  // only after the dialog confirms, and a failure leaves the row in the list.
  const [deleteTarget, setDeleteTarget] = useState<SkillEntry | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [githubBusy, setGithubBusy] = useState(false)
  const [githubAdded, setGithubAdded] = useState<string | null>(null)
  const [githubCount, setGithubCount] = useState(0)
  const [githubError, setGithubError] = useState<string | null>(null)
  // Sharing is DataOps state, fetched through the same-origin bridge. A 503
  // keeps every card local and disables publishing rather than inventing a
  // pending/approved status.
  const [plaza, setPlaza] = useState<
    | { kind: 'loading' }
    | { kind: 'ready'; records: Map<string, PlazaSkill> }
    | { kind: 'unavailable' }
    | { kind: 'failed'; message: string }
  >({ kind: 'loading' })
  const [shareTarget, setShareTarget] = useState<SkillEntry | null>(null)
  const [shareInstruction, setShareInstruction] = useState('')
  const [shareTags, setShareTags] = useState('')
  const [shareLoading, setShareLoading] = useState(false)
  const [shareBusy, setShareBusy] = useState(false)
  const [shareError, setShareError] = useState<string | null>(null)
  const [reviewScope, setReviewScope] = useState<ReviewScope | undefined>(undefined)
  const [departments, setDepartments] = useState<Department[]>([])
  const [shareVisibility, setShareVisibility] = useState<PlazaVisibility>('private')
  const [shareDepartment, setShareDepartment] = useState<string | undefined>(undefined)
  // `ui-workspace` publishes this seat through `slots.provideRoot`, so every root-scope
  // component receives it; the type is read from the runtime share rather than
  // hand-declared, because this package does not own the seat's declaration.
  const useWorkspaces = (runtime as { useWorkspaces?: WorkspaceSeat }).useWorkspaces
  const workspaces: readonly WorkspaceRow[] = useWorkspaces === undefined
    ? []
    : useWorkspaces(snapshot => snapshot.items)
  // A workspace holds its sessions, and the project skill roots are read relative to a
  // directory, so the panel scopes the listing to the workspace its sessions name. The
  // server process's own cwd would answer for the directory the server was started from.
  const scope = useMemo(() => {
    const withSessions = workspaces.find(item => item.sessionIds.length > 0)
    return (withSessions ?? workspaces[0])?.path
  }, [workspaces])

  const load = useCallback(async (): Promise<void> => {
    try {
      setState({ kind: 'ready', payload: await api.list(scope) })
    } catch (error) {
      setState({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
    }
  }, [api, scope])

  const loadPlaza = useCallback(async (): Promise<void> => {
    try {
      const rows = await api.plazaMine()
      setPlaza({ kind: 'ready', records: new Map(rows.map(row => [row.name, row])) })
    } catch (error) {
      if (error instanceof PlazaUnavailableError) setPlaza({ kind: 'unavailable' })
      else setPlaza({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
    }
  }, [api])

  useEffect(() => { void load() }, [load])
  useEffect(() => { void loadPlaza() }, [loadPlaza])

  // Debounce the query so filtering and the GitHub affordance settle after the keystroke burst.
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(input) }, DEBOUNCE_MS)
    return () => { clearTimeout(timer) }
  }, [input])

  // A new query, category, or tab reads its flat list from the first page.
  useEffect(() => { setFlatPage(1) }, [query, category, tab])

  useEffect(() => {
    let cancelled = false
    void api.reviewContext()
      .then(async (scope) => {
        if (cancelled) return
        setReviewScope(scope)
        if (scope.canReviewGlobal === true) {
          const rows = await api.departments()
          if (!cancelled) setDepartments(rows)
        }
      })
      .catch(() => { /* No review context: private is the only safe option. */ })
    return () => { cancelled = true }
  }, [api])

  // Progress is read once per panel open: the translation script rewrites its record as it
  // advances, and reloading is what a user checking a running batch already does.
  useEffect(() => {
    let cancelled = false
    void api.translationProgress()
      .then((p) => { if (!cancelled) setProgress(p) })
      .catch(() => { /* Absent progress leaves the bar hidden; nothing else depends on it. */ })
    return () => { cancelled = true }
  }, [api])

  const plazaRecords = plaza.kind === 'ready' ? plaza.records : new Map<string, PlazaSkill>()
  const visibilityOptions = allowedVisibilities(reviewScope)
  const role = scopeRole(reviewScope)
  const ownCode = ownDepartment(reviewScope)
  const departmentChoices = role === 'admin' && departments.length > 0
    ? departments
    : (reviewScope?.departmentPath ?? []).filter(node => node.code !== '')
  const selectableDepartments = role === 'admin'
    ? departmentChoices
    : ownCode === undefined ? [] : [{ code: ownCode, name: departmentChoices.find(node => node.code === ownCode)?.name ?? ownCode }]
  const groups: Group[] = state.kind === 'ready' ? state.payload.groups : []
  const detail = useMemo(() => {
    if (detailRef === null) return null
    return groups.find(group => group.key === detailRef.groupKey)?.skills.find(skill => skill.name === detailRef.name) ?? null
  }, [groups, detailRef])
  const builtinGroups = useMemo(() => groups.filter(group => group.key === BUNDLED_LEVEL), [groups])
  const personalGroups = useMemo(() => groups.filter(group => group.key !== BUNDLED_LEVEL), [groups])
  const visibleGroups = tab === 'builtin' ? builtinGroups : personalGroups
  const countOf = (rows: readonly Group[]): number => rows.reduce((count, group) => count + group.skills.length, 0)
  const tabRows: readonly { value: SkillCenterTab; label: string; count: number }[] = [
    { value: 'builtin', label: t('tab.builtin'), count: countOf(builtinGroups) },
    { value: 'personal', label: t('tab.personal'), count: countOf(personalGroups) },
    { value: 'plaza', label: t('tab.plaza'), count: 0 },
  ]

  // The tab's skills carry their source group and resolved category, so the search index,
  // the category counts, and the flat list all read one classified list.
  const tabSkills: TabSkill[] = useMemo(
    () => visibleGroups.flatMap(group => group.skills.map(skill => ({ ...skill, groupKey: group.key, category: classifySkill(skill) }))),
    [visibleGroups],
  )
  const index = useMemo(() => new TextSearchIndex(tabSkills, skillKeys), [tabSkills])
  const matches = useMemo(() => index.search(query), [index, query])
  const counts = useMemo(() => categoryCounts(tabSkills.map(skill => skill.category)), [tabSkills])
  const searching = query.trim() !== ''
  const flat = searching || category !== 'all'
  const flatSkills = useMemo(() => {
    const base = searching ? matches : tabSkills
    return category === 'all' ? base : base.filter(skill => skill.category === category)
  }, [searching, matches, tabSkills, category])
  const flatPageCount = Math.max(1, Math.ceil(flatSkills.length / PAGE_SIZE))
  const flatCurrent = Math.min(flatPage, flatPageCount)
  const pagedSkills = useMemo(
    () => flatSkills.slice((flatCurrent - 1) * PAGE_SIZE, flatCurrent * PAGE_SIZE),
    [flatSkills, flatCurrent],
  )
  const githubRepo = useMemo(() => parseGitHubRepo(query), [query])

  const toggle = useCallback(async (skill: SkillEntry, enabled: boolean): Promise<void> => {
    if (skill.path === undefined) return
    try {
      await api.setEnabled(skill.name, skill.path, enabled)
      await load()
    } catch (error) {
      setState({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
    }
  }, [api, load])

  const closeDelete = useCallback((): void => {
    if (deleting) return
    setDeleteTarget(null)
  }, [deleting])

  const confirmDelete = useCallback(async (): Promise<void> => {
    if (deleteTarget === null || deleteTarget.path === undefined) return
    setDeleting(true)
    try {
      await api.remove(deleteTarget.name, deleteTarget.path)
      setDeleteTarget(null)
      await load()
    } catch (error) {
      setDeleteTarget(null)
      reportDeleteFailure(error instanceof Error ? error.message : String(error))
    } finally {
      setDeleting(false)
    }
  }, [api, deleteTarget, load, reportDeleteFailure])

  const installGithub = useCallback(async (url: string): Promise<void> => {
    setGithubBusy(true)
    setGithubError(null)
    try {
      const result = await api.installGithub(url)
      setGithubAdded(url)
      setGithubCount(result.installed.length)
      await load()
    } catch (error) {
      setGithubError(error instanceof Error ? error.message : String(error))
    } finally {
      setGithubBusy(false)
    }
  }, [api, load])

  const openShare = useCallback((skill: SkillEntry): void => {
    setShareTarget(skill)
    setShareInstruction('')
    setShareTags('')
    setShareError(null)
    const saved = readSavedScope(window.localStorage, scopeStorageKey(readAccountIdentity()))
    const choice = sanitizeChoice(saved, reviewScope, departments)
    setShareVisibility(choice.visibility)
    setShareDepartment(choice.departmentCode)
    setShareLoading(true)
    void api.content(skill.name, skill.path, scope)
      .then((payload) => { setShareInstruction(payload.content) })
      .catch((error: unknown) => { setShareError(t('plaza.failed') + ': ' + (error instanceof Error ? error.message : String(error))) })
      .finally(() => { setShareLoading(false) })
  }, [api, departments, reviewScope, scope, t])

  useEffect(() => {
    if (shareTarget === null || reviewScope === undefined) return
    const saved = readSavedScope(window.localStorage, scopeStorageKey(readAccountIdentity()))
    const choice = sanitizeChoice(saved, reviewScope, departments)
    setShareVisibility(choice.visibility)
    setShareDepartment(choice.departmentCode)
  }, [reviewScope, departments, shareTarget])

  const closeShare = useCallback((): void => {
    if (shareBusy) return
    setShareTarget(null)
    setShareError(null)
  }, [shareBusy])

  const submitShare = useCallback(async (): Promise<void> => {
    if (shareTarget === null) return
    if (shareInstruction.trim() === '') {
      setShareError(t('plaza.instruction') + ' required')
      return
    }
    setShareBusy(true)
    setShareError(null)
    try {
      const tags = shareTags.split(/[,，]/u).map(tag => tag.trim()).filter(tag => tag !== '')
      const choice = {
        visibility: shareVisibility,
        ...(shareVisibility === 'department' && shareDepartment !== undefined ? { departmentCode: shareDepartment } : {}),
      }
      await api.plazaSubmit({
        name: shareTarget.name,
        description: shareTarget.description,
        instruction: shareInstruction,
        ...(tags.length === 0 ? {} : { tags }),
        ...choice,
      })
      writeSavedScope(window.localStorage, scopeStorageKey(readAccountIdentity()), choice)
      setShareTarget(null)
      await loadPlaza()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (shareVisibility === 'global' && /403|forbidden|权限/i.test(message)) {
        const fallback = sanitizeChoice({ visibility: 'department' }, reviewScope, departments)
        setShareVisibility(fallback.visibility)
        setShareDepartment(fallback.departmentCode)
        setShareError(t('plaza.scopeForbidden'))
      } else {
        setShareError(error instanceof PlazaUnavailableError ? t('plaza.unavailable') : t('plaza.failed') + ': ' + message)
      }
    } finally {
      setShareBusy(false)
    }
  }, [api, departments, loadPlaza, reviewScope, shareDepartment, shareInstruction, shareTags, shareTarget, shareVisibility, t])

  const unshare = useCallback(async (_skill: SkillEntry, id: number): Promise<void> => {
    if (!window.confirm(t('plaza.unshareConfirm'))) return
    setShareBusy(true)
    setShareError(null)
    try {
      await api.plazaUnshare(id)
      await loadPlaza()
    } catch (error) {
      setShareError(error instanceof PlazaUnavailableError
        ? t('plaza.unavailable')
        : t('plaza.failed') + ': ' + (error instanceof Error ? error.message : String(error)))
    } finally {
      setShareBusy(false)
    }
  }, [api, loadPlaza, t])

  /** Bind one draft key to a change handler. */
  const set = useCallback((key: 'name' | 'description' | 'whenToUse' | 'content') =>
    (event: { target: { value: string } }): void => {
      const value = event.target.value
      setDraft(d => ({ ...d, [key]: value }))
    }, [])

  const submit = useCallback(async (): Promise<void> => {
    try {
      await api.create({
        root: draft.root,
        name: draft.name,
        description: draft.description,
        ...draft.whenToUse.trim() === '' ? {} : { whenToUse: draft.whenToUse },
        ...draft.content.trim() === '' ? {} : { content: draft.content },
      })
      setDraft({ name: '', description: '', whenToUse: '', content: '', root: 'user' })
      setCreating(false)
      await load()
    } catch (error) {
      setState({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
    }
  }, [api, draft, load])

  const selectTab = useCallback((value: string): void => {
    const next = value as SkillCenterTab
    setTab(next)
    setDrawerOpen(false)
  }, [])

  const toggleGroup = useCallback((key: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])
  const rowToggle = useCallback((s: SkillEntry, enabled: boolean) => { void toggle(s, enabled) }, [toggle])
  const rowDelete = useCallback((s: SkillEntry) => { setDeleteTarget(s) }, [])
  const rowUnshare = useCallback((s: SkillEntry, id: number) => { void unshare(s, id) }, [unshare])
  const rowOpenDetail = useCallback((s: SkillEntry, groupKey: string) => { setDetailRef({ groupKey, name: s.name }) }, [])
  const closeDetail = useCallback(() => { setDetailRef(null) }, [])
  const toggleCreating = useCallback(() => { setCreating(v => !v) }, [])
  const closeCreating = useCallback(() => { setCreating(false) }, [])
  const submitDraft = useCallback(() => { void submit() }, [submit])
  const confirmDeleteClick = useCallback(() => { void confirmDelete() }, [confirmDelete])
  const submitShareClick = useCallback(() => { void submitShare() }, [submitShare])
  const changeInput = useCallback((e: { target: { value: string } }) => { setInput(e.target.value) }, [])
  const clearSearch = useCallback(() => { setInput(''); setQuery('') }, [])
  const toggleDrawer = useCallback(() => { setDrawerOpen(v => !v) }, [])
  const selectAllCategory = useCallback(() => { setCategory('all') }, [])
  const addGithub = useCallback(() => { if (githubRepo !== undefined) void installGithub(githubRepo.url) }, [installGithub, githubRepo])

  const cwd = state.kind === 'ready' ? state.payload.cwd : scope
  const renderRow = (skill: SkillEntry, skillCategory: SkillCategory, groupKey: string): ReactNode => (
    <SkillRow
      key={groupKey + ':' + skill.name}
      skill={skill}
      category={skillCategory}
      t={t}
      share={shareOf(skill.name, plazaRecords)}
      shareBusy={shareBusy}
      shareDisabled={plaza.kind === 'unavailable'}
      groupKey={groupKey}
      onToggle={rowToggle}
      onDelete={rowDelete}
      onShare={openShare}
      onUnshare={rowUnshare}
      onOpenDetail={rowOpenDetail}
    />
  )

  return (
    <div className={detail !== null ? css.page + ' ' + css.pageDetail : css.page}>
      <SafeArea>
        <div className={css.pageContent}>
          {detail !== null ? (
            <SkillDetail
              skill={detail}
              category={classifySkill(detail)}
              api={api}
              cwd={cwd}
              t={t}
              share={shareOf(detail.name, plazaRecords)}
              shareBusy={shareBusy}
              shareDisabled={plaza.kind === 'unavailable'}
              onBack={closeDetail}
              onToggle={rowToggle}
              onShare={openShare}
              onUnshare={rowUnshare}
            />
          ) : null}
          {detail === null ? (
            <>
              <header className={css.pageHead}>
                <div className={css.pageHeading}>
                  <h1 className={css.pageTitle}>{t('panel')}</h1>
                  <p className={css.pageSubtitle}>{t('subtitle')}</p>
                </div>
                <div className={css.headActions}>
                  <TabBar
                    items={tabRows}
                    active={tab}
                    label={t('tab.label')}
                    onSelect={selectTab}
                  />
                  <div className={css.toolbar}>
                    <button
                      type="button"
                      className={css.iconButton}
                      aria-label={t('action.refresh')}
                      title={t('action.refresh')}
                      onClick={() => { void load() }}
                    >
                      <span className={css.iconWrap} aria-hidden="true"><IconRefreshOutlineRegular /></span>
                    </button>
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<IconPlusOutlineRegular size={13} />}
                      onClick={toggleCreating}
                    >
                      {t('action.create')}
                    </Button>
                  </div>
                </div>
              </header>
            </>
          ) : null}

          <Modal
            open={creating}
            onClose={closeCreating}
            title={t('create.title')}
            closeLabel={t('action.cancel')}
            className={css.dialog as string}
            footer={(
              <>
                <Button variant="outline" autoFocus onClick={closeCreating}>
                  {t('action.cancel')}
                </Button>
                <Button variant="primary" onClick={submitDraft}>
                  {t('action.confirm')}
                </Button>
              </>
            )}
          >
            <div className={css.form}>
              <DraftField label={t('create.name')}>
                <input className={css.input} value={draft.name} onChange={set('name')} />
              </DraftField>
              <DraftField label={t('create.description')}>
                <input className={css.input} value={draft.description} onChange={set('description')} />
              </DraftField>
              <DraftField label={t('create.whenToUse')}>
                <input className={css.input} value={draft.whenToUse} onChange={set('whenToUse')} />
              </DraftField>
              <DraftField label={t('create.content')}>
                <textarea className={css.textarea} value={draft.content} onChange={set('content')} />
              </DraftField>
              <DraftField label={t('create.root')}>
                <select className={css.input} value={draft.root} onChange={(e) => { setDraft(d => ({ ...d, root: e.target.value === 'project' ? 'project' : 'user' })) }}>
                  <option value="user">{t('create.rootUser')}</option>
                  <option value="project">{t('create.rootProject')}</option>
                </select>
              </DraftField>
            </div>
          </Modal>

          <Modal
            open={deleteTarget !== null}
            onClose={closeDelete}
            title={t('delete.title')}
            closeLabel={t('action.close')}
            className={css.dialog as string}
            {...deleteTarget === null ? {} : { description: t('delete.confirm', { name: deleteTarget.i18n?.title ?? deleteTarget.name }) }}
            footer={(
              <>
                <Button variant="outline" disabled={deleting} onClick={closeDelete}>
                  {t('action.cancel')}
                </Button>
                <Button variant="outline" className={css.deleteAction} disabled={deleting} onClick={confirmDeleteClick}>
                  {t('action.delete')}
                </Button>
              </>
            )}
          >
            {deleting ? <div className={css.status} role="status">{t('delete.pending')}</div> : null}
          </Modal>

          <Modal
            open={shareTarget !== null}
            onClose={closeShare}
            title={t('plaza.dialogTitle')}
            headless
            className={css.publishDialog as string}
          >
            <header className={css.dialogHeader}>
              <h2 className={css.dialogTitle}>{t('plaza.dialogTitle')}</h2>
              <button type="button" className={css.dialogClose} aria-label={t('action.close')} onClick={closeShare}>
                <CloseGlyph size={14} />
              </button>
            </header>
            <div className={css.dialogBody} data-publish-body>
              {shareTarget === null ? null : (
                <div className={css.form} data-share-dialog={shareTarget.name}>
                  <DraftField label={t('create.name')}>
                    <input className={css.input} value={shareTarget.name} readOnly />
                  </DraftField>
                  <DraftField label={t('create.description')}>
                    <input className={css.input} value={shareTarget.description} readOnly />
                  </DraftField>
                  <DraftField label={t('plaza.tags')}>
                    <input className={css.input} value={shareTags} placeholder={t('plaza.tagsPlaceholder')} onChange={(event) => { setShareTags(event.target.value) }} />
                  </DraftField>

                  <DraftField label={t('plaza.visibility')}>
                    <select
                      className={css.input}
                      value={shareVisibility}
                      data-share-visibility
                      onChange={(event) => {
                        const visibility = event.target.value as PlazaVisibility
                        setShareVisibility(visibility)
                        if (visibility === 'department') {
                          setShareDepartment(shareDepartment ?? ownCode ?? selectableDepartments[0]?.code)
                        }
                      }}
                    >
                      {visibilityOptions.includes('global') ? <option value="global">{t('plaza.visibilityGlobal')}</option> : null}
                      {visibilityOptions.includes('department') ? <option value="department">{t('plaza.visibilityDepartment')}</option> : null}
                      <option value="private">{t('plaza.visibilityPrivate')}</option>
                    </select>
                  </DraftField>
                  {shareVisibility === 'department' ? (
                    <DraftField label={t('plaza.department')}>
                      <select
                        className={css.input}
                        value={shareDepartment ?? selectableDepartments[0]?.code ?? ''}
                        data-share-department
                        disabled={role !== 'admin' || selectableDepartments.length <= 1}
                        onChange={(event) => { setShareDepartment(event.target.value) }}
                      >
                        {selectableDepartments.map(department => (
                          <option key={department.code} value={department.code}>{department.name}</option>
                        ))}
                      </select>
                    </DraftField>
                  ) : null}
                  <div className={css.plazaScopeHint}>{role === 'admin' ? t('plaza.scopeHintAdmin') : t('plaza.scopeHintUser')}</div>
                  <DraftField label={t('plaza.instruction')}>
                    <textarea
                      className={css.textarea}
                      value={shareInstruction}
                      readOnly={shareLoading}
                      placeholder={shareLoading ? t('plaza.contentLoading') : undefined}
                      onChange={(event) => { setShareInstruction(event.target.value) }}
                    />
                  </DraftField>
                  {shareError === null ? null : <div className={css.status + ' ' + css.statusError} role="alert">{shareError}</div>}
                </div>
              )}
            </div>
            <footer className={css.dialogFooter}>
              <Button variant="outline" disabled={shareBusy} onClick={closeShare}>{t('action.cancel')}</Button>
              <Button variant="primary" disabled={shareBusy || shareLoading} onClick={submitShareClick}>{t('plaza.submit')}</Button>
            </footer>
          </Modal>

          {detail === null ? (
            <>
              <div className={css.searchField}>
                <Input
                  type="search"
                  icon={<IconSearchOutlineRegular />}
                  placeholder={t('search.placeholder')}
                  aria-label={t('search.placeholder')}
                  value={input}
                  onChange={changeInput}
                />
                {input === '' ? null : (
                  <Button
                    size="sm"
                    variant="ghost"
                    className={css.searchClear}
                    aria-label={t('search.clear')}
                    icon={<CloseGlyph />}
                    onClick={clearSearch}
                  />
                )}
              </div>

              {plaza.kind === 'unavailable' ? (
                <div className={css.status} role="status" data-plaza-unavailable>{t('plaza.unavailable')}</div>
              ) : null}
              {shareError !== null && shareTarget === null ? (
                <div className={css.status + ' ' + css.statusError} role="alert">{shareError}</div>
              ) : null}

              {/* The bar reports a running batch; once every skill is indexed it has nothing
              left to say, so it leaves the header to the search field. */}
              {(tab === 'builtin' || tab === 'personal') && progress !== undefined && progress.done < progress.total ? (
                <div className={css.progressRow}>
                  <span className={css.progressLabel}>{t('translate.label')}</span>
                  <span className={css.progressTrack}>
                    <span
                      className={css.progressFill}
                      style={{ width: String(progress.total === 0 ? 0 : Math.round(progress.done / progress.total * 100)) + '%' }}
                    />
                  </span>
                  <span className={css.progressCount}>{progress.done} / {progress.total}</span>
                </div>
              ) : null}

              <div
                className={css.tabPanel}
                id={'skill-center-panel-' + tab}
                role="tabpanel"
                aria-labelledby={'skill-center-tab-' + tab}
                data-tab-panel={tab}
              >
                {tab === 'builtin' || tab === 'personal' ? (
                  <>
                    {counts.length > 0 ? (
                      <Burger open={drawerOpen} onToggle={toggleDrawer} label={t('filter.label')}>
                        <div className={css.pills} role="group" aria-label={t('filter.label')}>
                          <Pill active={category === 'all'} onClick={selectAllCategory}>{t('filter.all')}</Pill>
                          {counts.map(({ category: value, count }) => (
                            <CategoryPill
                              key={value}
                              value={value}
                              active={category === value}
                              count={count}
                              label={t(('category.' + value) as SkillCenterLocaleKey)}
                              onSelect={setCategory}
                            />
                          ))}
                        </div>
                      </Burger>
                    ) : null}

                    {githubRepo === undefined ? null : (
                      <div className={css.githubCard} data-github-repo={githubRepo.repo}>
                        <FileTypeIcon kind="git" size={40} />
                        <div className={css.githubBody}>
                          <div className={css.githubName}>{githubRepo.owner}/{githubRepo.repo}</div>
                          <div className={css.githubHint}>{t('github.hint')}</div>
                          {githubError === null ? null : (
                            <div className={css.githubError} role="alert">{t('github.failed')}: {githubError}</div>
                          )}
                          {githubAdded === githubRepo.url ? (
                            <div className={css.githubAdded} data-github-added>
                              {t('github.installedCount').replace('{n}', String(githubCount))}
                            </div>
                          ) : null}
                        </div>
                        {githubAdded === githubRepo.url ? (
                          <span className={css.addedTag}>{t('github.added')}</span>
                        ) : (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={githubBusy}
                            icon={githubBusy ? <StateDot state="ongoing" /> : <IconPlusOutlineRegular size={14} />}
                            onClick={addGithub}
                          >
                            {githubBusy ? t('github.adding') : t('github.add')}
                          </Button>
                        )}
                      </div>
                    )}

                    {state.kind === 'loading' ? <div className={css.status}>{t('state.loading')}</div> : null}
                    {state.kind === 'failed' ? <div className={css.status + ' ' + css.statusError}>{t('state.failed')}: {state.message}</div> : null}
                    {state.kind === 'ready' && tabSkills.length === 0 ? (
                      <div className={css.status}>{t('state.empty')}</div>
                    ) : null}
                    {state.kind === 'ready' && tabSkills.length > 0 && flat && flatSkills.length === 0 ? (
                      <div className={css.status}>{searching ? t('search.noMatches') : t('state.empty')}</div>
                    ) : null}

                    {state.kind === 'ready' && flat ? (
                      <>
                        <CardGrid listRef={flatListRef} dataAttributes={{ 'data-flat-list': '' }}>
                          {pagedSkills.map(skill => renderRow(skill, skill.category, skill.groupKey))}
                        </CardGrid>
                        <ListPager page={flatCurrent} pageCount={flatPageCount} t={t} onPageChange={setFlatPage} listRef={flatListRef} />
                      </>
                    ) : null}

                    {state.kind === 'ready' && !flat ? visibleGroups.map(group => (
                      <SkillGroupSection
                        key={group.key}
                        group={group}
                        expanded={expanded.has(group.key)}
                        t={t}
                        onToggle={toggleGroup}
                        renderRow={renderRow}
                      />
                    )) : null}
                  </>
                ) : null}

                {tab === 'plaza' ? (
                  <div className={css.plazaPanel} data-plaza-panel>
                    <MarketSection query={query} t={t} onInstalled={() => { void load() }} />
                    {renderSlot('skill-center.section', { query }, { fallback: null })}
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </SafeArea>
    </div>
  )
}
