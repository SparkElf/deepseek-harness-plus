/**
 * The 记忆 page: the user-facing view over their personal memory.
 *
 * The page is deliberately small and quiet. It answers four questions — is memory
 * on, what has been remembered, where did it come from, and how do I correct or
 * forget it — and it never exposes the machinery behind those answers. Rows live
 * in a real table with fixed columns: a short title with its type chip inline, a
 * one-line source label, the update instant, a privacy chip and the row actions;
 * session ids, tool names, paths, SOP lifecycle and JSON stay out of the surface.
 * Personal memory is split into per-agent namespaces, so the toolbar carries an
 * agent selector (defaulting to the built-in super assistant when bot-agent is
 * mounted, with the legacy unassigned tree as the fallback). The settings live in
 * one dialog behind the header's gear button, as flat divider-separated rows
 * rather than inline cards. The switch never flips on click: both directions open
 * a confirmation, and only the confirmation calls the Host.
 *
 * `KnowledgeMemory` owns the API state; `KnowledgeMemoryView` is the pure render
 * used by tests. Keeping the split means the table, the confirmation copy and the
 * empty state can be asserted without mounting a fetch lifecycle.
 *
 * @module @sparkelf/dsh-knowledge-base/client/KnowledgeMemory
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Settings } from 'lucide-react'
import { Button, Input, Modal, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { kbApiPath, readKnowledgeJson, type KbApiMethod, type MemoryAgentOption } from '../api.ts'
import {
  MEMORY_SOURCES_COPY,
  humanizeMemoryEvidence,
  memorySourcesLocale,
  shortMemoryId,
} from '../memoryDisplay.ts'
import { startMemoryQuickConfig, type QuickConfigDeps } from './memoryQuickConfig.ts'
import styles from './KnowledgeMemory.module.css'

/** A source pointer attached to one memory. `sessionId` is never rendered. */
export interface MemorySourceRef {
  /** Human label snapshotted when the memory was written, e.g. 驾驶舱下钻. */
  label?: string
  /** ISO-8601 instant of the source. */
  at?: string
  /** Internal locator used only by the host's 查看原文 action. */
  sessionId?: string
  /** Evidence event positions, used only by the host action. */
  eventSeqs?: number[]
  /** Whether the source can still be opened; absent means derive from sessionId. */
  resolvable?: boolean
}

/** One memory as the page renders it. */
export interface MemoryEntryView {
  id: string
  title: string
  content?: string
  /** preference / lesson / fact / sop / episodic; unknown values render as Other. */
  type?: string
  /** normal / private / sensitive / secret. */
  privacy?: string
  updatedAt?: string
  /** Primary source pointer. */
  source?: MemorySourceRef
  /** Flat source label, for callers that do not nest the source. */
  sourceLabel?: string
  /** Flat source instant, for callers that do not nest the source. */
  sourceAt?: string
  /** List-row source instant used by the memory route. */
  sourceTime?: string
  /** More sources merged into this memory; the detail lists all of them. */
  sourceRefs?: MemorySourceRef[]
  /** Explicit resolvability override. */
  sourceResolvable?: boolean
  /** Raw evidence pointers as stored; the detail renders only the humanized quotes. */
  evidence?: string[]
  /** Id of the entry this one replaces; shown as a title or short id, never the uuid. */
  supersedes?: string
  /** Readable title of the superseded entry, resolved by the host authority. */
  supersedesTitle?: string
}

/** List lifecycle the view renders. */
export interface MemoryListSnapshot {
  status: 'loading' | 'ready' | 'error'
  entries: MemoryEntryView[]
  error?: string
}

/** One promotion as the page shows it. */
export interface MemoryPromotionView {
  id: string
  memoryId: string
  title?: string
  type?: string
  /** Promoted body; the review row shows a bounded preview. */
  content?: string
  status: 'pending' | 'approved' | 'rejected'
  targetScope: 'department' | 'global'
  departmentCode?: string
  requestedAt?: string
  reviewedAt?: string
  reviewNote?: string
  selfApproval?: boolean
}

/** One queued promotion plus whether this reviewer submitted it. */
export interface MemoryReviewItem {
  promotion: MemoryPromotionView
  selfApproval: boolean
}

/** One read-only department/global memory row. */
export interface SharedMemoryView {
  id: string
  title: string
  type?: string
  content?: string
  scope: 'department' | 'global'
  departmentCode?: string
  promotedAt?: string
  promotedBy?: string
}

/** The promotion state the page renders; absent on a caller without review access. */
export interface MemoryPromotionUiState {
  promotions: MemoryPromotionView[]
  reviewQueue: MemoryReviewItem[]
  shared: SharedMemoryView[]
  canPromoteGlobal: boolean
  canPromoteDepartments: string[]
  canReview: boolean
  busy: boolean
  error?: string
  notice?: string
  /** Open target picker, when the user asked to promote one memory. */
  target?: { entry: MemoryEntryView; scope: 'department' | 'global'; confirm: boolean }
}

/** Callbacks the container owns for the promotion surface. */
export interface MemoryPromotionActions {
  onStart: (entry: MemoryEntryView) => void
  onCancel: () => void
  onScopeChange: (scope: 'department' | 'global') => void
  onConfirmChange: (confirm: boolean) => void
  onSubmit: () => void
  onReview: (id: string, decision: 'approve' | 'reject') => void
}

/** Props for the pure memory renderer. */
export interface KnowledgeMemoryViewProps {
  t: (key: string) => string
  locale?: string
  enabled: boolean
  settingsLoading: boolean
  settingsError?: string
  /** Saved consolidation interval, in minutes. */
  consolidationIntervalMinutes: number
  /** Allowed interval bounds; reported by the host so the page never guesses. */
  intervalMin: number
  intervalMax: number
  /** The number currently typed in the interval field. */
  intervalDraft: string
  intervalError?: string
  onIntervalDraftChange: (value: string) => void
  /** Saved guardian subagent concurrency. */
  guardianMaxSubagents: number
  /** Allowed subagent bounds; reported by the host so the page never guesses. */
  subagentsMin: number
  subagentsMax: number
  /** The number currently typed in the subagents field. */
  subagentsDraft: string
  subagentsError?: string
  onSubagentsDraftChange: (value: string) => void
  /** Whether the settings dialog is open; the header's gear button opens it. */
  settingsOpen: boolean
  onOpenSettings: () => void
  /** Close the dialog, discarding the numeric drafts back to the saved values. */
  onCloseSettings: () => void
  /** Footer save: validate and persist both numeric drafts in one call. */
  onSaveSettings: () => void
  settingsSaving: boolean
  /** A refused save, reported at dialog level: one call writes both fields. */
  settingsSaveError?: string
  /** Saved Git remote backup switch; off until the reader opts in. */
  gitRemoteEnabled: boolean
  gitRemoteBusy: boolean
  gitRemoteError?: string
  /** True after a successful save until the next toggle. */
  gitRemoteSaved: boolean
  onToggleGitRemote: (next: boolean) => void
  /** Quick-config attempt state; the button opens a guiding conversation. */
  quickConfigBusy: boolean
  quickConfigError?: string
  onQuickConfig: () => void
  list: MemoryListSnapshot
  query: string
  typeFilter: string
  onQueryChange: (value: string) => void
  onTypeFilterChange: (value: string) => void
  /** Visible bot namespaces from bot-agent; empty hides the selector. */
  agents: MemoryAgentOption[]
  /** Selected agent namespace; undefined addresses the legacy unassigned tree. */
  agentId: string | undefined
  onAgentChange: (agentId: string | undefined) => void
  /** Ask to flip the switch; the container opens the confirmation. */
  onToggleRequest: (enabled: boolean) => void
  /** Target state while a confirmation is open. */
  pendingEnabled?: boolean
  toggleBusy: boolean
  toggleError?: string
  onCancelToggle: () => void
  onConfirmToggle: () => void
  detail?: MemoryEntryView
  detailLoading: boolean
  onOpenDetail: (entry: MemoryEntryView) => void
  onCloseDetail: () => void
  editing?: { id: string; content: string }
  editBusy: boolean
  editError?: string
  onEditContent: (value: string) => void
  onStartEdit: (entry: MemoryEntryView) => void
  onCancelEdit: () => void
  onSaveEdit: () => void
  forgetTarget?: MemoryEntryView
  forgetBusy: boolean
  forgetError?: string
  onStartForget: (entry: MemoryEntryView) => void
  onCancelForget: () => void
  onConfirmForget: () => void
  onRetrySettings: () => void
  onRetryList: () => void
  /** Open the source conversation; omitted hides 查看原文. */
  onOpenSource?: (entry: MemoryEntryView) => void
  /** Promotion state; omitted hides the promotion surface entirely. */
  promotion?: MemoryPromotionUiState
  /** Promotion handlers; required only when `promotion` is supplied. */
  promotionActions?: MemoryPromotionActions
}

