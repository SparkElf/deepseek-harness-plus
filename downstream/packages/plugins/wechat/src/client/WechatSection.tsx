/**
 * The WeChat connect-page section: risk disclosure, bridge status, endpoint and
 * token configuration, the master kill switch, login QR, and the group
 * whitelist. Reads and writes only the plugin's own authenticated /api/wechat
 * routes (plus the read-only bot list and preset roster for the agent selects);
 * the token is write-only and never echoed.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Input, StateDot, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { AgentOption, PresetOption } from './choices.ts'
import { buildAgentOptions, buildPresetOptions, isValidEndpoint, shortSessionId } from './choices.ts'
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
  loadAgents: () => Promise<AgentOption[]>
  loadPresets: () => Promise<PresetOption[]>
  whitelist: (action: WhitelistAction, roomId: string, patch?: WhitelistPatch) => Promise<void>
  openSession: (sessionId: string) => Promise<void>
  loadQr: () => Promise<{ qrBase64: string }>
  kill: (enabled: boolean) => Promise<void>
}

type Props = InjectFace<WechatFace> & { t: Translate<WechatKey> }

/** One asynchronously loaded select source. */
type ChoicesState<T> = { status: 'loading' } | { status: 'ready'; items: T[] } | { status: 'error' }

/** One inline success or failure notice. */
interface Notice {
  kind: 'ok' | 'error'
  text: string
}

/** Unsaved values of the config card's deferred form. */
interface ConfigForm {
  endpoint: string
  token: string
  auditLogPath: string
  sessionCwd: string
  sessionAgentId: string
  sessionPreset: string
}

function formOf(config: ConfigView): ConfigForm {
  return {
    endpoint: config.endpoint,
    token: '',
    auditLogPath: config.auditLogPath,
    sessionCwd: config.sessionCwd,
    sessionAgentId: config.sessionAgentId,
    sessionPreset: config.sessionPreset,
  }
}

