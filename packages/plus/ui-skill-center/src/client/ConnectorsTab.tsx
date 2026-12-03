/**
 * The skill center's connector market: category groups of two-column rows
 * (brand tile, name, one-line description, connect control), and a detail page
 * that owns the enable switch and the per-capability switches. The row body
 * opens the detail; the row's "+" connects without leaving the list, matching
 * the market reference's add affordance.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/ConnectorsTab
 */
import { useMemo, useState, type ReactNode } from 'react'
import {
  Button,
  IconCheckOutlineRegular,
  IconChevronRightOutlineRegular,
  IconPlusOutlineRegular,
  Switch,
  Tag,
  type TagTone,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './SkillCenterPage.module.css'
import { BackGlyph, ExternalGlyph } from './glyphs.tsx'
import { BrandLogo } from './BrandLogo.tsx'
import {
  connectorState,
  visibleCapabilities,
  DEFAULT_INTEGRATOR,
  OTHER_CATEGORY,
  type Connector,
  type ConnectorCapability,
  type ConnectorCatalogue,
} from './connectors.ts'
import type { SkillCenterLocaleKey } from './locales.ts'

/** What the tab currently knows about the catalogue. */
export type ConnectorLoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; catalogue: ConnectorCatalogue }
  | { kind: 'failed'; message: string }

/** The tab's render inputs. */
export interface ConnectorsTabProps {
  state: ConnectorLoadState
  query: string
  /** `connectorId` or `connectorId:capabilityId` while a write is in flight. */
  busyId: string | null
  t(key: SkillCenterLocaleKey): string
  onRetry(): void
  onToggleConnector(connector: Connector, enabled: boolean): void
  onToggleCapability(connector: Connector, capability: ConnectorCapability, enabled: boolean): void
}

/** Group preview cap: four two-column rows before the view-all control. */
const PREVIEW_LIMIT = 8

/** Status label and tone for one connector. */
function statusOf(connector: Connector, t: ConnectorsTabProps['t']): { label: string; tone: TagTone } {
  const state = connectorState(connector)
  if (state === 'error') return { label: t('connector.error'), tone: 'danger' }
  if (state === 'connected') return { label: t('connector.connected'), tone: 'success' }
  return { label: t('connector.disabled'), tone: 'neutral' }
}

/** Whether the query matches a connector or one of its visible capabilities. */
function matchesQuery(connector: Connector, needle: string): boolean {
  if (needle === '') return true
  const values = [
    connector.name,
    connector.vendor ?? '',
    connector.description ?? '',
    connector.category ?? '',
    connector.website ?? '',
    ...visibleCapabilities(connector).flatMap(capability => [capability.name, capability.description ?? '']),
  ]
  return values.some(value => value.toLowerCase().includes(needle))
}

/** The host name a website row shows; unparseable wire text renders verbatim. */
function websiteLabel(website: string): string {
  try {
    return new URL(website).hostname
  } catch {
    // A malformed website string is still the vendor's own text; show it as served.
    return website
  }
}

/** One market row: brand tile, name, description, and the connect control. */
function ConnectorRow({ connector, busy, t, onOpen, onToggleConnector }: {
  connector: Connector
  busy: boolean
  t: ConnectorsTabProps['t']
  onOpen(): void
  onToggleConnector: ConnectorsTabProps['onToggleConnector']
}): ReactNode {
  const status = statusOf(connector, t)
  return (
    <li
      className={css.row}
      data-connector-id={connector.id}
      data-connector-enabled={connector.enabled}
    >
      <button type="button" className={css.rowMain} onClick={onOpen}>
        <BrandLogo id={connector.id} name={connector.name} vendor={connector.vendor} size={40} />
        <span className={css.rowBody}>
          <span className={css.rowTitleRow}>
            <span className={css.rowTitle}>{connector.name}</span>
          </span>
          {connector.description === undefined ? null : (
            <span className={css.rowSummary}>{connector.description}</span>
          )}
        </span>
      </button>
      <div className={css.rowEnd}>
        {connector.enabled
          ? (
            <span className={css.addedTag} data-connector-status={status.tone}>
              <IconCheckOutlineRegular size={12} />
              {status.label}
            </span>
          )
          : (
            <button
              type="button"
              className={css.iconButton}
              aria-label={t('connector.connect') + ' ' + connector.name}
              disabled={busy}
              onClick={() => { onToggleConnector(connector, true) }}
            >
              <IconPlusOutlineRegular size={16} />
            </button>
          )}
      </div>
    </li>
  )
}