/** Props for the stateful memory page. */
export interface KnowledgeMemoryProps {
  t: (key: string) => string
  locale?: string
  /** Host hook that opens the source conversation. */
  onOpenSource?: (entry: MemoryEntryView) => void
  /** Host wiring for the quick-config conversation (create + prompt + open). */
  quickConfig: QuickConfigDeps
}

/** The memory routes, derived from the canonical catalog so the two cannot drift. */
type MemoryRoute = Extract<KbApiMethod, `memory.${string}`>

/** POST one memory route and parse the answer without trusting it to be JSON. */
async function memoryRequest<T extends Record<string, unknown>>(
  route: MemoryRoute,
  body: Record<string, unknown> = {},
  agentId?: string,
): Promise<T & { error?: string }> {
  const path = kbApiPath(route)
  const url = agentId === undefined || agentId === ''
    ? path
    : `${path}?agentId=${encodeURIComponent(agentId)}`
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  })
  return readKnowledgeJson<T>(response)
}

/** Turn an unknown failure into the one sentence the page can show. */
function failureText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Read one numeric setting without trusting the response shape. */
function numberField(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/** The type label key for one stored type. */
function typeKey(type: string | undefined): string {
  if (type === 'preference') return 'memoryTypePreference'
  // `pitfall` is the legacy value of `lesson`; both render the same label.
  if (type === 'lesson' || type === 'pitfall') return 'memoryTypeLesson'
  if (type === 'fact') return 'memoryTypeFact'
  if (type === 'sop') return 'memoryTypeSop'
  if (type === 'episodic') return 'memoryTypeEpisodic'
  return 'memoryTypeOther'
}

/** The privacy label key for one stored privacy value. */
function privacyKey(privacy: string | undefined): string {
  if (privacy === 'normal') return 'memoryPrivacyNormal'
  if (privacy === 'private') return 'memoryPrivacyPrivate'
  if (privacy === 'sensitive') return 'memoryPrivacySensitive'
  if (privacy === 'secret') return 'memoryPrivacySecret'
  return 'memoryPrivacyOther'
}

/** Copy for a relative instant, falling back to the raw date beyond a week. */
function relativeTime(t: (key: string) => string, value: string | undefined, locale?: string): string {
  if (value === undefined || value === '') return '—'
  const instant = new Date(value)
  if (Number.isNaN(instant.getTime())) return '—'
  const delta = Date.now() - instant.getTime()
  if (delta < 60_000) return t('memoryTimeJustNow')
  if (delta < 3_600_000) return t('memoryTimeMinutes').replace('{n}', String(Math.floor(delta / 60_000)))
  if (delta < 86_400_000) return t('memoryTimeHours').replace('{n}', String(Math.floor(delta / 3_600_000)))
  if (delta < 7 * 86_400_000) return t('memoryTimeDays').replace('{n}', String(Math.floor(delta / 86_400_000)))
  try {
    return instant.toLocaleDateString(locale)
  } catch {
    return instant.toLocaleDateString()
  }
}

/** All source pointers for one memory, primary first. */
function sourcesOf(entry: MemoryEntryView): MemorySourceRef[] {
  if (entry.sourceRefs !== undefined && entry.sourceRefs.length > 0) return entry.sourceRefs
  if (entry.source !== undefined) return [entry.source]
  if (entry.sourceLabel !== undefined || entry.sourceAt !== undefined || entry.sourceTime !== undefined) {
    return [{ label: entry.sourceLabel, at: entry.sourceAt ?? entry.sourceTime }]
  }
  return []
}

/** Whether 查看原文 can be offered for this entry. */
function sourceResolvable(entry: MemoryEntryView, hasHandler: boolean): boolean {
  if (!hasHandler) return false
  if (entry.sourceResolvable !== undefined) return entry.sourceResolvable
  const source = sourcesOf(entry)[0]
  if (source?.resolvable !== undefined) return source.resolvable
  return typeof source?.sessionId === 'string' && source.sessionId !== ''
}

/** The source label the list shows, never a session id. */
function sourceLabel(t: (key: string) => string, entry: MemoryEntryView): string {
  return sourcesOf(entry)[0]?.label ?? t('memorySourceUnknown')
}

/**
 * Merge the detail/update payload into the row the page already holds.
 *
 * `memory.get` and `memory.update` answer with `{ entry, title, content, source }`,
 * while a list row carries `sourceLabel/sourceTime` and no body. Only the display
 * fields are copied across, so the route's internal entry (including `path`) never
 * becomes renderable by accident.
 */
function detailFromPayload(body: Record<string, unknown>, fallback: MemoryEntryView): MemoryEntryView {
  const entry = typeof body.entry === 'object' && body.entry !== null
    ? body.entry as Record<string, unknown>
    : {}
  const source = typeof body.source === 'object' && body.source !== null
    ? body.source as MemorySourceRef
    : fallback.source
  const evidence = Array.isArray(entry.evidence)
    ? (entry.evidence as unknown[]).filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : undefined
  return {
    ...fallback,
    ...(typeof body.title === 'string' ? { title: body.title } : {}),
    ...(typeof body.content === 'string' ? { content: body.content } : {}),
    ...(typeof entry.type === 'string' ? { type: entry.type } : {}),
    ...(typeof entry.privacy === 'string' ? { privacy: entry.privacy } : {}),
    ...(typeof entry.updatedAt === 'string' ? { updatedAt: entry.updatedAt } : {}),
    ...((typeof entry.sourceLabel === 'string' || typeof entry.sourceTime === 'string')
      ? { sourceLabel: typeof entry.sourceLabel === 'string' ? entry.sourceLabel : fallback.sourceLabel,
          sourceTime: typeof entry.sourceTime === 'string' ? entry.sourceTime : fallback.sourceTime }
      : {}),
    ...(evidence === undefined ? {} : { evidence }),
    ...(typeof entry.supersedes === 'string' && entry.supersedes !== '' ? { supersedes: entry.supersedes } : {}),
    ...(typeof body.supersedesTitle === 'string' && body.supersedesTitle !== '' ? { supersedesTitle: body.supersedesTitle } : {}),
    ...(source === undefined
      ? {}
      : { source, sourceResolvable: typeof source.sessionId === 'string' && source.sessionId !== '' }),
  }
}

/** One type option in the filter. */
const TYPE_OPTIONS = ['preference', 'lesson', 'fact', 'sop'] as const

/** Match one entry against the search term and type filter. */
function matches(entry: MemoryEntryView, query: string, typeFilter: string): boolean {
  if (typeFilter !== '' && entry.type !== typeFilter) return false
  const needle = query.trim().toLowerCase()
  if (needle === '') return true
  return (entry.title ?? '').toLowerCase().includes(needle)
    || (entry.content ?? '').toLowerCase().includes(needle)
}

/** The label key for one promotion status. */
function promotionStatusKey(status: string | undefined): string {
  if (status === 'pending') return 'memoryPromotionPending'
  if (status === 'approved') return 'memoryPromotionApproved'
  if (status === 'rejected') return 'memoryPromotionRejected'
  return 'memoryPromotionNone'
}

/** A human target: the department name/code, or 全局. */
function promotionTargetLabel(t: (key: string) => string, promotion: MemoryPromotionView): string {
  return promotion.targetScope === 'global'
    ? t('memoryPromotionTargetGlobal')
    : (promotion.departmentCode ?? t('memoryPromotionTargetDepartment'))
}

/** Whether the page should offer the promote action at all. */
function canPromote(entry: MemoryEntryView, promotion: MemoryPromotionUiState | undefined): boolean {
  if (promotion === undefined) return false
  if (entry.privacy !== 'normal') return false
  return promotion.canPromoteGlobal || promotion.canPromoteDepartments.length > 0
}

/** Row actions shared by the table and the detail footer. */
function rowActions(
  t: (key: string) => string,
  entry: MemoryEntryView,
  props: KnowledgeMemoryViewProps,
): ReactNode {
  return (
    <span className={styles.rowActions}>
      <Button variant="ghost" size="sm" onClick={() => { props.onOpenDetail(entry) }}>
        {t('memoryActionView')}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => { props.onStartEdit(entry) }}>
        {t('memoryActionCorrect')}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => { props.onStartForget(entry) }}>
        {t('memoryActionForget')}
      </Button>
      {props.promotionActions !== undefined && canPromote(entry, props.promotion) && (
        <Button variant="ghost" size="sm" onClick={() => { props.promotionActions?.onStart(entry) }}>
          {t('memoryActionPromote')}
        </Button>
      )}
    </span>
  )
}

