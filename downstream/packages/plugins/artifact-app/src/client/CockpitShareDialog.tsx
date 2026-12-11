/**
 * Share management dialog for one cockpit: generate, copy, edit limits, revoke, audit.
 *
 * Every write goes through the host management API, which re-checks MANAGE against
 * DataOps on each call — the dialog only presents what the host answers. Links are
 * portal-origin URLs; opening one requires a Wanxiang session (gateway cookie SSO).
 *
 * @module client/CockpitShareDialog
 */

import { useCallback, useEffect, useState } from 'react'
import { tabUrl } from './tab-url.ts'

/** The cockpit being shared. */
export interface ShareTarget {
  id: string
  name: string
}

interface ShareRow {
  id: string
  label: string
  status: 'active' | 'expired' | 'revoked' | 'exhausted'
  createdAt: number
  expiresAt: number | null
  maxUses: number | null
  usedCount: number
  revokedAt: number | null
  token: string | null
  url: string | null
}

interface AuditRow {
  at: number
  event: string
  actor: string | null
  detail: string
}

const EXPIRY_OPTIONS: Array<{ label: string; seconds: number }> = [
  { label: '1 天', seconds: 86_400 },
  { label: '7 天', seconds: 7 * 86_400 },
  { label: '30 天', seconds: 30 * 86_400 },
  { label: '永久', seconds: 0 },
]

const STATUS_TEXT: Record<ShareRow['status'], string> = {
  active: '生效中',
  expired: '已过期',
  revoked: '已吊销',
  exhausted: '次数已用完',
}

const EVENT_TEXT: Record<string, string> = {
  create: '生成',
  update: '修改',
  revoke: '吊销',
  open: '打开',
  deny: '拒绝',
}

const formatTime = (ms: number): string => new Date(ms).toLocaleString('zh-CN', { hour12: false })

const expiryText = (row: ShareRow): string => row.expiresAt === null ? '永久有效' : '至 ' + formatTime(row.expiresAt)
const usesText = (row: ShareRow): string => row.maxUses === null ? '已打开 ' + String(row.usedCount) + ' 次 · 不限次数' : '已打开 ' + String(row.usedCount) + ' / ' + String(row.maxUses) + ' 次'

/** One management-API call; errors keep the host's own message. */
const call = async (path: string, init?: RequestInit): Promise<Record<string, unknown>> => {
  const response = await fetch(tabUrl(path), {
    ...init,
    headers: { accept: 'application/json', ...(init?.body === undefined ? {} : { 'content-type': 'application/json' }) },
  })
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'HTTP ' + String(response.status))
  return payload
}

const SHARE_CSS = `
.dsh-ac-share__form { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.dsh-ac-share__field {
  height: 24px;
  padding: 0 7px;
  border: 1px solid var(--dsw-alias-border-l3, rgba(255,255,255,.16));
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1, #232324);
  color: var(--dsw-alias-label-primary, #f9fafb);
  font-size: 10px;
}
.dsh-ac-share__field:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #7aaaff)); outline-offset: 1px; }
.dsh-ac-share__row {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 9px 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.06));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, #232324);
}
.dsh-ac-share__row-head { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-ac-share__label { flex: 1; min-width: 0; font-size: 11px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-ac-share__status { flex: none; font-size: 10px; padding: 1px 7px; border-radius: 999px; background: var(--dsw-alias-bg-layer-3, #353638); color: var(--dsw-alias-label-caption, #81858c); }
.dsh-ac-share__status.is-active { color: var(--dsw-alias-state-success-primary, #22c55e); background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 14%, transparent); }
.dsh-ac-share__meta { font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-caption, #81858c); font-variant-numeric: tabular-nums; }
.dsh-ac-share__actions { display: flex; flex-wrap: wrap; gap: 6px; }
.dsh-ac-share__audit { display: flex; flex-direction: column; gap: 3px; max-height: 130px; overflow-y: auto; }
.dsh-ac-share__audit-line { font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-caption, #81858c); font-variant-numeric: tabular-nums; }
.dsh-ac-share__hint { margin: 0; font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-secondary, #cfd3d6); }
`

/**
 * Render the share dialog for one cockpit.
 * @param props.cockpit - id and name of the cockpit being shared.
 * @param props.onClose - close the dialog.
 */