/** The detail page: identity, connect control, information card, capabilities. */
function ConnectorDetail({ connector, busy, t, onBack, onToggleConnector, onToggleCapability }: {
  connector: Connector
  busy: boolean
  t: ConnectorsTabProps['t']
  onBack(): void
  onToggleConnector: ConnectorsTabProps['onToggleConnector']
  onToggleCapability: ConnectorsTabProps['onToggleCapability']
}): ReactNode {
  const status = statusOf(connector, t)
  const capabilities = visibleCapabilities(connector)
  const category = connector.category ?? OTHER_CATEGORY
  return (
    <div className={css.connectorDetail} data-connector-detail={connector.id}>
      <button type="button" className={css.detailBack} onClick={onBack}>
        <BackGlyph size={14} />
        {t('connector.back')}
      </button>
      <div className={css.connectorDetailHead}>
        <BrandLogo id={connector.id} name={connector.name} vendor={connector.vendor} size={56} />
        <div className={css.connectorDetailIdentity}>
          <div className={css.connectorDetailName}>
            {connector.name}
            <Tag tone={status.tone}>{status.label}</Tag>
          </div>
          {connector.description === undefined ? null : (
            <div className={css.connectorDetailDesc}>{connector.description}</div>
          )}
        </div>
        <Button
          variant={connector.enabled ? 'outline' : 'primary'}
          disabled={busy}
          icon={connector.enabled ? undefined : <IconPlusOutlineRegular size={14} />}
          onClick={() => { onToggleConnector(connector, !connector.enabled) }}
        >
          {connector.enabled ? t('connector.disconnect') : t('connector.connect')}
        </Button>
      </div>
      {connector.enabled && connector.error !== undefined ? (
        <p className={css.connectorError} role="status">{connector.error}</p>
      ) : null}
      <h3 className={css.infoHeading}>{t('connector.info')}</h3>
      <section className={css.infoCard} data-connector-info>
        {connector.description === undefined ? null : (
          <p className={css.infoDesc}>{connector.description}</p>
        )}
        <div className={css.infoRow}>
          <span className={css.infoLabel}>{t('connector.developer')}</span>
          <span className={css.infoValue}>{connector.developer ?? connector.vendor ?? '—'}</span>
        </div>
        <div className={css.infoRow}>
          <span className={css.infoLabel}>{t('connector.integrator')}</span>
          <span className={css.infoValue}>{connector.integrator ?? DEFAULT_INTEGRATOR}</span>
        </div>
        <div className={css.infoRow}>
          <span className={css.infoLabel}>{t('connector.category')}</span>
          <span className={css.infoValue}>{category === OTHER_CATEGORY ? t('connector.groupOther') : category}</span>
        </div>
        {connector.website === undefined ? null : (
          <div className={css.infoRow}>
            <span className={css.infoLabel}>{t('connector.website')}</span>
            <a className={css.infoLink} href={connector.website} target="_blank" rel="noreferrer">
              {websiteLabel(connector.website)}
              <ExternalGlyph size={12} />
            </a>
          </div>
        )}
      </section>
      {connector.enabled && capabilities.length > 0 ? (
        <div className={css.capabilityList} data-connector-capabilities>
          <div className={css.capabilityTitle}>{t('connector.capabilities')}</div>
          {capabilities.map((capability) => {
            const unavailable = capability.unavailableReason !== undefined
            return (
              <div
                className={css.capabilityRow}
                key={capability.id}
                data-capability-id={capability.id}
                data-capability-enabled={capability.enabled}
              >
                <div className={css.capabilityCopy}>
                  <div className={css.capabilityName}>{capability.name}</div>
                  {capability.description === undefined ? null : (
                    <div className={css.capabilityDescription}>{capability.description}</div>
                  )}
                  {capability.unavailableReason === undefined ? null : (
                    <div className={css.capabilityReason}>{t('connector.unavailable')} · {capability.unavailableReason}</div>
                  )}
                </div>
                <Switch
                  checked={capability.enabled}
                  disabled={busy || unavailable}
                  label={(capability.enabled ? t('connector.disable') : t('connector.enable')) + ' ' + capability.name}
                  onChange={(next) => { onToggleCapability(connector, capability, next) }}
                />
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

/**
 * Render the connector tab body.
 * @param props - catalogue state, search text, and the two write handlers.
 * @returns the grouped market rows, the open detail page, or a status.
 */
export function ConnectorsTab(props: ConnectorsTabProps): ReactNode {
  const { state, query, busyId, t, onRetry, onToggleConnector, onToggleCapability } = props
  const [openId, setOpenId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const needle = query.trim().toLowerCase()
  const groups = useMemo(() => {
    if (state.kind !== 'ready') return []
    const connectors = state.catalogue.connectors.filter(connector => matchesQuery(connector, needle))
    const byCategory = new Map<string, Connector[]>()
    for (const connector of connectors) {
      const key = connector.category ?? OTHER_CATEGORY
      const list = byCategory.get(key)
      if (list === undefined) byCategory.set(key, [connector])
      else list.push(connector)
    }
    return [...byCategory.entries()]
      .map(([key, connectors]) => ({ key, connectors }))
      .sort((a, b) => b.connectors.length - a.connectors.length || a.key.localeCompare(b.key))
  }, [state, needle])
  if (state.kind === 'loading') return <div className={css.status}>{t('connector.loading')}</div>
  if (state.kind === 'failed') {
    return (
      <div className={css.connectorFailed} role="alert" data-connector-failed>
        <span>{t('connector.failed')}：{state.message}</span>
        <Button variant="outline" size="sm" onClick={onRetry}>{t('connector.retry')}</Button>
      </div>
    )
  }
  const open = openId === null ? undefined : state.catalogue.connectors.find(connector => connector.id === openId)
  if (open !== undefined) {
    const busy = busyId === open.id || busyId?.startsWith(open.id + ':') === true
    return (
      <ConnectorDetail
        connector={open}
        busy={busy}
        t={t}
        onBack={() => { setOpenId(null) }}
        onToggleConnector={onToggleConnector}
        onToggleCapability={onToggleCapability}
      />
    )
  }
  const toggleGroup = (key: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  return (
    <div className={css.connectorTab} data-connector-catalogue data-demo={state.catalogue.demo}>
      {state.catalogue.demo ? (
        <div className={css.connectorDemoNote} role="status">
          <span className={css.connectorDemoTag}>{t('connector.demoTag')}</span>
          {t('connector.demo')}
        </div>
      ) : null}
      {groups.length === 0 ? (
        <div className={css.status}>
          {state.catalogue.connectors.length === 0 ? t('connector.empty') : t('connector.noMatches')}
        </div>
      ) : groups.map((group) => {
        const isExpanded = expanded.has(group.key)
        const shown = isExpanded ? group.connectors : group.connectors.slice(0, PREVIEW_LIMIT)
        const busyOf = (connector: Connector): boolean => busyId === connector.id || busyId?.startsWith(connector.id + ':') === true
        return (
          <div className={css.group} key={group.key}>
            <h2 className={css.groupTitle}>
              {group.key === OTHER_CATEGORY ? t('connector.groupOther') : group.key}
              <span className={css.groupCount}>{group.connectors.length}</span>
              {group.connectors.length > PREVIEW_LIMIT ? (
                <button type="button" className={css.viewAll} data-connector-view-all={group.key} onClick={() => { toggleGroup(group.key) }}>
                  {isExpanded ? t('group.viewLess') : t('group.viewAll')}
                  <IconChevronRightOutlineRegular size={14} />
                </button>
              ) : null}
            </h2>
            <ul className={css.cards}>
              {shown.map(connector => (
                <ConnectorRow
                  key={connector.id}
                  connector={connector}
                  busy={busyOf(connector)}
                  t={t}
                  onOpen={() => { setOpenId(connector.id) }}
                  onToggleConnector={onToggleConnector}
                />
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}
