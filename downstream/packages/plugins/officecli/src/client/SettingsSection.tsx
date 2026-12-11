/**
 * The 「Office 报告」 settings section: one preference toggle.
 *
 * The toggle is the whole surface — whether data-analysis answers attach a
 * single-file HTML visual report by default or only offer it as a closing
 * question. The write goes to the Host route, which persists the choice and
 * re-registers the prompt section; the page then shows the stored value, not an
 * optimistic guess.
 *
 * @module @sparkelf/dsh-officecli/client/SettingsSection
 */

import { useCallback, useEffect, useState } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import { OFFICECLI_API, officecliApiPath, type ReportSettingsView } from '../api.ts'
import type { en } from './locales.ts'
import { detail, errorDetail, heading, label, row, section, statusDetail } from './styles.ts'

/** Values the Settings slot injects into this component. */
export interface OfficeReportSettingsInjected {
  /** Translate one section message key. */
  t: (key: keyof typeof en) => string
}

/** Props accepted by the injected Settings section. */
export type OfficeReportSettingsProps = Partial<InjectFace<OfficeReportSettingsInjected>>

/** What the page knows about the stored preference. */
type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; enabled: boolean }
  | { kind: 'unavailable' }

/** The outcome a reader sees after a write. */
type Outcome =
  | { kind: 'idle' }
  | { kind: 'saved' }
  | { kind: 'failed'; message: string }

/**
 * Read one JSON route, refusing a non-2xx answer with the Host's own message.
 * @param method - one of {@link OFFICECLI_API}.
 * @param body - the JSON body for a write, omitted for a read.
 * @returns the decoded reply.
 */
async function request<T>(method: keyof typeof OFFICECLI_API, body?: Record<string, unknown>): Promise<T> {
  const response = await fetch(officecliApiPath(OFFICECLI_API[method]), {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    cache: 'no-store',
  })
  const decoded = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) throw new Error(decoded.error ?? `HTTP ${String(response.status)}`)
  return decoded
}

/**
 * Render the Office data-report settings section.
 * @param props - the Settings slot injection.
 * @returns the section, or nothing before injection.
 */
export function OfficeReportSettingsSection(props: OfficeReportSettingsProps) {
  const { t } = props
  if (t === undefined) return null
  return <Loaded t={t} />
}

/** The section once the locale resolver is available. */
function Loaded({ t }: { t: OfficeReportSettingsInjected['t'] }) {
  const [state, setState] = useState<LoadState>({ kind: 'loading' })
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'idle' })

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const view = await request<ReportSettingsView>('reportSettingsGet')
        if (live) setState({ kind: 'ready', enabled: view.htmlDashboardReport === true })
      } catch {
        if (live) setState({ kind: 'unavailable' })
      }
    })()
    return () => { live = false }
  }, [])

  /** Persist the state the click asks for; the stored answer is what the page shows. */
  const toggle = useCallback(async (next: boolean) => {
    setBusy(true)
    setOutcome({ kind: 'idle' })
    try {
      const stored = await request<ReportSettingsView>('reportSettingsSet', { htmlDashboardReport: next })
      setState({ kind: 'ready', enabled: stored.htmlDashboardReport === true })
      setOutcome({ kind: 'saved' })
    } catch (error) {
      setOutcome({
        kind: 'failed',
        message: t('saveFailed').replace('{reason}', error instanceof Error ? error.message : String(error)),
      })
    } finally {
      setBusy(false)
    }
  }, [t])

  if (state.kind === 'loading') {
    return (
      <section style={section}>
        <p style={detail} role="status">{t('loading')}</p>
      </section>
    )
  }

  if (state.kind === 'unavailable') {
    return (
      <section style={section}>
        <p style={detail} role="alert">{t('unavailable')}</p>
      </section>
    )
  }

  return (
    <section style={section} aria-label={t('title')}>
      <h3 style={heading}>{t('title')}</h3>
      <div style={row}>
        <Switch
          checked={state.enabled}
          disabled={busy}
          label={t('toggleLabel')}
          onChange={(next) => { void toggle(next) }}
        />
        <span style={label}>{t('toggleLabel')}</span>
      </div>
      <p id="officecli-report-hint" style={detail}>{t('toggleHint')}</p>
      {busy && <p style={detail} role="status">{t('saving')}</p>}
      {outcome.kind === 'saved' && <p style={statusDetail} role="status">{t('saved')}</p>}
      {outcome.kind === 'failed' && <p style={errorDetail} role="alert">{outcome.message}</p>}
    </section>
  )
}