export function CockpitShareDialog({ cockpit, onClose }: { cockpit: ShareTarget; onClose: () => void }) {
  const [rows, setRows] = useState<ShareRow[]>([])
  const [audit, setAudit] = useState<AuditRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [expirySeconds, setExpirySeconds] = useState(7 * 86_400)
  const [maxUsesInput, setMaxUsesInput] = useState('')
  const [labelInput, setLabelInput] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editExpirySeconds, setEditExpirySeconds] = useState(7 * 86_400)
  const [editMaxUsesInput, setEditMaxUsesInput] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const payload = await call('/dsh-artifact-app/shares?cockpitId=' + encodeURIComponent(cockpit.id))
      setRows(Array.isArray(payload.items) ? payload.items as ShareRow[] : [])
      setAudit(Array.isArray(payload.audit) ? payload.audit as AuditRow[] : [])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [cockpit.id])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if (notice === '') return undefined
    const timer = window.setTimeout(() => setNotice(''), 2600)
    return () => window.clearTimeout(timer)
  }, [notice])

  const parseMaxUses = (input: string): number | null => {
    const trimmed = input.trim()
    if (trimmed === '') return null
    const value = Number(trimmed)
    if (!Number.isInteger(value) || value <= 0) throw new Error('次数限制必须是正整数，留空为不限')
    return value
  }

  const create = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const maxUses = parseMaxUses(maxUsesInput)
      await call('/dsh-artifact-app/shares', {
        method: 'POST',
        body: JSON.stringify({
          cockpitId: cockpit.id,
          expiresInSeconds: expirySeconds === 0 ? null : expirySeconds,
          maxUses,
          label: labelInput.trim(),
        }),
      })
      setLabelInput('')
      setNotice('已生成外链，请在下方复制')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const copyLink = async (url: string): Promise<void> => {
    try {
      try {
        await navigator.clipboard.writeText(url)
      } catch {
        const area = document.createElement('textarea')
        area.value = url
        document.body.appendChild(area)
        area.select()
        document.execCommand('copy')
        area.remove()
      }
      setNotice('链接已复制')
    } catch (cause) {
      setError('复制失败：' + (cause instanceof Error ? cause.message : String(cause)))
    }
  }

  const revoke = async (row: ShareRow): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await call('/dsh-artifact-app/shares/' + encodeURIComponent(row.id), { method: 'DELETE' })
      setNotice('已吊销，链接立即失效')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const startEdit = (row: ShareRow): void => {
    setEditingId(row.id)
    setEditExpirySeconds(row.expiresAt === null ? 0 : 7 * 86_400)
    setEditMaxUsesInput(row.maxUses === null ? '' : String(row.maxUses))
  }

  const saveEdit = async (row: ShareRow): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const maxUses = parseMaxUses(editMaxUsesInput)
      await call('/dsh-artifact-app/shares/' + encodeURIComponent(row.id), {
        method: 'PATCH',
        body: JSON.stringify({
          expiresAt: editExpirySeconds === 0 ? null : Date.now() + editExpirySeconds * 1000,
          maxUses,
        }),
      })
      setEditingId(null)
      setNotice('已更新有效期/次数')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dsh-ac__dialog-mask" data-share-dialog role="dialog" aria-modal="true" aria-label={'分享「' + cockpit.name + '」'}>
      <style>{SHARE_CSS}</style>
      <div className="dsh-ac__dialog">
        <div className="dsh-ac__dialog-head">
          <span>分享「{cockpit.name}」</span>
          <button type="button" className="dsh-ac__icon" aria-label="关闭" onClick={onClose}>×</button>
        </div>
        <div className="dsh-ac__dialog-body">
          <section className="dsh-ac__export-option">
            <div className="dsh-ac__export-title">生成外链</div>
            <p className="dsh-ac-share__hint">打开外链需登录万相账号；无授权的账号凭链接获得临时只读权限。链接仅在本工作区生效。</p>
            <div className="dsh-ac-share__form">
              <select
                className="dsh-ac-share__field"
                data-share-expiry
                aria-label="有效期"
                value={expirySeconds}
                onChange={(event) => setExpirySeconds(Number(event.target.value))}
              >
                {EXPIRY_OPTIONS.map((option) => <option key={option.seconds} value={option.seconds}>{option.label}</option>)}
              </select>
              <input
                className="dsh-ac-share__field"
                data-share-max-uses
                aria-label="次数限制"
                placeholder="次数不限"
                inputMode="numeric"
                value={maxUsesInput}
                onChange={(event) => setMaxUsesInput(event.target.value)}
              />
              <input
                className="dsh-ac-share__field"
                data-share-label
                aria-label="备注"
                placeholder="备注（可选）"
                maxLength={200}
                value={labelInput}
                onChange={(event) => setLabelInput(event.target.value)}
              />
              <button type="button" className="dsh-ac__btn is-primary" data-share-create disabled={busy} onClick={() => void create()}>
                {busy ? '处理中…' : '生成外链'}
              </button>
            </div>
          </section>

          {error !== null ? <div className="dsh-ac__error" role="alert">{error}</div> : null}
          {loading ? <div className="dsh-ac__state">正在加载分享…</div> : null}

          {!loading && rows.length === 0 ? <div className="dsh-ac__state">还没有分享链接</div> : null}
          {rows.map((row) => (
            <section key={row.id} className="dsh-ac-share__row" data-share-id={row.id}>
              <div className="dsh-ac-share__row-head">
                <span className="dsh-ac-share__label">{row.label === '' ? '外链分享' : row.label}</span>
                <span className={'dsh-ac-share__status' + (row.status === 'active' ? ' is-active' : '')} data-share-status={row.status}>{STATUS_TEXT[row.status]}</span>
              </div>
              <div className="dsh-ac-share__meta">
                {expiryText(row)} · {usesText(row)} · 创建于 {formatTime(row.createdAt)}
              </div>
              {editingId === row.id ? (
                <div className="dsh-ac-share__form">
                  <select
                    className="dsh-ac-share__field"
                    data-share-edit-expiry
                    aria-label="新有效期"
                    value={editExpirySeconds}
                    onChange={(event) => setEditExpirySeconds(Number(event.target.value))}
                  >
                    {EXPIRY_OPTIONS.map((option) => <option key={option.seconds} value={option.seconds}>{option.label}</option>)}
                  </select>
                  <input
                    className="dsh-ac-share__field"
                    data-share-edit-max-uses
                    aria-label="新次数限制"
                    placeholder="次数不限"
                    inputMode="numeric"
                    value={editMaxUsesInput}
                    onChange={(event) => setEditMaxUsesInput(event.target.value)}
                  />
                  <button type="button" className="dsh-ac__btn is-primary" disabled={busy} onClick={() => void saveEdit(row)}>保存</button>
                  <button type="button" className="dsh-ac__btn" disabled={busy} onClick={() => setEditingId(null)}>取消</button>
                </div>
              ) : (
                <div className="dsh-ac-share__actions">
                  <button
                    type="button"
                    className="dsh-ac__btn"
                    data-share-copy
                    disabled={row.url === null}
                    onClick={() => { if (row.url !== null) void copyLink(row.url) }}
                  >复制链接</button>
                  <button type="button" className="dsh-ac__btn" data-share-edit disabled={busy || row.revokedAt !== null} onClick={() => startEdit(row)}>改期/次数</button>
                  <button type="button" className="dsh-ac__btn" data-share-revoke disabled={busy || row.revokedAt !== null} onClick={() => void revoke(row)}>吊销</button>
                </div>
              )}
            </section>
          ))}

          {audit.length > 0 ? (
            <section className="dsh-ac__export-option">
              <div className="dsh-ac__export-title">审计（最近 {audit.length} 条）</div>
              <div className="dsh-ac-share__audit" data-share-audit>
                {[...audit].reverse().map((event, index) => (
                  <div key={String(event.at) + '-' + String(index)} className="dsh-ac-share__audit-line">
                    {formatTime(event.at)} · {EVENT_TEXT[event.event] ?? event.event}
                    {event.actor === null ? '' : ' · ' + event.actor} · {event.detail}
                  </div>
                ))}
              </div>
            </section>
          ) : null}
          {notice !== '' ? <div className="dsh-ac__export-notice" role="status">{notice}</div> : null}
        </div>
      </div>
    </div>
  )
}
