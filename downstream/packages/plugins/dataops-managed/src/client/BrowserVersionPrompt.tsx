/**
 * Browser-version notice.
 *
 * The workspace is a web app; the local browser bridge only supports current browser
 * releases. This banner is deliberately a sibling of the workspace-image banner: it uses
 * the same shell-overlay seat and the same quiet notice geometry, while keeping
 * the browser floor and the installer URL owned by this plugin. The engine floors and
 * user-agent parsing live in [browser-version.ts](./browser-version.ts), a copy of the
 * DataOps frontend authoritative table.
 *
 * @module BrowserVersionPrompt
 */

import { useCallback, useMemo, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { detectBrowserVersion } from './browser-version.ts'
import type { en } from './locales.ts'
import styles from './WorkspaceUpgradePrompt.module.css'

/** Same-origin route served by the DataOps plugin's Host half. */
const BROWSER_BRIDGE_INSTALLER_PATH = '/api/dsh-skill-center/browser-bridge/installer'

export interface BrowserVersionPromptProps {
  /** Resolve one managed DataOps message key. */
  readonly t: (key: keyof typeof en) => string
}

/** Render the browser-version banner while the current browser is below its engine floor. */
export function BrowserVersionPrompt(props: BrowserVersionPromptProps) {
  const { t } = props
  const version = useMemo(
    () => (typeof navigator === 'undefined' ? null : detectBrowserVersion(navigator.userAgent)),
    [],
  )
  const [dismissed, setDismissed] = useState(false)

  const download = useCallback((): void => {
    // The installer endpoint responds with Content-Disposition: attachment; navigating
    // keeps the download same-origin and avoids an unverified blob URL.
    window.location.assign(BROWSER_BRIDGE_INSTALLER_PATH)
  }, [])

  if (version === null || !version.outdated || dismissed) return null

  // The offline installer bundles a Chromium browser; other engines get upgrade guidance instead.
  const chromium = version.engine === 'chromium'
  const guidance = chromium
    ? ''
    : version.engine === 'gecko'
      ? t('browserVersionGeckoHint')
      : t('browserVersionWebkitHint')

  return (
    <div className={styles.banner} role="status" aria-live="polite">
      <div className={styles.copy}>
        <strong className={styles.title}>{t('browserVersionTitle')}</strong>
        <span className={styles.body}>
          {t('browserVersionBody').replace('{version}', String(version.major)).replace('{minimum}', String(version.minimum))}
          {guidance}
        </span>
      </div>
      <div className={styles.actions}>
        {chromium && <Button variant="primary" size="sm" onClick={download}>{t('browserVersionAction')}</Button>}
        <Button variant="ghost" size="sm" onClick={() => { setDismissed(true) }}>{t('browserVersionLater')}</Button>
      </div>
    </div>
  )
}