/**
 * The Xiaohongshu connect-page section: connector switch, login status, QR-code
 * login with ~2s polling, and logout. Reads and writes only this plugin's own
 * authenticated /api/xiaohongshu routes.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, StateDot, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import QRCode from 'qrcode/lib/browser.js'
import type { XhsLocaleKey } from './locales.ts'
import css from './XiaohongshuSection.module.css'

/** The status view the Host route answers. */
export interface XhsStatusView {
  enabled: boolean
  loggedIn: boolean
  userId: string
  nickname: string
  redId: string
  savedAt: string
  sessionPath: string
  pendingQr: boolean
}

/** The QR creation view the Host route answers. */
export interface XhsQrCreateView {
  qrUrl: string
  qrId: string
  code: string
  expiresInSeconds: number
  instructions: string
}

/** The QR poll view the Host route answers. */
export interface XhsQrPollView {
  status: 'waiting' | 'scanned' | 'confirmed' | 'expired'
  message: string
  user?: { userId: string; nickname: string; redId: string }
}

/** The Host operations the browser entry injects. */
export interface XiaohongshuFace {
  loadStatus: () => Promise<XhsStatusView>
  setEnabled: (enabled: boolean) => Promise<XhsStatusView>
  createQr: () => Promise<XhsQrCreateView>
  pollQr: (qrId: string, code: string) => Promise<XhsQrPollView>
  logout: () => Promise<XhsStatusView>
}

type Props = InjectFace<XiaohongshuFace> & { t: Translate<XhsLocaleKey> }

type QrPhase = 'waiting' | 'scanned' | 'expired'

interface Notice {
  kind: 'ok' | 'error'
  text: string
}

