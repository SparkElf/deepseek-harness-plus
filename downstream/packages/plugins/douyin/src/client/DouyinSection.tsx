/**
 * The Douyin connect-page section: connector switch, login status, cookie
 * import textarea, and session clearing. Reads and writes only this plugin's
 * own authenticated /api/douyin routes.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, StateDot, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { DouyinLocaleKey } from './locales.ts'
import css from './DouyinSection.module.css'

/** The status view the Host route answers. */
export interface DouyinStatusView {
  enabled: boolean
  hasSession: boolean
  loggedIn: boolean
  userId: string
  nickname: string
  savedAt: string
  sessionPath: string
  loginHint: string
}

/** The live status view returned after cookie import or verification. */
export interface DouyinLiveStatusView extends DouyinStatusView {
  verified: boolean
  message?: string
}

/** The Host operations the browser entry injects. */
export interface DouyinFace {
  loadStatus: () => Promise<DouyinStatusView>
  setEnabled: (enabled: boolean) => Promise<DouyinStatusView>
  importCookies: (cookies: string) => Promise<DouyinLiveStatusView>
  logout: () => Promise<DouyinStatusView>
}

type Props = InjectFace<DouyinFace> & { t: Translate<DouyinLocaleKey> }

interface Notice {
  kind: 'ok' | 'error'
  text: string
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The connect-page section registered into the bundle page's config slot. */
export function DouyinSection(props: Props): ReactNode {
  const { t } = props
  const [status, setStatus] = useState<DouyinStatusView | undefined>()
  const [cookies, setCookies] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | undefined>()
  const [loadError, setLoadError] = useState('')
  const mounted = useRef(true)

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

  const importCookies = useCallback(async (): Promise<void> => {
    setBusy(true)
    setNotice(undefined)
    try {
      const next = await props.importCookies(cookies)
      if (!mounted.current) return
      setStatus(next)
      setCookies('')
      if (next.verified && next.loggedIn) {
        setNotice({ kind: 'ok', text: t('importDone') })
      } else if (next.message !== undefined && next.message !== '') {
        setNotice({ kind: 'error', text: `${t('importDone')}; ${next.message}` })
      } else {
        setNotice({ kind: 'ok', text: t('importDone') })
      }
    } catch (error) {
      if (mounted.current) setNotice({ kind: 'error', text: `${t('importFailed')}: ${messageOf(error)}` })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [cookies, props, t])

  const logout = useCallback(async (): Promise<void> => {
    setBusy(true)
    setNotice(undefined)
    try {
      const next = await props.logout()
      if (!mounted.current) return
      setStatus(next)
      setNotice({ kind: 'ok', text: t('logoutDone') })
    } catch (error) {
      if (mounted.current) setNotice({ kind: 'error', text: `${t('logoutFailed')}: ${messageOf(error)}` })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [props, t])

  const toggleEnabled = useCallback(async (enabled: boolean): Promise<void> => {
    setBusy(true)
    setNotice(undefined)
    try {
      const next = await props.setEnabled(enabled)
      if (!mounted.current) return
      setStatus(next)
    } catch (error) {
      if (mounted.current) setNotice({ kind: 'error', text: `${t('saveFailed')}: ${messageOf(error)}` })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [props, t])

  useEffect(() => {
    mounted.current = true
    void refresh()
    const refreshTimer = setInterval(() => { void refresh() }, 5000)
    return () => {
      mounted.current = false
      clearInterval(refreshTimer)
    }
  }, [refresh])

  const sessionLabel = status === undefined
    ? t('loading')
    : status.loggedIn
      ? t('loggedIn')
      : status.hasSession
        ? t('loggedOut')
        : t('noSession')

  return (
    <div className={css.section} data-douyin-connector>
      <div className={css.card}>
        <div className={css.cardTitle}>{t('sectionTitle')}</div>
        <span className={css.hint}>{t('riskHint')}</span>
        <div className={css.statusRow}>
          <StateDot state={status === undefined ? 'idle' : status.loggedIn ? 'done' : 'warning'} />
          <span>{sessionLabel}</span>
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
          </div>
        )}
        {status !== undefined && (
          <div className={css.statusMeta}>
            <span>{t('sessionPathLabel')}: <code className={css.code}>{status.sessionPath}</code></span>
            {status.savedAt !== '' && <span>{t('savedAtLabel')}: {status.savedAt}</span>}
          </div>
        )}
        {loadError !== '' && (
          <div className={css.actions}>
            <span className={css.noticeError}>{t('loadFailed')}: {loadError}</span>
            <Button variant="outline" size="sm" onClick={() => { void refresh() }}>{t('retry')}</Button>
          </div>
        )}
        {status !== undefined && status.hasSession && (
          <div className={css.actions}>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => { void logout() }}>{t('logout')}</Button>
          </div>
        )}
        {notice !== undefined && (
          <span className={notice.kind === 'ok' ? css.noticeSuccess : css.noticeError}>{notice.text}</span>
        )}
      </div>
      <div className={css.card}>
        <div className={css.cardTitle}>{t('importTitle')}</div>
        <span className={css.hint}>{t('loginHint')}</span>
        <textarea
          className={css.textarea}
          rows={4}
          spellCheck={false}
          value={cookies}
          placeholder={t('importPlaceholder')}
          disabled={busy || status?.enabled === false}
          onChange={event => { setCookies(event.target.value) }}
        />
        <div className={css.actions}>
          <Button
            variant="primary"
            size="sm"
            disabled={busy || cookies.trim() === '' || status?.enabled === false}
            onClick={() => { void importCookies() }}
          >
            {busy ? t('importing') : t('importButton')}
          </Button>
        </div>
      </div>
    </div>
  )
}