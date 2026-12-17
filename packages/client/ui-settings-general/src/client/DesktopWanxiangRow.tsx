/** Desktop Wanxiang connection settings: address, connection state, sign-in, and portal entry. */
import { useEffect, useRef, useState } from 'react'
import type { SyntheticEvent } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { DesktopWanxiangLoginResult, DesktopWanxiangStatus } from '../types.ts'
import css from './DesktopWanxiangRow.module.css'

/** Shell-owned Wanxiang operations injected by the Desktop settings carrier. */
export interface DesktopWanxiangRowInjected {
  status(): Promise<DesktopWanxiangStatus>
  signIn(address: string): Promise<DesktopWanxiangLoginResult>
  openPortal(): Promise<void>
}

type Face = InjectFace<DesktopWanxiangRowInjected> & PropsLocale<'settings'>

/**
 * Render the Desktop-only Wanxiang address and connection row.
 * @param props - injected shell operations and localized copy.
 * @returns the Wanxiang settings row.
 */
export function DesktopWanxiangRow({ status, signIn, openPortal, t }:
  PropsRuntime<'settings.general.group.data.item'> & Face) {
  const [snapshot, setSnapshot] = useState<DesktopWanxiangStatus | undefined>()
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState<'login' | 'portal' | undefined>()
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState('')
  const initialStatus = useRef(status)
  useEffect(() => {
    let live = true
    void initialStatus.current().then((next) => {
      if (!live) return
      setSnapshot(next)
      setAddress(current => current === '' ? next.baseUrl : current)
    }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [])

  async function submit(event: SyntheticEvent) {
    event.preventDefault()
    if (busy !== undefined) return
    const value = address.trim()
    if (value === '') { setError(t('desktop.wanxiang.invalid')); return }
    setBusy('login')
    setError('')
    let result: DesktopWanxiangLoginResult
    try {
      result = await signIn(value)
    } catch {
      setBusy(undefined)
      setError(t('desktop.wanxiang.failed'))
      return
    }
    if (result.ok) return
    setBusy(undefined)
    setError(result.reason === 'invalid' ? t('desktop.wanxiang.invalid')
      : result.reason === 'save' ? t('desktop.wanxiang.saveFailed') : t('desktop.wanxiang.failed'))
  }
  async function portal() {
    if (busy !== undefined) return
    setBusy('portal')
    setError('')
    try {
      await openPortal()
    } catch {
      setError(t('desktop.wanxiang.failed'))
    } finally {
      setBusy(undefined)
    }
  }

  const stateText = failed ? t('desktop.wanxiang.readError')
    : snapshot === undefined ? t('desktop.wanxiang.checking')
      : snapshot.connected && snapshot.state !== 'expired' ? t('desktop.wanxiang.connected')
        : snapshot.state === 'expired' ? t('desktop.wanxiang.expired')
          : t('desktop.wanxiang.notConnected')

  return <div className={css.row} role="group" aria-label={t('desktop.wanxiang.title')}>
    <div className={css.header}>
      <div className={css.title}>{t('desktop.wanxiang.title')}</div>
      <div className={css.status}>{stateText}</div>
    </div>
    <div className={css.description}>{t('desktop.wanxiang.description')}</div>
    <form className={css.form} onSubmit={(event) => { void submit(event) }}>
      <label className="visually-hidden" htmlFor="desktop-wanxiang-address">{t('desktop.wanxiang.address')}</label>
      <input id="desktop-wanxiang-address" className={css.input} type="text" inputMode="url" autoComplete="url"
        spellCheck={false} aria-label={t('desktop.wanxiang.address')} placeholder={t('desktop.wanxiang.placeholder')}
        value={address} disabled={busy !== undefined}
        onChange={(event) => { setAddress(event.target.value); setError('') }} />
      <Button type="submit" variant="primary" disabled={busy !== undefined}>{t('desktop.wanxiang.signIn')}</Button>
      {snapshot?.configured === true && <Button type="button" variant="outline" disabled={busy !== undefined}
        onClick={() => { void portal() }}>{t('desktop.wanxiang.openPortal')}</Button>}
    </form>
    {error !== '' && <div className={css.error} role="alert">{error}</div>}
  </div>
}
