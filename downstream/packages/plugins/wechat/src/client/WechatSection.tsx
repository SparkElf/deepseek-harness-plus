/**
 * The WeChat connect-page section: risk disclosure, bridge status, endpoint and
 * token configuration, the master kill switch, login QR, and the group
 * whitelist. Reads and writes only the plugin's own authenticated /api/wechat
 * routes; the token is write-only and never echoed.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Input, StateDot, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { WechatKey } from './locales.ts'
import css from './WechatSection.module.css'

/** The status view the Host route answers. */
export interface StatusView {
  phase: 'stopped' | 'connecting' | 'running' | 'version-mismatch' | 'logged-out' | 'failed'
  endpoint: string
  enabled: boolean
  nickname: string
  wxid: string
  wechatVersion: string
  wcfVersion: string
  mode: string
  groupCount: number
  reason: string
}

/** The config view the Host route answers; the token itself never crosses. */
export interface ConfigView {
  endpoint: string
  tokenSet: boolean
  enabled: boolean
  fallback: string
  pinnedWechatVersion: string
  pinnedWcfVersion: string
  atSender: boolean
  sessionCwd: string
  sessionAgentId: string
  sessionPreset: string
  auditLog: boolean
  auditLogPath: string
}

/** One merged group row. */
export interface GroupRow {
  roomId: string
  name: string
  memberCount: number
  whitelisted: boolean
  enabled: boolean
  sessionId: string
  agentId: string
}

/** Whitelist mutations the section can issue. */
export type WhitelistAction = 'add' | 'remove' | 'enable' | 'disable' | 'reset' | 'setAgent'

/** Optional fields a whitelist mutation carries. */
export interface WhitelistPatch {
  name?: string
  agentId?: string
}

/** The Host operations the browser entry injects. */
export interface WechatFace {
  loadStatus: () => Promise<StatusView>
  loadConfig: () => Promise<ConfigView>
  saveConfig: (patch: Record<string, unknown>) => Promise<ConfigView>
  loadGroups: () => Promise<{ serviceAvailable: boolean; groups: GroupRow[] }>
  whitelist: (action: WhitelistAction, roomId: string, patch?: WhitelistPatch) => Promise<void>
  openSession: (sessionId: string) => Promise<void>
  loadQr: () => Promise<{ qrBase64: string }>
  kill: (enabled: boolean) => Promise<void>
}

type Props = InjectFace<WechatFace> & { t: Translate<WechatKey> }

const PHASE_KEY: Record<StatusView['phase'], WechatKey> = {
  stopped: 'phaseStopped',
  connecting: 'phaseConnecting',
  running: 'phaseRunning',
  'version-mismatch': 'phaseVersionMismatch',
  'logged-out': 'phaseLoggedOut',
  failed: 'phaseFailed',
}

const PHASE_DOT: Record<StatusView['phase'], 'done' | 'warning' | 'error' | 'idle' | 'ongoing'> = {
  stopped: 'idle',
  connecting: 'ongoing',
  running: 'done',
  'version-mismatch': 'error',
  'logged-out': 'warning',
  failed: 'error',
}