/**
 * Render the memory page from an explicit snapshot.
 *
 * @param props - locale copy, page state and the callbacks the container owns.
 * @returns The header, filters, table and dialogs.
 */
export function KnowledgeMemoryView(props: KnowledgeMemoryViewProps): ReactNode {
  const { t } = props
  const visible = props.list.status === 'ready'
    ? props.list.entries.filter(entry => matches(entry, props.query, props.typeFilter))
    : []
  const total = props.list.status === 'ready' ? props.list.entries.length : 0
  const filtering = props.query.trim() !== '' || props.typeFilter !== ''
  const detail = props.detail
  const editing = props.editing
  const forgetTarget = props.forgetTarget
  const promotion = props.promotion
  const promotionByMemory = new Map((promotion?.promotions ?? []).map(item => [item.memoryId, item]))
  // Sources 投影跟随页面 locale（DSH 设置语言）：证据剥离 raw 指针逐条成 bullet，
  // supersedes 显示 host 解析的标题或短 id。raw 指针只留在 Host 权威，不上页面。
  const sourcesLocale = memorySourcesLocale(props.locale)
  const sourcesCopy = MEMORY_SOURCES_COPY[sourcesLocale]
  const sourcesSep = sourcesLocale === 'en' ? ': ' : '：'
  const detailEvidence = (detail?.evidence ?? []).map(humanizeMemoryEvidence).filter(item => item !== '')
  // The actions track reserves the promote button's width only when some visible
  // row actually offers it, so every row and the toolbar share one column grid.
  const promotable = props.promotionActions !== undefined
    && visible.some(entry => canPromote(entry, props.promotion))

  return (
    <div className={styles.page} data-testid="memory-page">
      <header className={styles.header}>
        <div className={styles.heading}>
          <div className={styles.titleRow}>
            <h2 className={styles.title}>{t('menu.memory')}</h2>
            {total > 0 && (
              <span className={styles.listCount} data-testid="memory-count">
                {filtering
                  ? t('memoryListFilteredCount')
                    .replace('{shown}', String(visible.length))
                    .replace('{total}', String(total))
                  : t('memoryListCount').replace('{n}', String(total))}
              </span>
            )}
          </div>
          <p className={styles.hint}>{t('memoryHint')}</p>
        </div>
        <div className={styles.switchGroup}>
          <Button
            variant="ghost"
            size="sm"
            data-testid="memory-quick-config"
            disabled={props.quickConfigBusy}
            onClick={props.onQuickConfig}
          >
            {t('memoryQuickConfig')}
          </Button>
          <span className={styles.switchState}>
            {props.enabled ? t('memoryEnabled') : t('memoryPaused')}
          </span>
          <Button
            variant="ghost"
            size="sm"
            data-testid="memory-settings-open"
            icon={<Settings size={14} strokeWidth={24 / 14} />}
            aria-label={t('memorySettingsTitle')}
            title={t('memorySettingsTitle')}
            onClick={props.onOpenSettings}
          />
        </div>
      </header>

      {props.quickConfigError !== undefined && (
        <p className={styles.error} role="alert" data-testid="memory-quick-config-error">{props.quickConfigError}</p>
      )}

      {props.settingsError !== undefined && (
        <div className={styles.noticeRow} role="alert">
          <span>{t('memorySettingsFailed')}</span>
          <Button variant="ghost" size="sm" onClick={props.onRetrySettings}>{t('memoryRetry')}</Button>
        </div>
      )}
      {!props.enabled && props.settingsError === undefined && (
        <p className={styles.pausedNotice}>{t('memoryPausedNotice')}</p>
      )}

      {/* The toolbar and the list share one containment context: the narrow
          two-line degradation keys off the content column's own width, not the
          viewport, so a folded rail or a wide sidebar changes the layout too. */}
      <div className={styles.listArea} data-promotable={promotable ? 'true' : 'false'}>
      <div className={styles.toolbar}>
        <Input
          type="search"
          className={styles.search}
          value={props.query}
          placeholder={t('memorySearchPlaceholder')}
          aria-label={t('memorySearchPlaceholder')}
          onChange={(event: { target: { value: string } }) => { props.onQueryChange(event.target.value) }}
        />
        <select
          className={styles.select}
          value={props.typeFilter}
          aria-label={t('memoryFilterLabel')}
          onChange={(event: { target: { value: string } }) => { props.onTypeFilterChange(event.target.value) }}
        >
          <option value="">{t('memoryFilterAll')}</option>
          {TYPE_OPTIONS.map(type => (
            <option key={type} value={type}>{t(typeKey(type))}</option>
          ))}
        </select>
        {props.agents.length > 0 && (
          <label className={styles.agentPicker}>
            <span className={styles.agentLabel}>{t('memoryAgentLabel')}</span>
            <select
              className={styles.agentSelect}
              value={props.agentId ?? ''}
              aria-label={t('memoryAgentLabel')}
              data-testid="memory-agent-select"
              onChange={(event: { target: { value: string } }) => {
                const next = event.target.value
                props.onAgentChange(next === '' ? undefined : next)
              }}
            >
              {props.agents.map(agent => (
                <option key={agent.id} value={agent.id}>{agent.name}</option>
              ))}
              <option value="">{t('memoryScopeLegacy')}</option>
            </select>
          </label>
        )}
      </div>

      {promotion !== undefined && promotion.canReview && promotion.reviewQueue.length > 0 && (
        <section className={styles.promotionSection} data-testid="memory-review">
          <h3 className={styles.sectionTitle}>{t('memoryReviewTitle')}</h3>
          <p className={styles.sectionHint}>{t('memoryReviewHint')}</p>
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label={t('memoryReviewTitle')}>
              <thead>
                <tr>
                  <th>{t('memoryColumnMemory')}</th>
                  <th>{t('memoryColumnType')}</th>
                  <th>{t('memoryPromotionTarget')}</th>
                  <th>{t('memoryPromotionRequested')}</th>
                  <th className={styles.actionsHead}>{t('memoryColumnActions')}</th>
                </tr>
              </thead>
              <tbody>
                {promotion.reviewQueue.map(item => (
                  <tr key={item.promotion.id} data-testid="memory-review-row">
                    <td className={styles.memoryCell}>
                      <span>{item.promotion.title ?? item.promotion.memoryId}</span>
                      {item.promotion.content !== undefined && item.promotion.content !== '' && (
                        <span className={styles.reviewContent}>{item.promotion.content}</span>
                      )}
                    </td>
                    <td><span className={styles.typeChip}>{t(typeKey(item.promotion.type as string | undefined))}</span></td>
                    <td>{promotionTargetLabel(t, item.promotion)}</td>
                    <td>
                      <span className={styles.sourceLabel}>{item.promotion.requestedAt === undefined
                        ? '—'
                        : relativeTime(t, item.promotion.requestedAt, props.locale)}</span>
                    </td>
                    <td className={styles.actionsCell}>
                      <span className={styles.rowActions}>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={promotion.busy || item.selfApproval}
                          title={item.selfApproval ? t('memoryReviewSelfApproval') : undefined}
                          onClick={() => { props.promotionActions?.onReview(item.promotion.id, 'approve') }}
                        >
                          {t('memoryReviewApprove')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={promotion.busy}
                          onClick={() => { props.promotionActions?.onReview(item.promotion.id, 'reject') }}
                        >
                          {t('memoryReviewReject')}
                        </Button>
                      </span>
                      {item.selfApproval && (
                        <span className={styles.selfApprovalHint}>{t('memoryReviewSelfApproval')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {props.list.status === 'loading' && (
        <p className={styles.notice} data-testid="memory-loading">{t('memoryListLoading')}</p>
      )}
      {props.list.status === 'error' && (
        <div className={styles.state} role="alert" data-testid="memory-error">
          <p className={styles.error}>{t('memoryListFailed')}</p>
          {props.list.error !== undefined && <p className={styles.errorDetail}>{props.list.error}</p>}
          <Button variant="ghost" size="sm" onClick={props.onRetryList}>{t('memoryRetry')}</Button>
        </div>
      )}
      {props.list.status === 'ready' && props.list.entries.length === 0 && (
        <div className={styles.empty} data-testid="memory-empty">
          <p className={styles.emptyTitle}>{t('memoryEmptyTitle')}</p>
          <p className={styles.emptyBody}>{t('memoryEmptyBody')}</p>
        </div>
      )}
      {props.list.status === 'ready' && props.list.entries.length > 0 && visible.length === 0 && (
        <p className={styles.notice} data-testid="memory-no-matches">{t('memoryNoMatches')}</p>
      )}
      {props.list.status === 'ready' && visible.length > 0 && (
        <div className={styles.tableWrap}>
          <table className={styles.memoryTable} aria-label={t('menu.memory')} data-testid="memory-table">
            <colgroup>
              <col className={styles.colMemory} />
              <col className={styles.colSource} />
              <col className={styles.colUpdated} />
              <col className={styles.colPrivacy} />
              <col className={styles.colActions} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{t('memoryColumnMemory')}</th>
                <th scope="col">{t('memoryColumnSource')}</th>
                <th scope="col">{t('memoryColumnUpdated')}</th>
                <th scope="col" className={styles.privacyHead}>{t('memoryColumnPrivacy')}</th>
                <th scope="col" className={styles.actionsHead}>{t('memoryColumnActions')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(entry => (
                <tr key={entry.id} data-testid="memory-row">
                  <td className={styles.titleCell}>
                    <span className={styles.listMemoryCell}>
                      <button
                        type="button"
                        className={styles.memoryTitle}
                        title={entry.title}
                        onClick={() => { props.onOpenDetail(entry) }}
                      >
                        {entry.title}
                      </button>
                      <span className={styles.typeChip}>{t(typeKey(entry.type))}</span>
                      {promotionByMemory.get(entry.id) !== undefined && (
                        <span
                          className={styles.promotionChip}
                          data-status={promotionByMemory.get(entry.id)?.status}
                          title={promotionTargetLabel(t, promotionByMemory.get(entry.id)!)}
                        >
                          {t(promotionStatusKey(promotionByMemory.get(entry.id)?.status))}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className={styles.sourceCell}>
                    <span className={styles.sourceCellInner}>
                      <span className={styles.sourceLabel} title={sourceLabel(t, entry)}>{sourceLabel(t, entry)}</span>
                      {sourcesOf(entry).length > 1 && (
                        <span className={styles.sourceMore} title={t('memoryMoreSources').replace('{n}', String(sourcesOf(entry).length - 1))}>
                          +{sourcesOf(entry).length - 1}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className={styles.timeCell}>{relativeTime(t, entry.updatedAt, props.locale)}</td>
                  <td className={styles.privacyCell}>
                    <span className={styles.privacyChip}>{t(privacyKey(entry.privacy))}</span>
                  </td>
                  <td className={styles.listActionsCell} data-testid="memory-row-actions">
                    {rowActions(t, entry, props)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>

      {promotion !== undefined && (promotion.error !== undefined || promotion.notice !== undefined) && (
        <p
          className={promotion.error === undefined ? styles.promotionNotice : styles.error}
          role={promotion.error === undefined ? 'status' : 'alert'}
          data-testid="memory-promotion-message"
        >
          {promotion.error ?? promotion.notice}
        </p>
      )}

      {promotion !== undefined && promotion.shared.length > 0 && (
        <section className={styles.promotionSection} data-testid="memory-shared">
          <h3 className={styles.sectionTitle}>{t('memorySharedTitle')}</h3>
          <p className={styles.sectionHint}>{t('memorySharedHint')}</p>
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label={t('memorySharedTitle')}>
              <thead>
                <tr>
                  <th>{t('memoryColumnMemory')}</th>
                  <th>{t('memoryColumnType')}</th>
                  <th>{t('memoryPromotionTarget')}</th>
                  <th>{t('memoryColumnUpdated')}</th>
                </tr>
              </thead>
              <tbody>
                {promotion.shared.map(item => (
                  <tr key={item.id} data-testid="memory-shared-row">
                    <td className={styles.memoryCell}>{item.title}</td>
                    <td><span className={styles.typeChip}>{t(typeKey(item.type))}</span></td>
                    <td>{item.scope === 'global' ? t('memoryPromotionTargetGlobal') : (item.departmentCode ?? t('memoryPromotionTargetDepartment'))}</td>
                    <td className={styles.timeCell}>{relativeTime(t, item.promotedAt, props.locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* The settings dialog: one panel of flat divider-separated rows, not one
          card per setting. The numeric fields are drafts the footer save writes
          in a single call; the two switches act immediately (enable still goes
          through its confirmation, which stacks above this dialog). */}
      <Modal
        open={props.settingsOpen}
        onClose={props.onCloseSettings}
        title={t('memorySettingsTitle')}
        closeLabel={t('memoryClose')}
        className={styles.settingsDialog}
        footer={(
          <div className={styles.footer}>
            <Button variant="outline" disabled={props.settingsSaving} onClick={props.onCloseSettings}>{t('memoryClose')}</Button>
            <Button variant="primary" disabled={props.settingsSaving || props.settingsLoading} onClick={props.onSaveSettings}>{t('memorySave')}</Button>
          </div>
        )}
      >
        <div className={styles.settingsPanel} data-testid="memory-settings">
          <div className={styles.settingsItem}>
            <div className={styles.settingsRow}>
              <span className={styles.settingsCopy}>
                <span className={styles.settingsLabel}>{t('memoryEnableLabel')}</span>
                <span className={styles.settingsHint} title={t('memoryHint')}>{t('memoryHint')}</span>
              </span>
              <span className={styles.settingsControl}>
                <Switch
                  checked={props.enabled}
                  disabled={props.settingsLoading || props.toggleBusy}
                  onChange={(next: boolean) => { props.onToggleRequest(next) }}
                  label={t('memorySwitchLabel')}
                />
              </span>
            </div>
          </div>
          <div
            className={styles.settingsItem}
            data-testid="memory-interval"
            data-saved-minutes={props.consolidationIntervalMinutes}
          >
            <div className={styles.settingsRow}>
              <span className={styles.settingsCopy}>
                <label className={styles.settingsLabel} htmlFor="memory-interval-input">{t('memoryIntervalLabel')}</label>
                <span className={styles.settingsHint} title={t('memoryIntervalHint')}>{t('memoryIntervalHint')}</span>
              </span>
              <span className={styles.settingsControl}>
                <Input
                  id="memory-interval-input"
                  type="number"
                  className={styles.intervalInput}
                  min={props.intervalMin}
                  max={props.intervalMax}
                  step={1}
                  value={props.intervalDraft}
                  disabled={props.settingsLoading || props.settingsSaving}
                  aria-label={t('memoryIntervalLabel')}
                  onChange={(event: { target: { value: string } }) => { props.onIntervalDraftChange(event.target.value) }}
                />
                <span className={styles.intervalUnit}>{t('memoryIntervalMinutes')}</span>
              </span>
            </div>
            {props.intervalError !== undefined && (
              <p className={styles.settingsRowError} role="alert">{props.intervalError}</p>
            )}
          </div>
          <div
            className={styles.settingsItem}
            data-testid="memory-subagents"
            data-saved-subagents={props.guardianMaxSubagents}
          >
            <div className={styles.settingsRow}>
              <span className={styles.settingsCopy}>
                <label className={styles.settingsLabel} htmlFor="memory-subagents-input">{t('memorySubagentsLabel')}</label>
                <span
                  className={styles.settingsHint}
                  title={t('memorySubagentsHint').replace('{min}', String(props.subagentsMin)).replace('{max}', String(props.subagentsMax))}
                >
                  {t('memorySubagentsHint').replace('{min}', String(props.subagentsMin)).replace('{max}', String(props.subagentsMax))}
                </span>
              </span>
              <span className={styles.settingsControl}>
                <Input
                  id="memory-subagents-input"
                  type="number"
                  className={styles.intervalInput}
                  min={props.subagentsMin}
                  max={props.subagentsMax}
                  step={1}
                  value={props.subagentsDraft}
                  disabled={props.settingsLoading || props.settingsSaving}
                  aria-label={t('memorySubagentsLabel')}
                  onChange={(event: { target: { value: string } }) => { props.onSubagentsDraftChange(event.target.value) }}
                />
              </span>
            </div>
            {props.subagentsError !== undefined && (
              <p className={styles.settingsRowError} role="alert">{props.subagentsError}</p>
            )}
          </div>
          <div
            className={styles.settingsItem}
            data-testid="memory-git-remote"
            data-saved-git-remote={props.gitRemoteEnabled}
          >
            <div className={styles.settingsRow}>
              <span className={styles.settingsCopy}>
                <span className={styles.settingsLabel}>{t('memoryGitRemoteLabel')}</span>
                <span className={styles.settingsHint} title={t('memoryGitRemoteHint')}>{t('memoryGitRemoteHint')}</span>
              </span>
              <span className={styles.settingsControl}>
                {props.gitRemoteSaved && (
                  <span className={styles.intervalSaved} role="status">{t('memoryGitRemoteSaved')}</span>
                )}
                <Switch
                  checked={props.gitRemoteEnabled}
                  disabled={props.gitRemoteBusy || props.settingsLoading}
                  onChange={(next: boolean) => { props.onToggleGitRemote(next) }}
                  label={t('memoryGitRemoteLabel')}
                />
              </span>
            </div>
            {props.gitRemoteError !== undefined && (
              <p className={styles.settingsRowError} role="alert">{props.gitRemoteError}</p>
            )}
          </div>
          {props.settingsSaveError !== undefined && (
            <p className={styles.settingsRowError} role="alert">{props.settingsSaveError}</p>
          )}
        </div>
      </Modal>

      <Modal
        open={props.pendingEnabled !== undefined}
        onClose={props.onCancelToggle}
        title={props.pendingEnabled === true ? t('memoryEnableTitle') : t('memoryPauseTitle')}
        closeLabel={t('memoryClose')}
        footer={(
          <div className={styles.footer}>
            <Button variant="ghost" disabled={props.toggleBusy} onClick={props.onCancelToggle}>{t('cancel')}</Button>
            <Button variant="primary" disabled={props.toggleBusy} onClick={props.onConfirmToggle}>
              {props.pendingEnabled === true ? t('memoryConfirmEnable') : t('memoryConfirmPause')}
            </Button>
          </div>
        )}
      >
        <p>{props.pendingEnabled === true ? t('memoryEnableBody') : t('memoryPauseBody')}</p>
        {props.toggleError !== undefined && <p className={styles.error} role="alert">{props.toggleError}</p>}
      </Modal>

      <Modal
        open={detail !== undefined}
        onClose={props.onCloseDetail}
        title={detail?.title ?? t('memoryDetailTitle')}
        closeLabel={t('memoryClose')}
        footer={detail === undefined ? undefined : (
          <div className={styles.footer}>
            <Button variant="ghost" onClick={props.onCloseDetail}>{t('memoryClose')}</Button>
            <Button variant="ghost" onClick={() => { props.onStartEdit(detail) }}>{t('memoryActionCorrect')}</Button>
            <Button variant="primary" onClick={() => { props.onStartForget(detail) }}>{t('memoryActionForget')}</Button>
          </div>
        )}
      >
        {detail !== undefined && (
          <div className={styles.detailBody}>
            <p className={styles.detailMeta}>
              {t(typeKey(detail.type))} · {t(privacyKey(detail.privacy))} · {relativeTime(t, detail.updatedAt, props.locale)}
            </p>
            {props.detailLoading
              ? <p className={styles.notice}>{t('memoryDetailLoading')}</p>
              : (
                <>
                  <section>
                    <h3 className={styles.detailLabel}>{t('memoryDetailContent')}</h3>
                    <p className={styles.detailContent}>{detail.content ?? t('memoryNoContent')}</p>
                  </section>
                  <section>
                    <h3 className={styles.detailLabel}>{t('memoryDetailSource')}</h3>
                    {sourcesOf(detail).length === 0
                      ? <p className={styles.detailContent}>{t('memorySourceUnknown')}</p>
                      : (
                        <ul className={styles.sourceList}>
                          {sourcesOf(detail).map((source, index) => (
                            <li key={index}>
                              <span>{source.label ?? t('memorySourceUnknown')}</span>
                              <span className={styles.sourceTime}>{relativeTime(t, source.at, props.locale)}</span>
                            </li>
                          ))}
                        </ul>
                        )}
                    {detailEvidence.length > 0 && (
                      <div className={styles.evidence} data-testid="memory-evidence">
                        <span className={styles.detailLabel}>{sourcesCopy.evidence}</span>
                        <ul className={styles.sourceList}>
                          {detailEvidence.map((item, index) => <li key={index}>{item}</li>)}
                        </ul>
                      </div>
                    )}
                    {detail.supersedes !== undefined && detail.supersedes !== '' && (
                      <p className={styles.detailContent} data-testid="memory-supersedes">
                        {sourcesCopy.supersedes}{sourcesSep}{detail.supersedesTitle ?? shortMemoryId(detail.supersedes)}
                      </p>
                    )}
                    {sourceResolvable(detail, props.onOpenSource !== undefined) && (
                      <div className={styles.evidence}>
                        <span className={styles.detailLabel}>{t('memoryDetailEvidence')}</span>
                        <Button variant="ghost" size="sm" onClick={() => { props.onOpenSource?.(detail) }}>
                          {t('memoryViewSource')}
                        </Button>
                      </div>
                    )}
                  </section>
                </>
                )}
          </div>
        )}
      </Modal>

      <Modal
        open={editing !== undefined}
        onClose={props.onCancelEdit}
        title={t('memoryEditTitle')}
        closeLabel={t('memoryClose')}
        footer={(
          <div className={styles.footer}>
            <Button variant="ghost" disabled={props.editBusy} onClick={props.onCancelEdit}>{t('cancel')}</Button>
            <Button variant="primary" disabled={props.editBusy} onClick={props.onSaveEdit}>{t('memorySave')}</Button>
          </div>
        )}
      >
        <label className={styles.detailLabel} htmlFor="memory-edit-content">{t('memoryEditContentLabel')}</label>
        <textarea
          id="memory-edit-content"
          className={styles.textarea}
          value={editing?.content ?? ''}
          onChange={(event: { target: { value: string } }) => { props.onEditContent(event.target.value) }}
        />
        {props.editError !== undefined && <p className={styles.error} role="alert">{props.editError}</p>}
      </Modal>

      <Modal
        open={forgetTarget !== undefined}
        onClose={props.onCancelForget}
        title={t('memoryForgetTitle')}
        closeLabel={t('memoryClose')}
        footer={(
          <div className={styles.footer}>
            <Button variant="ghost" disabled={props.forgetBusy} onClick={props.onCancelForget}>{t('cancel')}</Button>
            <Button variant="primary" disabled={props.forgetBusy} onClick={props.onConfirmForget}>{t('memoryForgetConfirm')}</Button>
          </div>
        )}
      >
        <p>{t('memoryForgetBody')}</p>
        {props.forgetError !== undefined && <p className={styles.error} role="alert">{props.forgetError}</p>}
      </Modal>

      <Modal
        open={promotion?.target !== undefined}
        onClose={props.promotionActions?.onCancel ?? (() => undefined)}
        title={t('memoryPromoteTitle')}
        closeLabel={t('memoryClose')}
        footer={(
          <div className={styles.footer}>
            <Button variant="ghost" disabled={promotion?.busy === true} onClick={props.promotionActions?.onCancel}>
              {t('cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={promotion?.busy === true}
              onClick={props.promotionActions?.onSubmit}
            >
              {promotion?.target?.confirm === true ? t('memoryPromoteConfirmNow') : t('memoryPromoteSubmit')}
            </Button>
          </div>
        )}
      >
        {promotion?.target !== undefined && (
          <div className={styles.promotionForm}>
            <p className={styles.promotionMemory}>{promotion.target.entry.title}</p>
            <label className={styles.detailLabel} htmlFor="memory-promote-scope">{t('memoryPromoteTarget')}</label>
            <select
              id="memory-promote-scope"
              className={styles.select}
              value={promotion.target.scope}
              onChange={(event: { target: { value: string } }) => {
                props.promotionActions?.onScopeChange(event.target.value === 'global' ? 'global' : 'department')
              }}
            >
              {promotion.canPromoteDepartments.length > 0 && (
                <option value="department">
                  {t('memoryPromotionTargetDepartment')} · {promotion.canPromoteDepartments[0]}
                </option>
              )}
              {promotion.canPromoteGlobal && (
                <option value="global">{t('memoryPromotionTargetGlobal')}</option>
              )}
            </select>
            <label className={styles.promotionConfirm}>
              <input
                type="checkbox"
                checked={promotion.target.confirm}
                onChange={(event: { target: { checked: boolean } }) => {
                  props.promotionActions?.onConfirmChange(event.target.checked)
                }}
              />
              <span>{t('memoryPromoteConfirmLabel')}</span>
            </label>
            <p className={styles.sectionHint}>
              {promotion.target.confirm ? t('memoryPromoteConfirmHint') : t('memoryPromoteReviewHint')}
            </p>
          </div>
        )}
      </Modal>
    </div>
  )
}

/**
 * The stateful memory page: read settings and the list, then run the confirmed
 * write actions against the Host.
 *
 * @param props - locale copy and the optional source opener.
 * @returns The page with its live state.
 */
export function KnowledgeMemory(props: KnowledgeMemoryProps): ReactNode {
  const { t, locale, onOpenSource, quickConfig } = props
  const [enabled, setEnabled] = useState(false)
  const [settingsLoading, setSettingsLoading] = useState(true)
  const [settingsError, setSettingsError] = useState<string | undefined>()
  const [consolidationIntervalMinutes, setConsolidationIntervalMinutes] = useState(60)
  const [intervalMin, setIntervalMin] = useState(15)
  const [intervalMax, setIntervalMax] = useState(1440)
  const [intervalDraft, setIntervalDraft] = useState('60')
  const [intervalError, setIntervalError] = useState<string | undefined>()
  const [guardianMaxSubagents, setGuardianMaxSubagents] = useState(4)
  const [subagentsMin, setSubagentsMin] = useState(1)
  const [subagentsMax, setSubagentsMax] = useState(8)
  const [subagentsDraft, setSubagentsDraft] = useState('4')
  const [subagentsError, setSubagentsError] = useState<string | undefined>()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [settingsSaveError, setSettingsSaveError] = useState<string | undefined>()
  const [gitRemoteEnabled, setGitRemoteEnabled] = useState(false)
  const [gitRemoteBusy, setGitRemoteBusy] = useState(false)
  const [gitRemoteError, setGitRemoteError] = useState<string | undefined>()
  const [gitRemoteSaved, setGitRemoteSaved] = useState(false)
  const [quickConfigBusy, setQuickConfigBusy] = useState(false)
  const [quickConfigError, setQuickConfigError] = useState<string | undefined>()
  const [list, setList] = useState<MemoryListSnapshot>({ status: 'loading', entries: [] })
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [agents, setAgents] = useState<MemoryAgentOption[]>([])
  const [agentId, setAgentId] = useState<string | undefined>()
  const [pendingEnabled, setPendingEnabled] = useState<boolean | undefined>()
  const [toggleBusy, setToggleBusy] = useState(false)
  const [toggleError, setToggleError] = useState<string | undefined>()
  const [detail, setDetail] = useState<MemoryEntryView | undefined>()
  const [detailLoading, setDetailLoading] = useState(false)
  const [editing, setEditing] = useState<{ id: string; content: string } | undefined>()
  const [editBusy, setEditBusy] = useState(false)
  const [editError, setEditError] = useState<string | undefined>()
  const [forgetTarget, setForgetTarget] = useState<MemoryEntryView | undefined>()
  const [forgetBusy, setForgetBusy] = useState(false)
  const [forgetError, setForgetError] = useState<string | undefined>()
  const [promotion, setPromotion] = useState<MemoryPromotionUiState>({
    promotions: [],
    reviewQueue: [],
    shared: [],
    canPromoteGlobal: false,
    canPromoteDepartments: [],
    canReview: false,
    busy: false,
  })
  const detailRequest = useRef(0)
  const listRequest = useRef(0)
  const promotionsRequest = useRef(0)
  const sharedRequest = useRef(0)

  const loadSettings = useCallback(async (scopeAgentId?: string): Promise<void> => {
    setSettingsLoading(true)
    setSettingsError(undefined)
    try {
      const body = await memoryRequest('memory.settings', {}, scopeAgentId)
      if (body.error !== undefined) throw new Error(body.error)
      setEnabled(body.enabled === true)
      const minutes = numberField(body.consolidationIntervalMinutes, 60)
      const min = numberField(body.intervalMin, 15)
      const max = numberField(body.intervalMax, 1440)
      setConsolidationIntervalMinutes(minutes)
      setIntervalMin(min)
      setIntervalMax(max)
      setIntervalDraft(String(minutes))
      setIntervalError(undefined)
      const subagents = numberField(body.guardianMaxSubagents, 4)
      const subagentsMin = numberField(body.subagentsMin, 1)
      const subagentsMax = numberField(body.subagentsMax, 8)
      setGuardianMaxSubagents(subagents)
      setSubagentsMin(subagentsMin)
      setSubagentsMax(subagentsMax)
      setSubagentsDraft(String(subagents))
      setSubagentsError(undefined)
      setGitRemoteEnabled(body.gitRemoteEnabled === true)
      setGitRemoteError(undefined)
      setGitRemoteSaved(false)
    } catch (error: unknown) {
      setSettingsError(failureText(error))
    } finally {
      setSettingsLoading(false)
    }
  }, [])

  const loadList = useCallback(async (scopeAgentId?: string): Promise<void> => {
    const request = listRequest.current + 1
    listRequest.current = request
    setList(current => ({ status: 'loading', entries: current.entries }))
    try {
      const body = await memoryRequest('memory.list', {}, scopeAgentId)
      if (request !== listRequest.current) return
      if (body.error !== undefined) throw new Error(body.error)
      const entries = Array.isArray(body.entries)
        ? (body.entries as MemoryEntryView[]).filter(entry => typeof entry?.id === 'string' && typeof entry.title === 'string')
        : []
      setList({ status: 'ready', entries })
    } catch (error: unknown) {
      if (request !== listRequest.current) return
      setList({ status: 'error', entries: [], error: failureText(error) })
    }
  }, [])

  const loadPromotions = useCallback(async (scopeAgentId?: string): Promise<void> => {
    const request = promotionsRequest.current + 1
    promotionsRequest.current = request
    try {
      const body = await memoryRequest('memory.promotions', { view: 'review' }, scopeAgentId)
      if (request !== promotionsRequest.current) return
      // A caller without review permission gets a 403 body here; that is a normal
      // page state (the row action and review section stay hidden), not an error.
      if (body.error !== undefined) return
      const promotions = Array.isArray(body.promotions)
        ? (body.promotions as MemoryPromotionView[]).filter(item => typeof item?.id === 'string')
        : []
      const reviewQueue = Array.isArray(body.reviewQueue)
        ? (body.reviewQueue as MemoryReviewItem[]).filter(item => typeof item?.promotion?.id === 'string')
        : []
      const canPromote = typeof body.canPromote === 'object' && body.canPromote !== null
        ? body.canPromote as { global?: unknown; departments?: unknown }
        : {}
      const departments = Array.isArray(canPromote.departments)
        ? canPromote.departments.filter((code): code is string => typeof code === 'string' && code !== '')
        : []
      setPromotion(current => ({
        ...current,
        promotions,
        reviewQueue,
        canPromoteGlobal: canPromote.global === true,
        canPromoteDepartments: departments,
        canReview: body.canReview === true,
      }))
    } catch {
      // Promotion state is an enhancement over the personal page; a failed read must
      // not turn the page into an error screen.
    }
  }, [])

  const loadShared = useCallback(async (scopeAgentId?: string): Promise<void> => {
    const request = sharedRequest.current + 1
    sharedRequest.current = request
    try {
      const body = await memoryRequest('memory.shared', {}, scopeAgentId)
      if (request !== sharedRequest.current) return
      if (body.error !== undefined) return
      const entries = Array.isArray(body.entries)
        ? (body.entries as SharedMemoryView[]).filter(item => typeof item?.id === 'string' && typeof item.title === 'string')
        : []
      setPromotion(current => ({ ...current, shared: entries }))
    } catch {
      // Same rule as loadPromotions: the shared section is optional.
    }
  }, [])

  const loadAgents = useCallback(async (): Promise<void> => {
    let scopeAgentId: string | undefined
    try {
      const body = await memoryRequest('memory.agents')
      if (body.error !== undefined) throw new Error(body.error)
      const listed = Array.isArray(body.agents)
        ? (body.agents as MemoryAgentOption[]).filter(item => (
            typeof item?.id === 'string' && item.id !== ''
            && typeof item?.name === 'string' && item.name !== ''
          ))
        : []
      const defaultId = typeof body.defaultAgentId === 'string'
        && listed.some(item => item.id === body.defaultAgentId)
        ? body.defaultAgentId
        : listed[0]?.id
      setAgents(listed)
      setAgentId(defaultId)
      scopeAgentId = defaultId
    } catch {
      // A Host without memory.agents (or without bot-agent) has only the legacy tree.
      setAgents([])
      setAgentId(undefined)
    }
    await Promise.all([
      loadSettings(scopeAgentId),
      loadList(scopeAgentId),
      loadPromotions(scopeAgentId),
      loadShared(scopeAgentId),
    ])
  }, [loadList, loadPromotions, loadSettings, loadShared])

  useEffect(() => {
    void loadAgents()
  }, [loadAgents])

  const changeAgent = useCallback((next: string | undefined): void => {
    if (next === agentId) return
    setAgentId(next)
    detailRequest.current += 1
    setDetail(undefined)
    setDetailLoading(false)
    setEditing(undefined)
    setForgetTarget(undefined)
    setPromotion(current => ({
      ...current,
      promotions: [],
      reviewQueue: [],
      shared: [],
      canPromoteGlobal: false,
      canPromoteDepartments: [],
      canReview: false,
      busy: false,
      error: undefined,
      notice: undefined,
      target: undefined,
    }))
    setList({ status: 'loading', entries: [] })
    void Promise.all([
      loadList(next),
      loadPromotions(next),
      loadShared(next),
    ])
  }, [agentId, loadList, loadPromotions, loadShared])

  const openDetail = useCallback((entry: MemoryEntryView): void => {
    const request = detailRequest.current + 1
    detailRequest.current = request
    setDetail(entry)
    setDetailLoading(true)
    void memoryRequest('memory.get', { id: entry.id }, agentId)
      .then((body) => {
        if (request !== detailRequest.current) return
        if (body.error === undefined) setDetail(current => current === undefined ? current : detailFromPayload(body, current))
      })
      .catch(() => undefined)
      .finally(() => {
        if (request === detailRequest.current) setDetailLoading(false)
      })
  }, [agentId])

  const closeDetail = useCallback((): void => {
    detailRequest.current += 1
    setDetail(undefined)
    setDetailLoading(false)
  }, [])

  const requestToggle = useCallback((next: boolean): void => {
    setToggleError(undefined)
    setPendingEnabled(next)
  }, [])

  const confirmToggle = useCallback(async (): Promise<void> => {
    const target = pendingEnabled
    if (target === undefined) return
    setToggleBusy(true)
    setToggleError(undefined)
    try {
      const body = await memoryRequest('memory.set-enabled', { enabled: target }, agentId)
      if (body.error !== undefined) throw new Error(body.error)
      setEnabled(typeof body.enabled === 'boolean' ? body.enabled : target)
      if (typeof body.consolidationIntervalMinutes === 'number') {
        setConsolidationIntervalMinutes(body.consolidationIntervalMinutes)
        setIntervalDraft(String(body.consolidationIntervalMinutes))
      }
      setPendingEnabled(undefined)
    } catch (error: unknown) {
      setToggleError(failureText(error))
    } finally {
      setToggleBusy(false)
    }
  }, [agentId, pendingEnabled])

  const openSettings = useCallback((): void => {
    setSettingsSaveError(undefined)
    setSettingsOpen(true)
  }, [])

  /** Close the dialog and drop the drafts: only the footer save writes. */
  const closeSettings = useCallback((): void => {
    setIntervalDraft(String(consolidationIntervalMinutes))
    setSubagentsDraft(String(guardianMaxSubagents))
    setIntervalError(undefined)
    setSubagentsError(undefined)
    setSettingsSaveError(undefined)
    setSettingsOpen(false)
  }, [consolidationIntervalMinutes, guardianMaxSubagents])

  /**
   * The footer save: validate both numeric drafts, then persist them in ONE
   * save-settings call. A validation failure marks its own row and keeps the
   * dialog open; a refused write is reported at dialog level because the single
   * call owns both fields. Success closes the dialog, the skill-page semantics.
   */
  const saveSettings = useCallback(async (): Promise<void> => {
    const minutes = Number(intervalDraft)
    const subagents = Number(subagentsDraft)
    const minutesValid = Number.isInteger(minutes) && minutes >= intervalMin && minutes <= intervalMax
    const subagentsValid = Number.isInteger(subagents) && subagents >= subagentsMin && subagents <= subagentsMax
    setIntervalError(minutesValid ? undefined : t('memoryIntervalInvalid'))
    setSubagentsError(subagentsValid
      ? undefined
      : t('memorySubagentsInvalid').replace('{min}', String(subagentsMin)).replace('{max}', String(subagentsMax)))
    setSettingsSaveError(undefined)
    if (!minutesValid || !subagentsValid) return
    setSettingsSaving(true)
    try {
      const body = await memoryRequest('memory.save-settings', {
        consolidationIntervalMinutes: minutes,
        guardianMaxSubagents: subagents,
      }, agentId)
      if (body.error !== undefined) throw new Error(body.error)
      if (typeof body.enabled === 'boolean') setEnabled(body.enabled)
      const savedMinutes = numberField(body.consolidationIntervalMinutes, minutes)
      const savedSubagents = numberField(body.guardianMaxSubagents, subagents)
      setConsolidationIntervalMinutes(savedMinutes)
      setIntervalDraft(String(savedMinutes))
      setGuardianMaxSubagents(savedSubagents)
      setSubagentsDraft(String(savedSubagents))
      setSettingsOpen(false)
    } catch (error: unknown) {
      setSettingsSaveError(failureText(error))
    } finally {
      setSettingsSaving(false)
    }
  }, [agentId, intervalDraft, subagentsDraft, intervalMin, intervalMax, subagentsMin, subagentsMax, t])

  const saveGitRemote = useCallback(async (next: boolean): Promise<void> => {
    setGitRemoteBusy(true)
    setGitRemoteError(undefined)
    setGitRemoteSaved(false)
    try {
      const body = await memoryRequest('memory.save-settings', { gitRemoteEnabled: next }, agentId)
      if (body.error !== undefined) throw new Error(body.error)
      if (typeof body.enabled === 'boolean') setEnabled(body.enabled)
      // The stored answer wins; a Host that does not report the field keeps the
      // requested value. A failed save leaves the switch where it was.
      setGitRemoteEnabled(typeof body.gitRemoteEnabled === 'boolean' ? body.gitRemoteEnabled : next)
      setGitRemoteSaved(true)
    } catch (error: unknown) {
      setGitRemoteError(failureText(error))
    } finally {
      setGitRemoteBusy(false)
    }
  }, [agentId])

  const runQuickConfig = useCallback(async (): Promise<void> => {
    setQuickConfigBusy(true)
    setQuickConfigError(undefined)
    try {
      const outcome = await startMemoryQuickConfig(quickConfig)
      if (!outcome.ok) {
        setQuickConfigError(t(outcome.failure === 'prompt-failed'
          ? 'memoryQuickConfigPromptFailed'
          : 'memoryQuickConfigSessionFailed'))
      }
    } catch (error: unknown) {
      setQuickConfigError(failureText(error))
    } finally {
      setQuickConfigBusy(false)
    }
  }, [quickConfig, t])

  const startEdit = useCallback((entry: MemoryEntryView): void => {
    setDetail(undefined)
    setEditError(undefined)
    setEditing({ id: entry.id, content: entry.content ?? '' })
  }, [])

  const saveEdit = useCallback(async (): Promise<void> => {
    if (editing === undefined) return
    setEditBusy(true)
    setEditError(undefined)
    try {
      const body = await memoryRequest('memory.update', { id: editing.id, content: editing.content }, agentId)
      if (body.error !== undefined) throw new Error(body.error)
      setList(current => current.status !== 'ready' ? current : {
        status: 'ready',
        entries: current.entries.map(entry => entry.id === editing.id
          ? detailFromPayload(body, { ...entry, content: editing.content })
          : entry),
      })
      setEditing(undefined)
    } catch (error: unknown) {
      setEditError(failureText(error))
    } finally {
      setEditBusy(false)
    }
  }, [agentId, editing])

  const startForget = useCallback((entry: MemoryEntryView): void => {
    setDetail(undefined)
    setForgetError(undefined)
    setForgetTarget(entry)
  }, [])

  const confirmForget = useCallback(async (): Promise<void> => {
    if (forgetTarget === undefined) return
    setForgetBusy(true)
    setForgetError(undefined)
    try {
      const body = await memoryRequest('memory.forget', { id: forgetTarget.id }, agentId)
      if (body.error !== undefined) throw new Error(body.error)
      setList(current => current.status !== 'ready' ? current : {
        status: 'ready',
        entries: current.entries.filter(entry => entry.id !== forgetTarget.id),
      })
      setForgetTarget(undefined)
    } catch (error: unknown) {
      setForgetError(failureText(error))
    } finally {
      setForgetBusy(false)
    }
  }, [agentId, forgetTarget])

  const startPromotion = useCallback((entry: MemoryEntryView): void => {
    setPromotion(current => ({
      ...current,
      error: undefined,
      notice: undefined,
      target: {
        entry,
        scope: current.canPromoteDepartments.length > 0 ? 'department' : 'global',
        confirm: false,
      },
    }))
  }, [])

  const cancelPromotion = useCallback((): void => {
    setPromotion(current => ({ ...current, target: undefined, error: undefined }))
  }, [])

  const changePromotionScope = useCallback((scope: 'department' | 'global'): void => {
    setPromotion(current => current.target === undefined
      ? current
      : { ...current, target: { ...current.target, scope } })
  }, [])

  const changePromotionConfirm = useCallback((confirm: boolean): void => {
    setPromotion(current => current.target === undefined
      ? current
      : { ...current, target: { ...current.target, confirm } })
  }, [])

  const submitPromotion = useCallback(async (): Promise<void> => {
    const target = promotion.target
    if (target === undefined) return
    setPromotion(current => ({ ...current, busy: true, error: undefined, notice: undefined }))
    try {
      const body = await memoryRequest('memory.promote', {
        id: target.entry.id,
        targetScope: target.scope,
        ...(target.scope === 'department' && promotion.canPromoteDepartments.length > 0
          ? { departmentCode: promotion.canPromoteDepartments[0] }
          : {}),
        confirm: target.confirm,
      }, agentId)
      if (body.error !== undefined) throw new Error(body.error)
      const applied = body.applied === true
      setPromotion(current => ({
        ...current,
        busy: false,
        target: undefined,
        error: undefined,
        notice: applied ? t('memoryPromoteApplied') : t('memoryPromotePending'),
      }))
      await Promise.all([loadPromotions(agentId), loadShared(agentId)])
    } catch (error: unknown) {
      setPromotion(current => ({ ...current, busy: false, error: failureText(error) }))
    }
  }, [agentId, loadPromotions, loadShared, promotion.canPromoteDepartments, promotion.target, t])

  const reviewPromotion = useCallback(async (id: string, decision: 'approve' | 'reject'): Promise<void> => {
    setPromotion(current => ({ ...current, busy: true, error: undefined, notice: undefined }))
    try {
      const body = await memoryRequest('memory.review-promotion', { id, decision }, agentId)
      if (body.error !== undefined) throw new Error(body.error)
      setPromotion(current => ({
        ...current,
        busy: false,
        error: undefined,
        notice: decision === 'approve' ? t('memoryReviewApproved') : t('memoryReviewRejected'),
      }))
      await Promise.all([loadPromotions(agentId), loadShared(agentId)])
    } catch (error: unknown) {
      setPromotion(current => ({ ...current, busy: false, error: failureText(error) }))
    }
  }, [agentId, loadPromotions, loadShared, t])

  return (
    <KnowledgeMemoryView
      t={t}
      {...(locale === undefined ? {} : { locale })}
      enabled={enabled}
      settingsLoading={settingsLoading}
      {...(settingsError === undefined ? {} : { settingsError })}
      consolidationIntervalMinutes={consolidationIntervalMinutes}
      intervalMin={intervalMin}
      intervalMax={intervalMax}
      intervalDraft={intervalDraft}
      {...(intervalError === undefined ? {} : { intervalError })}
      onIntervalDraftChange={(value) => {
        setIntervalDraft(value)
        setIntervalError(undefined)
      }}
      guardianMaxSubagents={guardianMaxSubagents}
      subagentsMin={subagentsMin}
      subagentsMax={subagentsMax}
      subagentsDraft={subagentsDraft}
      {...(subagentsError === undefined ? {} : { subagentsError })}
      onSubagentsDraftChange={(value) => {
        setSubagentsDraft(value)
        setSubagentsError(undefined)
      }}
      settingsOpen={settingsOpen}
      onOpenSettings={openSettings}
      onCloseSettings={closeSettings}
      onSaveSettings={() => { void saveSettings() }}
      settingsSaving={settingsSaving}
      {...(settingsSaveError === undefined ? {} : { settingsSaveError })}
      gitRemoteEnabled={gitRemoteEnabled}
      gitRemoteBusy={gitRemoteBusy}
      {...(gitRemoteError === undefined ? {} : { gitRemoteError })}
      gitRemoteSaved={gitRemoteSaved}
      onToggleGitRemote={(next) => { void saveGitRemote(next) }}
      quickConfigBusy={quickConfigBusy}
      {...(quickConfigError === undefined ? {} : { quickConfigError })}
      onQuickConfig={() => { void runQuickConfig() }}
      list={list}
      query={query}
      typeFilter={typeFilter}
      onQueryChange={setQuery}
      onTypeFilterChange={setTypeFilter}
      agents={agents}
      agentId={agentId}
      onAgentChange={changeAgent}
      onToggleRequest={requestToggle}
      {...(pendingEnabled === undefined ? {} : { pendingEnabled })}
      toggleBusy={toggleBusy}
      {...(toggleError === undefined ? {} : { toggleError })}
      onCancelToggle={() => { setPendingEnabled(undefined) }}
      onConfirmToggle={() => { void confirmToggle() }}
      {...(detail === undefined ? {} : { detail })}
      detailLoading={detailLoading}
      onOpenDetail={openDetail}
      onCloseDetail={closeDetail}
      {...(editing === undefined ? {} : { editing })}
      editBusy={editBusy}
      {...(editError === undefined ? {} : { editError })}
      onEditContent={(content) => { setEditing(current => current === undefined ? current : { ...current, content }) }}
      onStartEdit={startEdit}
      onCancelEdit={() => { setEditing(undefined) }}
      onSaveEdit={() => { void saveEdit() }}
      {...(forgetTarget === undefined ? {} : { forgetTarget })}
      forgetBusy={forgetBusy}
      {...(forgetError === undefined ? {} : { forgetError })}
      onStartForget={startForget}
      onCancelForget={() => { setForgetTarget(undefined) }}
      onConfirmForget={() => { void confirmForget() }}
      onRetrySettings={() => { void loadSettings(agentId) }}
      onRetryList={() => { void loadList(agentId) }}
      {...(onOpenSource === undefined ? {} : { onOpenSource })}
      promotion={promotion}
      promotionActions={{
        onStart: startPromotion,
        onCancel: cancelPromotion,
        onScopeChange: changePromotionScope,
        onConfirmChange: changePromotionConfirm,
        onSubmit: () => { void submitPromotion() },
        onReview: (id, decision) => { void reviewPromotion(id, decision) },
      }}
    />
  )
}