const QR_OPTIONS = {
  width: 220,
  margin: 2,
  errorCorrectionLevel: 'M' as const,
  color: { dark: '#111111', light: '#ffffff' },
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The connect-page section registered into the bundle page's config slot. */
export function XiaohongshuSection(props: Props): ReactNode {
  const { t } = props
  const [status, setStatus] = useState<XhsStatusView | undefined>()
  const [qr, setQr] = useState<{ qrUrl: string; qrId: string; code: string } | undefined>()
  const [qrDataUrl, setQrDataUrl] = useState<string | undefined>()
  const [qrPhase, setQrPhase] = useState<QrPhase>('waiting')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | undefined>()
  const [loadError, setLoadError] = useState('')
  const mounted = useRef(true)
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const pollGeneration = useRef(0)

  const stopPolling = useCallback((): void => {
    pollGeneration.current += 1
    if (timer.current !== undefined) {
      clearInterval(timer.current)
      timer.current = undefined
    }
  }, [])

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const next = await props.loadStatus()
      if (!mounted.current) return
      setStatus(next)
      setLoadError('')
    } catch (error) {
      if (mounted.current) setLoadError(messageOf(error))
    }
  }, [props])

  const pollOnce = useCallback(async (qrId: string, code: string, generation: number): Promise<void> => {
    if (!mounted.current || generation !== pollGeneration.current) return
    try {
      const result = await props.pollQr(qrId, code)
      if (!mounted.current || generation !== pollGeneration.current) return
      if (result.status === 'waiting') {
        setQrPhase('waiting')
        return
      }
      if (result.status === 'scanned') {
        setQrPhase('scanned')
        return
      }
      if (result.status === 'expired') {
        stopPolling()
        setQrPhase('expired')
        setNotice({ kind: 'error', text: t('qrExpired') })
        return
      }
      stopPolling()
      setQr(undefined)
      setQrDataUrl(undefined)
      setNotice({ kind: 'ok', text: t('qrConfirmed') })
      await refresh()
    } catch (error) {
      if (!mounted.current || generation !== pollGeneration.current) return
      stopPolling()
      setNotice({ kind: 'error', text: `${t('pollFailed')}: ${messageOf(error)}` })
    }
  }, [props, refresh, stopPolling, t])

  const startQr = useCallback(async (): Promise<void> => {
    stopPolling()
    setBusy(true)
    setNotice(undefined)
    setQr(undefined)
    setQrDataUrl(undefined)
    try {
      const created = await props.createQr()
      if (!mounted.current) return
      setQr({ qrUrl: created.qrUrl, qrId: created.qrId, code: created.code })
      setQrPhase('waiting')
      try {
        const dataUrl = await QRCode.toDataURL(created.qrUrl, QR_OPTIONS)
        if (mounted.current) setQrDataUrl(dataUrl)
      } catch (error) {
        if (mounted.current) setNotice({ kind: 'error', text: `${t('qrRenderFailed')}: ${messageOf(error)}` })
      }
      const generation = ++pollGeneration.current
      timer.current = setInterval(() => {
        void pollOnce(created.qrId, created.code, generation)
      }, 2000)
    } catch (error) {
      if (mounted.current) setNotice({ kind: 'error', text: `${t('qrFailed')}: ${messageOf(error)}` })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [pollOnce, props, stopPolling, t])

  const cancelQr = useCallback((): void => {
    stopPolling()
    setQr(undefined)
    setQrDataUrl(undefined)
    setNotice(undefined)
  }, [stopPolling])

  const logout = useCallback(async (): Promise<void> => {
    stopPolling()
    setBusy(true)
    setNotice(undefined)
    try {
      const next = await props.logout()
      if (!mounted.current) return
      setStatus(next)
      setQr(undefined)
      setQrDataUrl(undefined)
      setNotice({ kind: 'ok', text: t('logoutDone') })
    } catch (error) {
      if (mounted.current) setNotice({ kind: 'error', text: `${t('logoutFailed')}: ${messageOf(error)}` })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [props, stopPolling, t])

  const toggleEnabled = useCallback(async (enabled: boolean): Promise<void> => {
    setBusy(true)
    setNotice(undefined)
    try {
      const next = await props.setEnabled(enabled)
      if (!mounted.current) return
      setStatus(next)
      if (!enabled) {
        stopPolling()
        setQr(undefined)
        setQrDataUrl(undefined)
      }
    } catch (error) {
      if (mounted.current) setNotice({ kind: 'error', text: `${t('saveFailed')}: ${messageOf(error)}` })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [props, stopPolling, t])

  useEffect(() => {
    mounted.current = true
    void refresh()
    const refreshTimer = setInterval(() => { void refresh() }, 5000)
    return () => {
      mounted.current = false
      clearInterval(refreshTimer)
      stopPolling()
    }
  }, [refresh, stopPolling])

  return (
    <div className={css.section} data-xiaohongshu-connector>
      <div className={css.card}>
        <div className={css.cardTitle}>{t('sectionTitle')}</div>
        <span className={css.hint}>{t('riskHint')}</span>
        <div className={css.statusRow}>
          <StateDot state={status === undefined ? 'idle' : status.loggedIn ? 'done' : 'warning'} />
          <span>{status === undefined ? t('loading') : status.loggedIn ? t('loggedIn') : t('loggedOut')}</span>
          {status?.loggedIn === true && <span className={css.statusMeta}>{status.nickname === '' ? status.userId : status.nickname}</span>}
          {status !== undefined && (
            <span className={css.switchRow} title={t('enabledHint')}>
              <Switch checked={status.enabled} disabled={busy} label={t('enabled')} onChange={next => { void toggleEnabled(next) }} />
            </span>
          )}
          <Button variant="outline" size="sm" disabled={busy} onClick={() => { void refresh() }}>{t('refresh')}</Button>
        </div>
        {status?.loggedIn === true && (
          <div className={css.statusMeta}>
            {status.nickname !== '' && <span>{t('nicknameLabel')}: {status.nickname}</span>}
            {status.userId !== '' && <span>{t('userIdLabel')}: <code className={css.code}>{status.userId}</code></span>}
            {status.redId !== '' && <span>{t('redIdLabel')}: {status.redId}</span>}
          </div>
        )}
        {status !== undefined && (
          <span className={css.hint}>{t('sessionPathLabel')}: <code className={css.code}>{status.sessionPath}</code></span>
        )}
        {loadError !== '' && (
          <div className={css.actions}>
            <span className={css.noticeError}>{t('loadFailed')}: {loadError}</span>
            <Button variant="outline" size="sm" onClick={() => { void refresh() }}>{t('retry')}</Button>
          </div>
        )}
        <div className={css.actions}>
          {status !== undefined && !status.loggedIn && qr === undefined && qrPhase !== 'expired' && (
            <Button variant="primary" size="sm" disabled={busy || !status.enabled} onClick={() => { void startQr() }}>{t('qrStart')}</Button>
          )}
          {status !== undefined && !status.loggedIn && qrPhase === 'expired' && (
            <Button variant="primary" size="sm" disabled={busy || !status.enabled} onClick={() => { void startQr() }}>{t('qrRefresh')}</Button>
          )}
          {qr !== undefined && (
            <Button variant="outline" size="sm" disabled={busy} onClick={cancelQr}>{t('qrCancel')}</Button>
          )}
          {status?.loggedIn === true && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => { void logout() }}>{t('logout')}</Button>
          )}
        </div>
        {notice !== undefined && (
          <span className={notice.kind === 'ok' ? css.noticeSuccess : css.noticeError}>{notice.text}</span>
        )}
      </div>
      {qr !== undefined && (
        <div className={css.card}>
          <div className={css.cardTitle}>{t('qrTitle')}</div>
          {qrDataUrl === undefined
            ? <span className={css.hint}>{t('qrGenerating')}</span>
            : <img className={css.qrImage} src={qrDataUrl} alt={t('qrAlt')} />}
          <span className={css.hint}>{t('qrHint')}</span>
          <span className={css.qrLink}>{qr.qrUrl}</span>
          <span className={qrPhase === 'scanned' ? css.qrStatusScanned : css.qrStatus}>
            {qrPhase === 'scanned' ? t('qrScanned') : t('qrWaiting')}
          </span>
        </div>
      )}
    </div>
  )
}