/** The connect-page section registered into the bundle page's config slot. */
export function WechatSection(props: Props): ReactNode {
  const { t } = props
  const [status, setStatus] = useState<StatusView | undefined>()
  const [config, setConfig] = useState<ConfigView | undefined>()
  const [groups, setGroups] = useState<{ serviceAvailable: boolean; groups: GroupRow[] } | undefined>()
  const [token, setToken] = useState('')
  const [qr, setQr] = useState<string | undefined>()
  const [notice, setNotice] = useState('')
  const [groupNotice, setGroupNotice] = useState('')
  const [dmWxid, setDmWxid] = useState('')
  const [agentDrafts, setAgentDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState('')
  const mounted = useRef(true)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const [nextStatus, nextConfig, nextGroups] = await Promise.all([
        props.loadStatus(), props.loadConfig(), props.loadGroups(),
      ])
      if (!mounted.current) return
      setStatus(nextStatus)
      setConfig(nextConfig)
      setGroups(nextGroups)
      setLoadError('')
    } catch (error) {
      if (mounted.current) setLoadError(error instanceof Error ? error.message : String(error))
    }
  }, [props])

  useEffect(() => {
    mounted.current = true
    void refresh()
    const timer = setInterval(() => { void refresh() }, 5000)
    return () => {
      mounted.current = false
      clearInterval(timer)
    }
  }, [refresh])

  useEffect(() => {
    if (status?.phase !== 'logged-out') {
      setQr(undefined)
      return
    }
    let live = true
    props.loadQr().then(value => { if (live) setQr(value.qrBase64) }).catch(() => { if (live) setQr('') })
    return () => { live = false }
  }, [status?.phase, props])

  const save = async (patch: Record<string, unknown>): Promise<void> => {
    setBusy(true)
    setNotice('')
    try {
      const next = await props.saveConfig(patch)
      if (!mounted.current) return
      setConfig(next)
      setToken('')
      setNotice(t('saved'))
      await refresh()
    } catch (error) {
      if (mounted.current) setNotice(`${t('saveFailed')}: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const editWhitelist = async (action: WhitelistAction, roomId: string, patch?: WhitelistPatch): Promise<boolean> => {
    setBusy(true)
    setGroupNotice('')
    try {
      await props.whitelist(action, roomId, patch)
      await refresh()
      return true
    } catch (error) {
      if (mounted.current) setGroupNotice(error instanceof Error ? error.message : String(error))
      return false
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const set = (patch: Record<string, unknown>): void => {
    setConfig(previous => previous === undefined ? previous : { ...previous, ...patch } as ConfigView)
  }

  const agentDraftOf = (group: GroupRow): string => agentDrafts[group.roomId] ?? group.agentId

  const clearAgentDraft = (roomId: string): void => {
    setAgentDrafts(previous => {
      if (!(roomId in previous)) return previous
      const next = { ...previous }
      delete next[roomId]
      return next
    })
  }

  const saveAgent = async (group: GroupRow): Promise<void> => {
    const agentId = agentDraftOf(group).trim()
    const ok = await editWhitelist('setAgent', group.roomId, { agentId })
    if (ok) clearAgentDraft(group.roomId)
  }

  const openRoomSession = (sessionId: string): void => {
    setGroupNotice('')
    void props.openSession(sessionId).catch((error: unknown) => {
      if (mounted.current) setGroupNotice(`${t('openFailed')}: ${error instanceof Error ? error.message : String(error)}`)
    })
  }

  return (
    <div className={css.section} data-wechat-section>
      <div className={css.risk} role="note">
        <span className={css.riskTitle}>{t('riskTitle')}</span>
        <span className={css.riskBody}>{t('riskBody')}</span>
      </div>

      <div className={css.card}>
        <span className={css.cardTitle}>{t('statusTitle')}</span>
        {loadError !== '' && (
          <div className={css.actions}>
            <span className={css.reason}>{t('loadFailed')}: {loadError}</span>
            <Button variant="outline" size="sm" onClick={() => { void refresh() }}>{t('retry')}</Button>
          </div>
        )}
        {status !== undefined && (
          <>
            <div className={css.statusRow} role="status">
              <StateDot state={PHASE_DOT[status.phase]} />
              <span>{t(PHASE_KEY[status.phase])}</span>
              <Button variant="outline" size="sm" onClick={() => { void refresh() }}>{t('refresh')}</Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                title={t('emergencyKillHint')}
                onClick={() => { void props.kill(true).then(() => refresh()) }}
              >
                {t('emergencyKill')}
              </Button>
            </div>
            <div className={css.statusMeta}>
              {status.nickname !== '' && <span>{t('loggedInAs')}: {status.nickname}</span>}
              {status.wechatVersion !== '' && <span>{t('versions')}: WeChat {status.wechatVersion}{status.wcfVersion !== '' && ` · WCF ${status.wcfVersion}`}</span>}
              <span>{t('mode')}: {status.mode}</span>
              <span>{t('groupsCount')}: {status.groupCount}</span>
            </div>
            {status.reason !== '' && <span className={css.reason}>{status.reason}</span>}
          </>
        )}
      </div>

      {status?.phase === 'logged-out' && (
        <div className={css.card}>
          <span className={css.cardTitle}>{t('qrTitle')}</span>
          <span className={css.hint}>{t('qrHint')}</span>
          <div className={css.qr}>
            {qr === undefined && <span className={css.hint}>…</span>}
            {qr === '' && <span className={css.reason}>{t('qrFailed')}</span>}
            {qr !== undefined && qr !== '' && <img className={css.qrImage} src={`data:image/png;base64,${qr}`} alt={t('qrAlt')} />}
            <Button variant="outline" size="sm" onClick={() => {
              setQr(undefined)
              props.loadQr().then(value => { setQr(value.qrBase64) }).catch(() => { setQr('') })
            }}
            >
              {t('qrRefresh')}
            </Button>
          </div>
        </div>
      )}

      {config !== undefined && (
        <div className={css.card}>
          <label className={css.field} htmlFor="dsh-wechat-endpoint">
            <span className={css.fieldLabel}>{t('endpoint')}</span>
            <span className={css.hint}>{t('endpointHint')}</span>
            <Input
              id="dsh-wechat-endpoint"
              className={css.control}
              type="url"
              value={config.endpoint}
              onChange={event => { set({ endpoint: event.currentTarget.value }) }}
            />
          </label>
          <label className={css.field} htmlFor="dsh-wechat-token">
            <span className={css.fieldLabel}>{t('token')}</span>
            <span className={css.hint}>{t('tokenHint')}</span>
            <Input
              id="dsh-wechat-token"
              className={css.control}
              type="password"
              value={token}
              placeholder={config.tokenSet ? t('tokenConfigured') : undefined}
              onChange={event => { setToken(event.currentTarget.value) }}
            />
          </label>
          <div className={css.switchRow}>
            <span className={css.fieldLabel} title={t('masterSwitchHint')}>{t('masterSwitch')}</span>
            <Switch
              checked={config.enabled}
              disabled={busy}
              label={t('masterSwitch')}
              onChange={next => { void save({ enabled: next }) }}
            />
          </div>
          <div className={css.switchRow}>
            <span className={css.fieldLabel} title={t('fallbackHint')}>{t('fallback')}</span>
            <select
              value={config.fallback}
              aria-label={t('fallback')}
              onChange={event => { void save({ fallback: event.currentTarget.value }) }}
            >
              <option value="off">{t('fallbackOff')}</option>
              <option value="wxauto">{t('fallbackWxauto')}</option>
            </select>
          </div>
          <div className={css.switchRow}>
            <span className={css.fieldLabel}>{t('atSender')}</span>
            <Switch checked={config.atSender} disabled={busy} label={t('atSender')} onChange={next => { void save({ atSender: next }) }} />
          </div>
          <div className={css.switchRow}>
            <span className={css.fieldLabel} title={t('auditLogHint')}>{t('auditLog')}</span>
            <Switch checked={config.auditLog} disabled={busy} label={t('auditLog')} onChange={next => { void save({ auditLog: next }) }} />
          </div>
          <span className={css.hint}>{t('auditLogHint')}</span>
          <label className={css.field} htmlFor="dsh-wechat-audit-path">
            <span className={css.fieldLabel}>{t('auditLogPath')}</span>
            <span className={css.hint}>{t('auditLogPathHint')}</span>
            <Input id="dsh-wechat-audit-path" className={css.control} value={config.auditLogPath} onChange={event => { set({ auditLogPath: event.currentTarget.value }) }} />
          </label>
          <label className={css.field} htmlFor="dsh-wechat-cwd">
            <span className={css.fieldLabel}>{t('sessionCwd')}</span>
            <span className={css.hint}>{t('sessionCwdHint')}</span>
            <Input id="dsh-wechat-cwd" className={css.control} value={config.sessionCwd} onChange={event => { set({ sessionCwd: event.currentTarget.value }) }} />
          </label>
          <label className={css.field} htmlFor="dsh-wechat-agent">
            <span className={css.fieldLabel}>{t('sessionAgentId')}</span>
            <span className={css.hint}>{t('sessionAgentIdHint')}</span>
            <Input id="dsh-wechat-agent" className={css.control} value={config.sessionAgentId} onChange={event => { set({ sessionAgentId: event.currentTarget.value }) }} />
          </label>
          <label className={css.field} htmlFor="dsh-wechat-preset">
            <span className={css.fieldLabel}>{t('sessionPreset')}</span>
            <span className={css.hint}>{t('sessionPresetHint')}</span>
            <Input id="dsh-wechat-preset" className={css.control} value={config.sessionPreset} onChange={event => { set({ sessionPreset: event.currentTarget.value }) }} />
          </label>
          <div className={css.actions}>
            <Button
              variant="primary"
              size="sm"
              disabled={busy}
              onClick={() => {
                void save({
                  endpoint: config.endpoint,
                  sessionCwd: config.sessionCwd,
                  sessionAgentId: config.sessionAgentId,
                  sessionPreset: config.sessionPreset,
                  auditLog: config.auditLog,
                  auditLogPath: config.auditLogPath,
                  ...token === '' ? {} : { token },
                })
              }}
            >
              {busy ? t('saving') : t('save')}
            </Button>
            {notice !== '' && <span className={css.notice} role="status">{notice}</span>}
          </div>
        </div>
      )}

      <div className={css.card}>
        <span className={css.cardTitle}>{t('whitelistTitle')}</span>
        <span className={css.hint}>{t('whitelistHint')}</span>
        <div className={css.dmForm}>
          <label htmlFor="dsh-wechat-dm-wxid" className={css.fieldLabel}>{t('dmWxid')}</label>
          <Input
            id="dsh-wechat-dm-wxid"
            className={`${css.control} ${css.dmInput}`}
            value={dmWxid}
            placeholder={t('dmWxidPlaceholder')}
            onChange={event => { setDmWxid(event.currentTarget.value) }}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={busy || dmWxid.trim() === ''}
            onClick={() => {
              const wxid = dmWxid.trim()
              void editWhitelist('add', wxid, { name: wxid }).then(ok => { if (ok) setDmWxid('') })
            }}
          >
            {t('dmAdd')}
          </Button>
        </div>
        <span className={css.hint}>{t('dmWxidHint')}</span>
        {groupNotice !== '' && <span className={css.reason} role="status">{groupNotice}</span>}
        {groups !== undefined && !groups.serviceAvailable && <span className={css.hint}>{t('serviceUnavailable')}</span>}
        <div className={css.groupTable}>
          {(groups?.groups ?? []).length === 0 && <span className={css.hint}>{t('whitelistEmpty')}</span>}
          {(groups?.groups ?? []).map(group => (
            <div className={css.groupRow} key={group.roomId} data-wechat-group={group.roomId}>
              <div className={css.groupHead}>
                <span className={css.groupName} title={group.roomId}>{group.name === '' ? group.roomId : group.name}</span>
                <span className={css.groupMeta}>{group.memberCount > 0 ? `${String(group.memberCount)} ${t('membersSuffix')}` : ''}</span>
                {group.whitelisted
                  ? (
                      <>
                        <Switch
                          checked={group.enabled}
                          disabled={busy}
                          label={t('groupEnabled')}
                          onChange={next => { void editWhitelist(next ? 'enable' : 'disable', group.roomId) }}
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            void editWhitelist('remove', group.roomId).then(ok => { if (ok) clearAgentDraft(group.roomId) })
                          }}
                        >
                          {t('groupRemove')}
                        </Button>
                      </>
                    )
                  : (
                      <Button variant="outline" size="sm" disabled={busy} onClick={() => { void editWhitelist('add', group.roomId, { name: group.name }) }}>
                        {t('groupAdd')}
                      </Button>
                    )}
              </div>
              {group.whitelisted && (
                <div className={css.groupDetails}>
                  <div className={css.groupLine}>
                    <span className={css.groupMeta}>{t('groupSession')}: {group.sessionId === '' ? t('groupNoSession') : group.sessionId}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || group.sessionId === ''}
                      onClick={() => { openRoomSession(group.sessionId) }}
                    >
                      {t('groupOpenSession')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || group.sessionId === ''}
                      title={t('groupResetSessionHint')}
                      onClick={() => { void editWhitelist('reset', group.roomId) }}
                    >
                      {t('groupResetSession')}
                    </Button>
                  </div>
                  <div className={css.groupLine}>
                    <label className={css.groupAgentLabel} htmlFor={`dsh-wechat-group-agent-${group.roomId}`}>{t('groupAgentId')}</label>
                    <Input
                      id={`dsh-wechat-group-agent-${group.roomId}`}
                      className={`${css.control} ${css.groupAgentInput}`}
                      value={agentDraftOf(group)}
                      placeholder={t('groupAgentIdPlaceholder')}
                      title={t('groupAgentIdHint')}
                      onChange={event => {
                        const value = event.currentTarget.value
                        setAgentDrafts(previous => ({ ...previous, [group.roomId]: value }))
                      }}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || agentDraftOf(group).trim() === group.agentId}
                      onClick={() => { void saveAgent(group) }}
                    >
                      {t('groupAgentSave')}
                    </Button>
                  </div>
                  <span className={css.hint}>{t('groupAgentIdHint')}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
