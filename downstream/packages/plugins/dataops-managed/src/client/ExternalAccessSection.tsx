import { useCallback, useEffect, useState } from 'react'
import { Button, Input, SegmentedControl, StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { en } from './locales.ts'
import {
  buildMcpSnippet,
  fetchMcpAccess,
  fetchMcpKeys,
  issueMcpKey,
  revokeMcpKey,
  type IssuedMcpApiKey,
  type McpApiKeyRow,
  type McpClientKind,
  type McpEndpoints,
} from './external-access-client.ts'
import styles from './ExternalAccessSection.module.css'

/** Values injected by the DSH Settings slot. */
export interface ExternalAccessSectionInjected {
  /** Translate one External Access message key. */
  t: (key: keyof typeof en) => string
}

/** Props accepted by the External Access settings section. */
export type ExternalAccessSectionProps = Partial<InjectFace<ExternalAccessSectionInjected>>

/** Key lifetime presets the issuance form offers; null means no expiry (revocable anytime). */
const LIFETIME_PRESETS: { days: number | null; key: 'lifetime30' | 'lifetime90' | 'lifetime365' | 'lifetimeNever' }[] = [
  { days: 30, key: 'lifetime30' },
  { days: 90, key: 'lifetime90' },
  { days: 365, key: 'lifetime365' },
  { days: null, key: 'lifetimeNever' },
]

/** Copy text to the clipboard; true when the browser accepted it. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** Format an ISO timestamp for a row, or the never-used text. */
function timeText(iso: string | null, fallback: string): string {
  if (iso === null) return fallback
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? fallback : at.toLocaleString()
}

/**
 * The External Access settings page: one unified URL per capability, the credential guide,
 * one-click client configuration snippets, and the caller's own MCP API keys. Every user sees
 * it; keys are bound to the caller by the portal, never to the workspace.
 * @param props - Settings slot injection values.
 * @returns the localized External Access section, or nothing before injection.
 */
export function ExternalAccessSection(props: ExternalAccessSectionProps) {
  const { t } = props
  const [endpoints, setEndpoints] = useState<McpEndpoints | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  useEffect(() => {
    let live = true
    void fetchMcpAccess().then(result => {
      if (!live) return
      if (result === null) setLoadFailed(true)
      else setEndpoints(result)
    })
    return () => { live = false }
  }, [])
  if (t === undefined) return null
  return (
    <section className={styles.section}>
      <h2 className={styles.title}>{t('extTitle')}</h2>
      <p className={styles.intro}>{t('extIntro')}</p>
      {loadFailed
        ? (
          <div className={styles.status} role="alert">
            <StateDot state="error" />
            <span>{t('loadFailed')}</span>
          </div>
        )
        : endpoints === null
          ? (
            <div className={styles.status}>
              <StateDot state="idle" />
              <span>{t('extLoading')}</span>
            </div>
          )
          : (
            <>
              <UrlCard t={t} endpoints={endpoints} />
              <CredentialCard t={t} />
              <SnippetCard t={t} endpoints={endpoints} />
            </>
          )}
      <KeysCard t={t} />
    </section>
  )
}

/** One unified URL row with its copy action. */
function UrlRow({ label, url, copiedLabel, copyLabel }: { label: string; url: string; copiedLabel: string; copyLabel: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className={styles.urlRow}>
      <div className={styles.urlText}>
        <span className={styles.label}>{label}</span>
        <code className={styles.url}>{url}</code>
      </div>
      <Button
        variant="outline"
        onClick={() => {
          void copyText(url).then(ok => {
            if (!ok) return
            setCopied(true)
            setTimeout(() => { setCopied(false) }, 2000)
          })
        }}
      >
        {copied ? copiedLabel : copyLabel}
      </Button>
    </div>
  )
}

/** The three unified entry URLs; no per-workspace address ever appears. */
function UrlCard({ t, endpoints }: { t: (key: keyof typeof en) => string; endpoints: McpEndpoints }) {
  return (
    <div className={styles.card}>
      <h3 className={styles.heading}>{t('extUrlsTitle')}</h3>
      <UrlRow label={t('extUrlKnowledge')} url={endpoints.knowledge} copiedLabel={t('extCopied')} copyLabel={t('extCopy')} />
      <UrlRow label={t('extUrlDataQuery')} url={endpoints.dataQuery} copiedLabel={t('extCopied')} copyLabel={t('extCopy')} />
      <UrlRow label={t('extUrlAgentTools')} url={endpoints.agentTools} copiedLabel={t('extCopied')} copyLabel={t('extCopy')} />
    </div>
  )
}

/** The three credential options, in the guide's recommendation order. */
function CredentialCard({ t }: { t: (key: keyof typeof en) => string }) {
  return (
    <div className={styles.card}>
      <h3 className={styles.heading}>{t('extCredentialTitle')}</h3>
      <ol className={styles.guide}>
        <li>{t('extCredentialSso')}</li>
        <li>{t('extCredentialApiKey')}</li>
        <li>{t('extCredentialJwt')}</li>
      </ol>
      <p className={styles.note}>{t('extCredentialRefresh')}</p>
    </div>
  )
}

/** Client configuration snippets with one-click copy. */
function SnippetCard({ t, endpoints }: { t: (key: keyof typeof en) => string; endpoints: McpEndpoints }) {
  const [kind, setKind] = useState<McpClientKind>('cursor')
  const [copied, setCopied] = useState(false)
  const snippet = buildMcpSnippet(kind, endpoints)
  return (
    <div className={styles.card}>
      <h3 className={styles.heading}>{t('extSnippetTitle')}</h3>
      <SegmentedControl
        id="ext-snippet-client"
        options={[
          { value: 'cursor', label: 'Cursor' },
          { value: 'claude-desktop', label: 'Claude Desktop' },
          { value: 'generic', label: t('extSnippetGeneric') },
        ]}
        value={kind}
        onChange={value => { setKind(value as McpClientKind) }}
        label={t('extSnippetTitle')}
      />
      <pre className={styles.snippet} id={`ext-snippet-client-${kind}-panel`}>{snippet}</pre>
      <div className={styles.row}>
        <span className={styles.note}>{t('extSnippetHint')}</span>
        <Button
          variant="outline"
          onClick={() => {
            void copyText(snippet).then(ok => {
              if (!ok) return
              setCopied(true)
              setTimeout(() => { setCopied(false) }, 2000)
            })
          }}
        >
          {copied ? t('extCopied') : t('extCopySnippet')}
        </Button>
      </div>
    </div>
  )
}

/** The caller's own MCP API keys: issue once, list masked, revoke anytime. */
function KeysCard({ t }: { t: (key: keyof typeof en) => string }) {
  const [rows, setRows] = useState<McpApiKeyRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [name, setName] = useState('')
  const [lifetime, setLifetime] = useState<number | null>(90)
  const [busy, setBusy] = useState(false)
  const [issued, setIssued] = useState<IssuedMcpApiKey | null>(null)
  const [issuedCopied, setIssuedCopied] = useState(false)
  const [actionFailed, setActionFailed] = useState(false)

  const reload = useCallback(async () => {
    const result = await fetchMcpKeys()
    if (result === null) setFailed(true)
    else { setFailed(false); setRows(result) }
  }, [])
  useEffect(() => { void reload() }, [reload])

  const issue = async (): Promise<void> => {
    if (name.trim() === '' || busy) return
    setBusy(true)
    setActionFailed(false)
    const expiresAt = lifetime === null ? null : new Date(Date.now() + lifetime * 86_400_000).toISOString()
    const result = await issueMcpKey(name.trim(), expiresAt)
    setBusy(false)
    if (result === null) { setActionFailed(true); return }
    setIssued(result)
    setIssuedCopied(false)
    setName('')
    await reload()
  }

  const revoke = async (id: string): Promise<void> => {
    setActionFailed(false)
    const ok = await revokeMcpKey(id)
    if (!ok) { setActionFailed(true); return }
    await reload()
  }

  return (
    <div className={styles.card}>
      <h3 className={styles.heading}>{t('extKeysTitle')}</h3>
      <p className={styles.note}>{t('extKeysIntro')}</p>
      {issued !== null && (
        <div className={styles.issued} role="status">
          <span className={styles.label}>{t('extKeyIssued')}</span>
          <code className={styles.url}>{issued.key}</code>
          <div className={styles.row}>
            <span className={styles.note}>{t('extKeyIssuedHint')}</span>
            <Button
              variant="outline"
              onClick={() => {
                void copyText(issued.key).then(ok => {
                  if (!ok) return
                  setIssuedCopied(true)
                })
              }}
            >
              {issuedCopied ? t('extCopied') : t('extCopy')}
            </Button>
            <Button variant="outline" onClick={() => { setIssued(null) }}>{t('extKeyIssuedDismiss')}</Button>
          </div>
        </div>
      )}
      <div className={styles.issueForm} id={`ext-key-lifetime-${String(lifetime)}-panel`}>
        <Input
          value={name}
          onChange={event => { setName(event.target.value) }}
          placeholder={t('extKeyNamePlaceholder')}
          aria-label={t('extKeyNamePlaceholder')}
        />
        <SegmentedControl
          id="ext-key-lifetime"
          options={LIFETIME_PRESETS.map(preset => ({ value: String(preset.days), label: t(preset.key) }))}
          value={String(lifetime)}
          onChange={value => { setLifetime(value === 'null' ? null : Number(value)) }}
          label={t('extKeyLifetime')}
        />
        <Button variant="primary" disabled={name.trim() === '' || busy} onClick={() => { void issue() }}>
          {busy ? t('extKeyIssuing') : t('extKeyIssue')}
        </Button>
      </div>
      {actionFailed && <div className={styles.status} role="alert"><StateDot state="error" /><span>{t('extKeyActionFailed')}</span></div>}
      {failed
        ? <div className={styles.status} role="alert"><StateDot state="error" /><span>{t('loadFailed')}</span></div>
        : rows === null
          ? <div className={styles.status}><StateDot state="idle" /><span>{t('extLoading')}</span></div>
          : rows.length === 0
            ? <p className={styles.note}>{t('extKeysEmpty')}</p>
            : (
              <ul className={styles.keyList}>
                {rows.map(row => {
                  const revoked = row.revokedAt !== null
                  const expired = row.expiresAt !== null && new Date(row.expiresAt).getTime() <= Date.now()
                  const state = revoked ? t('extKeyStateRevoked') : expired ? t('extKeyStateExpired') : t('extKeyStateActive')
                  return (
                    <li key={row.id} className={styles.keyRow}>
                      <div className={styles.keyText}>
                        <span className={styles.label}>{row.name}</span>
                        <code className={styles.url}>{row.keyPrefix}…</code>
                        <span className={styles.note}>
                          {t('extKeyExpires')}: {timeText(row.expiresAt, t('extKeyNever'))}
                          {' · '}
                          {t('extKeyLastUsed')}: {timeText(row.lastUsedAt, t('extKeyNeverUsed'))}
                        </span>
                      </div>
                      <div className={styles.row}>
                        <span className={styles.note}>{state}</span>
                        {!revoked && (
                          <Button variant="outline" onClick={() => { void revoke(row.id) }}>{t('extKeyRevoke')}</Button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
    </div>
  )
}