function formMatches(config: ConfigView, form: ConfigForm): boolean {
  return form.endpoint === config.endpoint
    && form.token === ''
    && form.auditLogPath === config.auditLogPath
    && form.sessionCwd === config.sessionCwd
    && form.sessionAgentId === config.sessionAgentId
    && form.sessionPreset === config.sessionPreset
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const PHASE_KEY: Record<StatusView['phase'], WechatKey> = {
  stopped: 'phaseStopped',
  connecting: 'phaseConnecting',
  running: 'phaseRunning',
  'version-mismatch': 'phaseVersionMismatch',
  'logged-out': 'phaseLoggedOut',
  failed: 'phaseFailed',
}

const MODE_KEY: Record<string, WechatKey> = {
  wcf: 'modeWcf',
  hook4: 'modeHook4',
  wxauto: 'modeWxauto',
}

const PHASE_DOT: Record<StatusView['phase'], 'done' | 'warning' | 'error' | 'idle' | 'ongoing'> = {
  stopped: 'idle',
  connecting: 'ongoing',
  running: 'done',
  'version-mismatch': 'error',
  'logged-out': 'warning',
  failed: 'error',
}

function modeLabel(mode: string, t: Translate<WechatKey>): string {
  const key = MODE_KEY[mode]
  return key === undefined ? mode : t(key)
}

/** The connect-page section registered into the bundle page's config slot. */
export function WechatSection(props: Props): ReactNode {
  const { t } = props
  const [status, setStatus] = useState<StatusView | undefined>()
  const [config, setConfig] = useState<ConfigView | undefined>()
  const [form, setForm] = useState<ConfigForm | undefined>()
  const [groups, setGroups] = useState<{ serviceAvailable: boolean; groups: GroupRow[] } | undefined>()
  const [agents, setAgents] = useState<ChoicesState<AgentOption>>({ status: 'loading' })
  const [presets, setPresets] = useState<ChoicesState<PresetOption>>({ status: 'loading' })
  const [qr, setQr] = useState<string | undefined>()
  const [notice, setNotice] = useState<Notice | undefined>()
  const [statusNotice, setStatusNotice] = useState<Notice | undefined>()
  const [groupNotice, setGroupNotice] = useState('')
  const [dmWxid, setDmWxid] = useState('')
  const [agentDrafts, setAgentDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [savingConfig, setSavingConfig] = useState(false)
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
      if (mounted.current) setLoadError(messageOf(error))
    }
  }, [props])

  const loadChoices = useCallback(async (): Promise<void> => {
    const [agentResult, presetResult] = await Promise.allSettled([props.loadAgents(), props.loadPresets()])
    if (!mounted.current) return
    setAgents(agentResult.status === 'fulfilled' ? { status: 'ready', items: agentResult.value } : { status: 'error' })
    setPresets(presetResult.status === 'fulfilled' ? { status: 'ready', items: presetResult.value } : { status: 'error' })
  }, [props])

  const refreshAll = (): void => {
    void refresh()
    void loadChoices()
  }

  useEffect(() => {
    mounted.current = true
    void refresh()
    void loadChoices()
    const timer = setInterval(() => { void refresh() }, 5000)
    return () => {
      mounted.current = false
      clearInterval(timer)
    }
  }, [refresh, loadChoices])

  useEffect(() => {
    if (config === undefined) return
    setForm(previous => previous === undefined || formMatches(config, previous) ? formOf(config) : previous)
  }, [config])

  useEffect(() => {
    if (status?.phase !== 'logged-out') {
      setQr(undefined)
      return
    }
    let live = true
    props.loadQr().then(value => { if (live) setQr(value.qrBase64) }).catch(() => { if (live) setQr('') })
    return () => { live = false }
  }, [status?.phase, props])

  const persistConfig = async (patch: Record<string, unknown>, onSaved?: (next: ConfigView) => void): Promise<void> => {
    setBusy(true)
    setSavingConfig(true)
    setNotice(undefined)
    try {
      const next = await props.saveConfig(patch)
      if (!mounted.current) return
      setConfig(next)
      onSaved?.(next)
      setNotice({ kind: 'ok', text: t('saved') })
      await refresh()
    } catch (error) {
      if (mounted.current) setNotice({ kind: 'error', text: `${t('saveFailed')}: ${messageOf(error)}` })
    } finally {
      if (mounted.current) {
        setBusy(false)
        setSavingConfig(false)
      }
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
      if (mounted.current) setGroupNotice(`${t('whitelistFailed')}: ${messageOf(error)}`)
      return false
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const setFormField = (patch: Partial<ConfigForm>): void => {
    setForm(previous => previous === undefined ? previous : { ...previous, ...patch })
    setNotice(undefined)
  }

  const dirty = config !== undefined && form !== undefined && !formMatches(config, form)
  const endpointValid = form === undefined || isValidEndpoint(form.endpoint)
  const presetMuted = form !== undefined && form.sessionAgentId.trim() !== ''
  const globalAgentOptions = buildAgentOptions(
    agents.status === 'ready' ? agents.items : [],
    form?.sessionAgentId ?? '',
    id => agents.status === 'loading' ? id : t('agentOptionMissing', { id }),
  )
  const globalPresetOptions = buildPresetOptions(
    presets.status === 'ready' ? presets.items : [],
    agents.status === 'ready' ? agents.items : [],
    form?.sessionPreset ?? '',
    id => presets.status === 'loading' ? id : t('presetOptionMissing', { id }),
  )

  const saveForm = (): void => {
    if (form === undefined || !dirty || !isValidEndpoint(form.endpoint)) return
    const patch: Record<string, unknown> = {
      endpoint: form.endpoint.trim(),
      auditLogPath: form.auditLogPath,
      sessionCwd: form.sessionCwd,
      sessionAgentId: form.sessionAgentId.trim(),
      sessionPreset: form.sessionPreset.trim(),
    }
    if (form.token !== '') patch.token = form.token
    void persistConfig(patch, (next) => { setForm(formOf(next)) })
  }

  const emergencyStop = (): void => {
    setBusy(true)
    setStatusNotice(undefined)
    void props.kill(true)
      .then(async () => {
        if (!mounted.current) return
        setStatusNotice({ kind: 'ok', text: t('killDone') })
        await refresh()
      })
      .catch((error: unknown) => {
        if (mounted.current) setStatusNotice({ kind: 'error', text: `${t('killFailed')}: ${messageOf(error)}` })
      })
      .finally(() => { if (mounted.current) setBusy(false) })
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

  const addDm = (): void => {
    const wxid = dmWxid.trim()
    if (wxid === '' || busy) return
    void editWhitelist('add', wxid, { name: wxid }).then(ok => { if (ok) setDmWxid('') })
  }

  const openRoomSession = (sessionId: string): void => {
    setGroupNotice('')
    void props.openSession(sessionId).catch((error: unknown) => {
      if (mounted.current) setGroupNotice(`${t('openFailed')}: ${messageOf(error)}`)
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
            <span className={css.reason} role="alert">{t('loadFailed')}: {loadError}</span>
            <Button variant="outline" size="sm" onClick={refreshAll}>{t('retry')}</Button>
          </div>
        )}
        {status === undefined && loadError === '' && <span className={css.hint}>{t('loading')}</span>}
        {status !== undefined && (
          <>
            <div className={css.statusRow} role="status">
              <StateDot state={PHASE_DOT[status.phase]} />
              <span>{t(PHASE_KEY[status.phase])}</span>
              <Button variant="outline" size="sm" disabled={busy} onClick={refreshAll}>{t('refresh')}</Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                title={t('emergencyKillHint')}
                onClick={emergencyStop}
              >
                {t('emergencyKill')}
              </Button>
            </div>
            <div className={css.statusMeta}>
              {status.nickname !== '' && <span>{t('loggedInAs')}: {status.nickname}</span>}
              {status.wechatVersion !== '' && <span>{t('versions')}: WeChat {status.wechatVersion}{status.wcfVersion !== '' && ` · WeChatFerry ${status.wcfVersion}`}</span>}
              {status.mode !== '' && <span>{t('mode')}: {modeLabel(status.mode, t)}</span>}
              <span>{t('groupsCount')}: {status.groupCount}</span>
            </div>
            {status.reason !== '' && <span className={css.reason}>{status.reason}</span>}
          </>
        )}
        {statusNotice !== undefined && (
          <span
            className={statusNotice.kind === 'error' ? css.noticeError : css.noticeSuccess}
            role={statusNotice.kind === 'error' ? 'alert' : 'status'}
          >
            {statusNotice.text}
          </span>
        )}
      </div>

      {status?.phase === 'logged-out' && (
        <div className={css.card}>
          <span className={css.cardTitle}>{t('qrTitle')}</span>
          <span className={css.hint}>{t('qrHint')}</span>
          <div className={css.qr}>
            {qr === undefined && <span className={css.hint}>{t('loading')}</span>}
            {qr === '' && <span className={css.reason}>{t('qrFailed')}</span>}
            {qr !== undefined && qr !== '' && <img className={css.qrImage} src={`data:image/png;base64,${qr}`} alt={t('qrAlt')} />}
            <Button variant="outline" size="sm" onClick={() => {
              setQr(undefined)
              props.loadQr().then(value => { if (mounted.current) setQr(value.qrBase64) }).catch(() => { if (mounted.current) setQr('') })
            }}
            >
              {t('qrRefresh')}
            </Button>
          </div>
        </div>
      )}

      {config !== undefined && form !== undefined && (
        <div className={css.card}>
          <label className={css.field} htmlFor="dsh-wechat-endpoint">
            <span className={css.fieldLabel}>{t('endpoint')}</span>
            <span className={css.hint}>{t('endpointHint')}</span>
            <Input
              id="dsh-wechat-endpoint"
              className={css.control}
              type="url"
              value={form.endpoint}
              spellCheck={false}
              onChange={event => { setFormField({ endpoint: event.currentTarget.value }) }}
            />
            {!endpointValid && <span className={css.reason} role="alert">{t('endpointInvalid')}</span>}
          </label>
          <label className={css.field} htmlFor="dsh-wechat-token">
            <span className={css.fieldLabel}>{t('token')}</span>
            <span className={css.hint}>{t('tokenHint')}</span>
            <Input
              id="dsh-wechat-token"
              className={css.control}
              type="password"
              value={form.token}
              placeholder={config.tokenSet ? t('tokenConfigured') : undefined}
              onChange={event => { setFormField({ token: event.currentTarget.value }) }}
            />
          </label>
          <div className={css.switchRow}>
            <span className={css.fieldLabel} title={t('masterSwitchHint')}>{t('masterSwitch')}</span>
            <Switch
              checked={config.enabled}
              disabled={busy}
              label={t('masterSwitch')}
              onChange={next => { void persistConfig({ enabled: next }) }}
            />
          </div>
          <span className={css.hint}>{t('masterSwitchHint')}</span>
          <div className={css.switchRow}>
            <span className={css.fieldLabel} title={t('fallbackHint')}>{t('fallback')}</span>
            <select
              className={`${css.select} ${css.selectCompact}`}
              value={config.fallback}
              disabled={busy}
              aria-label={t('fallback')}
              onChange={event => { void persistConfig({ fallback: event.currentTarget.value }) }}
            >
              <option value="off">{t('fallbackOff')}</option>
              <option value="wxauto">{t('fallbackWxauto')}</option>
            </select>
          </div>
          <span className={css.hint}>{t('fallbackHint')}</span>
          <div className={css.switchRow}>
            <span className={css.fieldLabel}>{t('atSender')}</span>
            <Switch checked={config.atSender} disabled={busy} label={t('atSender')} onChange={next => { void persistConfig({ atSender: next }) }} />
          </div>
          <div className={css.switchRow}>
            <span className={css.fieldLabel} title={t('auditLogHint')}>{t('auditLog')}</span>
            <Switch checked={config.auditLog} disabled={busy} label={t('auditLog')} onChange={next => { void persistConfig({ auditLog: next }) }} />
          </div>
          <span className={css.hint}>{t('auditLogHint')}</span>
          <label className={css.field} htmlFor="dsh-wechat-audit-path">
            <span className={css.fieldLabel}>{t('auditLogPath')}</span>
            <span className={css.hint}>{t('auditLogPathHint')}</span>
            <Input
              id="dsh-wechat-audit-path"
              className={css.control}
              value={form.auditLogPath}
              spellCheck={false}
              onChange={event => { setFormField({ auditLogPath: event.currentTarget.value }) }}
            />
          </label>
          <label className={css.field} htmlFor="dsh-wechat-cwd">
            <span className={css.fieldLabel}>{t('sessionCwd')}</span>
            <span className={css.hint}>{t('sessionCwdHint')}</span>
            <Input
              id="dsh-wechat-cwd"
              className={css.control}
              value={form.sessionCwd}
              spellCheck={false}
              onChange={event => { setFormField({ sessionCwd: event.currentTarget.value }) }}
            />
          </label>
          <label className={css.field} htmlFor="dsh-wechat-agent">
            <span className={css.fieldLabel}>{t('sessionAgentId')}</span>
            <span className={css.hint}>{t('sessionAgentIdHint')}</span>
            {agents.status === 'error'
              ? (
                <Input
                  id="dsh-wechat-agent"
                  className={css.control}
                  value={form.sessionAgentId}
                  placeholder={t('agentIdPlaceholder')}
                  spellCheck={false}
                  onChange={event => { setFormField({ sessionAgentId: event.currentTarget.value }) }}
                />
              )
              : (
                <select
                  id="dsh-wechat-agent"
                  className={`${css.select} ${css.control}`}
                  value={form.sessionAgentId}
                  disabled={agents.status === 'loading'}
                  onChange={event => { setFormField({ sessionAgentId: event.currentTarget.value }) }}
                >
                  <option value="">{t('agentDefaultOption')}</option>
                  {globalAgentOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              )}
            {agents.status === 'error' && <span className={css.hint}>{t('agentListUnavailable')}</span>}
            {agents.status === 'loading' && <span className={css.hint}>{t('loading')}</span>}
          </label>
          <label className={css.field} htmlFor="dsh-wechat-preset">
            <span className={css.fieldLabel}>{t('sessionPreset')}</span>
            <span className={css.hint}>{presetMuted ? t('sessionPresetIgnoredHint') : t('sessionPresetHint')}</span>
            {presets.status === 'error'
              ? (
                <Input
                  id="dsh-wechat-preset"
                  className={css.control}
                  value={form.sessionPreset}
                  disabled={presetMuted}
                  placeholder={t('sessionPresetPlaceholder')}
                  spellCheck={false}
                  onChange={event => { setFormField({ sessionPreset: event.currentTarget.value }) }}
                />
              )
              : (
                <select
                  id="dsh-wechat-preset"
                  className={`${css.select} ${css.control}`}
                  value={form.sessionPreset}
                  disabled={presetMuted || presets.status === 'loading'}
                  onChange={event => { setFormField({ sessionPreset: event.currentTarget.value }) }}
                >
                  <option value="">{t('sessionPresetDefaultOption')}</option>
                  {globalPresetOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              )}
            {presets.status === 'error' && <span className={css.hint}>{t('presetListUnavailable')}</span>}
            {presets.status === 'loading' && <span className={css.hint}>{t('loading')}</span>}
          </label>
          <div className={css.actions}>
            <Button
              variant="primary"
              size="sm"
              disabled={busy || !dirty || !endpointValid}
              onClick={saveForm}
            >
              {savingConfig ? t('saving') : t('save')}
            </Button>
            {notice !== undefined && (notice.kind === 'error' || !dirty) && (
              <span
                className={notice.kind === 'error' ? css.noticeError : css.noticeSuccess}
                role={notice.kind === 'error' ? 'alert' : 'status'}
              >
                {notice.text}
              </span>
            )}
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
            spellCheck={false}
            onChange={event => { setDmWxid(event.currentTarget.value) }}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                addDm()
              }
            }}
          />
          <Button variant="outline" size="sm" disabled={busy || dmWxid.trim() === ''} onClick={addDm}>
            {t('dmAdd')}
          </Button>
        </div>
        <span className={css.hint}>{t('dmWxidHint')}</span>
        {groupNotice !== '' && <span className={css.reason} role="alert">{groupNotice}</span>}
        {groups !== undefined && !groups.serviceAvailable && <span className={css.hint}>{t('serviceUnavailable')}</span>}
        <div className={css.groupTable}>
          {groups === undefined && (loadError === ''
            ? <span className={css.hint}>{t('loading')}</span>
            : <span className={css.reason}>{t('loadFailed')}</span>)}
          {groups !== undefined && groups.groups.length === 0 && <span className={css.hint}>{t('whitelistEmpty')}</span>}
          {(groups?.groups ?? []).map((group) => {
            const agentDraft = agentDraftOf(group)
            const groupAgentOptions = buildAgentOptions(
              agents.status === 'ready' ? agents.items : [],
              agentDraft,
              id => agents.status === 'loading' ? id : t('agentOptionMissing', { id }),
            )
            return (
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
                      <span className={css.groupMeta} title={group.sessionId === '' ? undefined : group.sessionId}>
                        {t('groupSession')}: {group.sessionId === ''
                          ? t('groupNoSession')
                          : <code className={css.code}>{shortSessionId(group.sessionId)}</code>}
                      </span>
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
                      {agents.status === 'error'
                        ? (
                          <Input
                            id={`dsh-wechat-group-agent-${group.roomId}`}
                            className={`${css.control} ${css.groupAgentInput}`}
                            value={agentDraft}
                            placeholder={t('groupAgentIdPlaceholder')}
                            title={t('groupAgentIdHint')}
                            spellCheck={false}
                            onChange={event => {
                              const value = event.currentTarget.value
                              setAgentDrafts(previous => ({ ...previous, [group.roomId]: value }))
                            }}
                          />
                        )
                        : (
                          <select
                            id={`dsh-wechat-group-agent-${group.roomId}`}
                            className={`${css.select} ${css.groupAgentSelect}`}
                            value={agentDraft}
                            disabled={busy || agents.status === 'loading'}
                            title={t('groupAgentIdHint')}
                            onChange={event => {
                              const value = event.currentTarget.value
                              setAgentDrafts(previous => ({ ...previous, [group.roomId]: value }))
                            }}
                          >
                            <option value="">{t('agentFollowGlobal')}</option>
                            {groupAgentOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                          </select>
                        )}
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy || agentDraft.trim() === group.agentId}
                        onClick={() => { void saveAgent(group) }}
                      >
                        {t('groupAgentSave')}
                      </Button>
                    </div>
                    <span className={css.hint}>{t('groupAgentIdHint')}</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
