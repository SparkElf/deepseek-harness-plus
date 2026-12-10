/**
 * The `dataops-artifact-apps` right-sidebar tab.
 *
 * One pane holds the cockpit catalogue (published apps plus cockpit templates) and, once a card
 * is opened, the sandboxed viewer. Both lists are proxied by the host so the browser holds no
 * DataOps token for reads.
 *
 * @module client/CockpitTab
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CockpitViewer } from './CockpitViewer.tsx'
import { ExternalCockpitPanel } from './ExternalCockpitPanel.tsx'
import { tabUrl } from './tab-url.ts'
import { CockpitShareDialog, type ShareTarget } from './CockpitShareDialog.tsx'

/** Minimal tab record Better Sidebar passes. */
interface TabRecord {
  meta?: unknown
  title?: string
}

/** What a card can hand back to the composer when "添加到对话" is pressed. */
export interface CockpitReferenceInput {
  kind: 'app' | 'template' | 'style'
  id: string
  name: string
  catalog?: string | null
}

/** Props this tab consumes. */
export interface CockpitTabProps {
  tab: TabRecord
  scope?: { sessionId?: string }
  visible?: boolean
  /** Insert a cockpit/template reference into the active composer. */
  insertArtifactReference?: (item: CockpitReferenceInput, sessionId?: string) => void
}

interface AppRow {
  id: string
  name: string
  description?: string | null
  catalog?: string | null
  status: string
  currentVersion: number
  publishedVersion: number
  updatedAt: string
  canManage?: boolean
}

interface TemplateRow {
  id: string
  name: string
  description?: string | null
  catalog?: string | null
  status?: string
  currentVersion?: number
  contract?: { slots?: string[]; question?: string } | null
  updatedAt?: string
}

/** One bundled visual style as the host styles route returns it. */
interface StyleRow {
  id: string
  name: string
  description: string
  theme: 'dark' | 'light'
  scenarios: string[]
  palette: Record<string, string>
  slots: string[]
  license: string
  version: number
}

interface SelectedCockpit {
  kind: 'app' | 'template' | 'component' | 'style'
  /** Address the render route understands: `<appId>`, `template/<templateId>` or `style/<styleId>`. */
  viewerId: string
  name: string
}

const readMeta = (value: unknown): { cockpitId?: string; cockpitName?: string; nonce?: string } => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const record = value as Record<string, unknown>
  return {
    cockpitId: typeof record.cockpitId === 'string' ? record.cockpitId : undefined,
    cockpitName: typeof record.cockpitName === 'string' ? record.cockpitName : undefined,
    nonce: typeof record.nonce === 'string' ? record.nonce : undefined,
  }
}

const readItems = <T,>(payload: unknown): T[] => {
  if (Array.isArray(payload)) return payload as T[]
  if (typeof payload === 'object' && payload !== null && Array.isArray((payload as { items?: unknown }).items)) {
    return (payload as { items: T[] }).items
  }
  return []
}

const versionLabel = (row: { currentVersion?: number; publishedVersion?: number }): string => {
  const version = row.publishedVersion || row.currentVersion || 1
  return 'v' + String(version)
}

/** Badge class and label per opened asset kind. */
const KIND_BADGE: Record<SelectedCockpit['kind'], { className: string; label: string }> = {
  app: { className: 'is-app', label: '应用' },
  template: { className: 'is-template', label: '模板' },
  component: { className: 'is-component', label: '组件' },
  style: { className: 'is-style', label: '风格' },
}

/**
 * All styling is local to the tab and consumes the host's `--dsw-*` tokens, so the panel follows
 * both light and dark themes without a second palette.
 */
const CSS = `
.dsh-ac {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--dsw-alias-bg-base, #151517);
  color: var(--dsw-alias-label-primary, #f9fafb);
}
.dsh-ac__head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  padding: 10px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.06));
  background: color-mix(in srgb, var(--dsw-alias-bg-base, #151517) 92%, transparent);
  backdrop-filter: blur(10px);
}
.dsh-ac__glyph {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  color: var(--dsw-alias-state-business-primary, #7aaaff);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #7aaaff) 14%, transparent);
  flex: none;
}
.dsh-ac__heading { flex: 1; min-width: 0; }
.dsh-ac__name {
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-ac__sub {
  margin-top: 1px;
  font-size: 10px;
  line-height: 14px;
  color: var(--dsw-alias-label-caption, #81858c);
  font-variant-numeric: tabular-nums;
}
.dsh-ac__icon {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #cfd3d6);
  cursor: pointer;
  flex: none;
}
.dsh-ac__icon:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08)); color: var(--dsw-alias-label-primary, #f9fafb); }
.dsh-ac__icon:focus-visible, .dsh-ac__btn:focus-visible, .dsh-ac__card:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #7aaaff));
  outline-offset: 1px;
}
.dsh-ac__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dsh-ac__section { display: flex; flex-direction: column; gap: 6px; }
.dsh-ac__section-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 2px 1px;
  font-size: 11px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary, #cfd3d6);
}
.dsh-ac__count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-3, #353638);
  color: var(--dsw-alias-label-caption, #81858c);
  font-size: 10px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.dsh-ac__views {
  display: flex;
  gap: 4px;
  flex: none;
  padding: 6px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.06));
}
.dsh-ac__view {
  appearance: none;
  height: 26px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #cfd3d6);
  font-size: 10px;
  font-weight: 500;
  cursor: pointer;
}
.dsh-ac__view:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08)); }
.dsh-ac__view.is-active {
  border-color: var(--dsw-alias-border-l3, rgba(255,255,255,.16));
  background: var(--dsw-alias-bg-layer-3, #353638);
  color: var(--dsw-alias-label-primary, #f9fafb);
}
.dsh-ac__view:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #7aaaff));
  outline-offset: 1px;
}
.dsh-ac__list { display: flex; flex-direction: column; gap: 6px; }
.dsh-ac__card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  padding: 10px 11px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.06));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2, #2c2c2e);
  color: inherit;
  cursor: pointer;
  transition: border-color 140ms ease, background 140ms ease, transform 140ms ease;
}
.dsh-ac__card:hover {
  border-color: var(--dsw-alias-border-l3, rgba(255,255,255,.16));
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, #2c2c2e) 82%, var(--dsw-alias-bg-layer-3, #353638));
  transform: translateY(-1px);
}
.dsh-ac__card-top { display: flex; align-items: center; gap: 5px; min-width: 0; }
.dsh-ac__badge {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: .01em;
  flex: none;
}
.dsh-ac__badge.is-app {
  color: var(--dsw-alias-state-business-primary, #7aaaff);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #7aaaff) 15%, transparent);
}
.dsh-ac__badge.is-component {
  color: var(--dsw-alias-state-success-primary, #22c55e);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 15%, transparent);
}
.dsh-ac__badge.is-template {
  /* 模板用「蓝 × 红」两个既有 token 混出紫色，不引入新的硬编码色值。 */
  color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #7aaaff) 55%, var(--dsw-alias-state-error-secondary, #f25a5a));
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #7aaaff) 12%, var(--dsw-alias-state-error-secondary, #f25a5a) 10%, transparent);
}
.dsh-ac__badge.is-style {
  /* 风格用「蓝 × 绿」两个既有 token 混出青色，与模板紫区分。 */
  color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #7aaaff) 55%, var(--dsw-alias-state-success-primary, #22c55e));
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #7aaaff) 12%, var(--dsw-alias-state-success-primary, #22c55e) 10%, transparent);
}
.dsh-ac__swatches { display: inline-flex; align-items: center; gap: 3px; margin-left: auto; }
.dsh-ac__status + .dsh-ac__swatches { margin-left: 0; }
.dsh-ac__swatch {
  width: 9px;
  height: 9px;
  border-radius: 3px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255,255,255,.12));
  flex: none;
}
.dsh-ac__status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  font-size: 10px;
  color: var(--dsw-alias-label-caption, #81858c);
  flex: none;
}
.dsh-ac__status::before {
  content: "";
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}
.dsh-ac__status.is-published { color: var(--dsw-alias-state-success-primary, #22c55e); }
.dsh-ac__status.is-draft { color: var(--dsw-alias-state-warn-primary, #f59e0b); }
.dsh-ac__card-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  line-height: 17px;
  color: var(--dsw-alias-label-primary, #f9fafb);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-ac__card-desc {
  margin: 0;
  font-size: 10px;
  line-height: 14px;
  color: var(--dsw-alias-label-secondary, #cfd3d6);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.dsh-ac__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 10px;
  color: var(--dsw-alias-label-caption, #81858c);
  font-variant-numeric: tabular-nums;
}
.dsh-ac__meta .dot { width: 2px; height: 2px; border-radius: 50%; background: currentColor; opacity: .7; }
.dsh-ac__actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
}
.dsh-ac__btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l3, rgba(255,255,255,.16));
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary, #f9fafb);
  font-size: 10px;
  font-weight: 500;
  cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease;
}
.dsh-ac__btn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08)); }
.dsh-ac__btn.is-primary {
  border-color: var(--dsw-alias-state-business-primary, #7aaaff);
  background: var(--dsw-alias-state-business-primary, #7aaaff);
  color: var(--dsw-alias-label-primary-foreground, #0f1115);
}
.dsh-ac__btn.is-primary:hover { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #7aaaff) 86%, white); }
.dsh-ac__btn:disabled { opacity: .45; cursor: not-allowed; }
.dsh-ac__state {
  padding: 22px 12px;
  text-align: center;
  font-size: 11px;
  color: var(--dsw-alias-label-caption, #81858c);
}
.dsh-ac__error {
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #f25a5a) 35%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #f25a5a) 9%, transparent);
  color: var(--dsw-alias-state-error-primary, #f25a5a);
  font-size: 10px;
  line-height: 15px;
}
.dsh-ac__toast {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 10px;
  z-index: 5;
  padding: 6px 10px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255,255,255,.12));
  border-radius: 7px;
  background: var(--dsw-alias-bg-layer-3, #353638);
  color: var(--dsw-alias-label-primary, #f9fafb);
  font-size: 10px;
  text-align: center;
  box-shadow: var(--dsw-elevation-prominent, 0 8px 24px rgba(0,0,0,.28));
  pointer-events: none;
}
.dsh-ac-viewer { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.dsh-ac-viewer__head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  padding: 8px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.06));
}
.dsh-ac-viewer__back {
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #cfd3d6);
  cursor: pointer;
  font-size: 11px;
  padding: 2px 4px;
  border-radius: 5px;
}
.dsh-ac-viewer__back:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08)); color: var(--dsw-alias-label-primary, #f9fafb); }
.dsh-ac-viewer__title {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-ac__dialog-mask {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  background: color-mix(in srgb, var(--dsw-alias-bg-base, #151517) 55%, transparent);
  backdrop-filter: blur(3px);
}
.dsh-ac__dialog {
  width: min(420px, 100%);
  max-height: 100%;
  overflow: auto;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255,255,255,.12));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2, #2c2c2e);
  box-shadow: var(--dsw-elevation-prominent, 0 18px 48px rgba(0,0,0,.4));
}
.dsh-ac__dialog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.06));
  font-size: 12px;
  font-weight: 600;
}
.dsh-ac__dialog-body { display: flex; flex-direction: column; gap: 10px; padding: 12px; }
.dsh-ac__export-option {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.06));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, #232324);
}
.dsh-ac__export-title { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-primary, #f9fafb); }
.dsh-ac__export-desc { margin: 0; font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-secondary, #cfd3d6); }
.dsh-ac__export-notice {
  padding: 6px 9px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 12%, transparent);
  color: var(--dsw-alias-state-success-primary, #22c55e);
  font-size: 10px;
}
@media (max-width: 420px) {
  .dsh-ac__head, .dsh-ac-viewer__head { padding: 8px 10px; }
  .dsh-ac__body { padding: 8px; }
  .dsh-ac__views { padding: 5px 8px; }
  .dsh-ac__view { padding: 0 8px; }
  .dsh-ac__actions { flex-wrap: wrap; }
  .dsh-ac__actions .dsh-ac__btn { flex: 1 1 auto; }
}
`

/** Cockpit catalogue plus viewer. */
export function CockpitTab({ tab, scope, insertArtifactReference }: CockpitTabProps) {
  const meta = readMeta(tab.meta)
  const [apps, setApps] = useState<AppRow[]>([])
  const [templates, setTemplates] = useState<TemplateRow[]>([])
  const [components, setComponents] = useState<TemplateRow[]>([])
  const [styles, setStyles] = useState<StyleRow[]>([])
  const [defaultStyle, setDefaultStyle] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [templateError, setTemplateError] = useState<string | null>(null)
  const [componentError, setComponentError] = useState<string | null>(null)
  const [styleError, setStyleError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState<SelectedCockpit | null>(
    meta.cockpitId === undefined
      ? null
      : { kind: 'app', viewerId: meta.cockpitId, name: meta.cockpitName ?? '驾驶舱' },
  )
  const [reloadToken, setReloadToken] = useState(0)
  const [view, setView] = useState<'internal' | 'external'>('internal')
  const [externalReload, setExternalReload] = useState(0)
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    setTemplateError(null)
    setComponentError(null)
    setStyleError(null)
    const fetchList = (url: string) => fetch(tabUrl(url), { headers: { accept: 'application/json' } })
      .then(async (response) => {
        const payload = await response.json() as { items?: TemplateRow[]; error?: string }
        if (!response.ok) throw new Error(payload.error ?? 'HTTP ' + String(response.status))
        return readItems<TemplateRow>(payload)
      })
    const [appsResult, templatesResult, componentsResult, stylesResult] = await Promise.allSettled([
      fetch(tabUrl('/dsh-artifact-app/apps?pageSize=50'), { headers: { accept: 'application/json' } })
        .then(async (response) => {
          const payload = await response.json() as { items?: AppRow[]; error?: string }
          if (!response.ok) throw new Error(payload.error ?? 'HTTP ' + String(response.status))
          return payload.items ?? []
        }),
      fetchList('/dsh-artifact-app/templates'),
      fetchList('/dsh-artifact-app/templates?appType=COMPONENT'),
      fetch(tabUrl('/dsh-artifact-app/styles'), { headers: { accept: 'application/json' } })
        .then(async (response) => {
          const payload = await response.json() as { items?: StyleRow[]; defaultStyle?: string; error?: string }
          if (!response.ok) throw new Error(payload.error ?? 'HTTP ' + String(response.status))
          return { items: payload.items ?? [], defaultStyle: payload.defaultStyle ?? '' }
        }),
    ])
    if (appsResult.status === 'fulfilled') setApps(appsResult.value)
    else setError(appsResult.reason instanceof Error ? appsResult.reason.message : String(appsResult.reason))
    if (templatesResult.status === 'fulfilled') setTemplates(templatesResult.value)
    else setTemplateError(templatesResult.reason instanceof Error ? templatesResult.reason.message : String(templatesResult.reason))
    if (componentsResult.status === 'fulfilled') setComponents(componentsResult.value)
    else setComponentError(componentsResult.reason instanceof Error ? componentsResult.reason.message : String(componentsResult.reason))
    if (stylesResult.status === 'fulfilled') {
      setStyles(stylesResult.value.items)
      setDefaultStyle(stylesResult.value.defaultStyle)
    } else setStyleError(stylesResult.reason instanceof Error ? stylesResult.reason.message : String(stylesResult.reason))
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if (meta.cockpitId === undefined) return
    setSelected({ kind: 'app', viewerId: meta.cockpitId, name: meta.cockpitName ?? '驾驶舱' })
    setReloadToken((value) => value + 1)
  }, [meta.cockpitId, meta.cockpitName, meta.nonce])

  useEffect(() => {
    if (notice === '') return undefined
    const timer = window.setTimeout(() => setNotice(''), 2400)
    return () => window.clearTimeout(timer)
  }, [notice])

  const catalogs = useMemo(
    () => [...new Set([
      ...apps.map((app) => app.catalog),
      ...templates.map((template) => template.catalog),
      ...components.map((component) => component.catalog),
    ].filter((value): value is string => typeof value === 'string' && value !== ''))],
    [apps, templates, components],
  )

  /** 目录后缀单独求值，避免在 view 三元分支里再嵌三元。 */
  const catalogSuffix = catalogs.length > 0 ? ' · ' + catalogs.join(' / ') : ''

  const openApp = (app: AppRow): void => setSelected({ kind: 'app', viewerId: app.id, name: app.name })
  const openTemplate = (template: TemplateRow): void => setSelected({
    kind: 'template',
    viewerId: 'template/' + template.id,
    name: template.name,
  })
  const openComponent = (component: TemplateRow): void => setSelected({
    kind: 'component',
    viewerId: 'template/' + component.id,
    name: component.name,
  })
  const openStyle = (style: StyleRow): void => setSelected({
    kind: 'style',
    viewerId: 'style/' + style.id,
    name: style.name,
  })

  const addToConversation = (item: CockpitReferenceInput): void => {
    if (insertArtifactReference === undefined) {
      setNotice('当前会话不可用，无法插入引用')
      return
    }
    try {
      insertArtifactReference(item, scope?.sessionId)
      setNotice('已添加到对话')
    } catch (cause) {
      setNotice('插入引用失败：' + (cause instanceof Error ? cause.message : String(cause)))
    }
  }

  /**
   * 导出对话框：常规（zip，素材外链）与全量（单文件，内联 assets）。
   * 两者都走后端 `GET /api/artifact-apps/:id/export?mode=…`，经插件网关带调用者 token 转发。
   */
  const [exportOpen, setExportOpen] = useState(false)
  const [exporting, setExporting] = useState<'external' | 'inline' | null>(null)
  const [exportNotice, setExportNotice] = useState('')

  const fetchToken = async (): Promise<string> => {
    const response = await fetch(tabUrl('/dsh-artifact-app/token'), { headers: { accept: 'application/json' }, cache: 'no-store' })
    const payload = await response.json() as { token?: string; error?: string }
    if (!response.ok || typeof payload.token !== 'string' || payload.token.trim() === '') {
      throw new Error(payload.error ?? '读取 DataOps 登录凭证失败')
    }
    return payload.token
  }

  const downloadExport = async (mode: 'external' | 'inline'): Promise<void> => {
    if (selected === null || selected.kind !== 'app' || exporting !== null) return
    setExporting(mode)
    setExportNotice('')
    try {
      const token = await fetchToken()
      const url = tabUrl('/dsh-artifact-app/gateway/api/artifact-apps/' + encodeURIComponent(selected.viewerId) + '/export?mode=' + mode)
      const response = await fetch(url, { headers: { 'x-dataops-token': token } })
      if (!response.ok) throw new Error('导出失败（HTTP ' + String(response.status) + '）')
      const blob = await response.blob()
      const objectUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = (selected.name || 'cockpit') + (mode === 'external' ? '.zip' : '.html')
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(objectUrl)
      setExportNotice('已开始下载')
    } catch (cause) {
      setExportNotice('导出失败：' + (cause instanceof Error ? cause.message : String(cause)))
    } finally {
      setExporting(null)
    }
  }

  const copyToken = async (): Promise<void> => {
    try {
      const token = await fetchToken()
      try {
        await navigator.clipboard.writeText(token)
      } catch {
        const area = document.createElement('textarea')
        area.value = token
        document.body.appendChild(area)
        area.select()
        document.execCommand('copy')
        area.remove()
      }
      setExportNotice('token 已复制')
    } catch (cause) {
      setExportNotice('复制失败：' + (cause instanceof Error ? cause.message : String(cause)))
    }
  }

  if (selected !== null) {
    return (
      <div className="dsh-ac">
        <style>{CSS}</style>
        <div className="dsh-ac-viewer">
          <div className="dsh-ac-viewer__head">
            <button type="button" className="dsh-ac-viewer__back" onClick={() => setSelected(null)}>← 列表</button>
            <span className={'dsh-ac__badge ' + KIND_BADGE[selected.kind].className}>{KIND_BADGE[selected.kind].label}</span>
            <div className="dsh-ac-viewer__title">{selected.name}</div>
            <button
              type="button"
              className="dsh-ac__icon"
              title="刷新"
              aria-label="刷新"
              onClick={() => setReloadToken((value) => value + 1)}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-3-6.7" />
                <path d="M21 4v5h-5" />
              </svg>
            </button>
            <button
              type="button"
              className="dsh-ac__icon"
              title="全屏查看"
              aria-label="全屏查看"
              onClick={() => {
                const host = document.querySelector('[data-artifact-fullscreen-host]') as HTMLElement | null
                const target = host ?? document.querySelector('iframe[data-artifact-viewer]')?.parentElement ?? null
                if (target === null) return
                if (document.fullscreenElement !== null) void document.exitFullscreen()
                else void target.requestFullscreen?.().catch(() => undefined)
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 9V4h5" /><path d="M20 9V4h-5" /><path d="M4 15v5h5" /><path d="M20 15v5h-5" />
              </svg>
            </button>
            {selected.kind === 'app' ? (
              <button
                type="button"
                className="dsh-ac__icon"
                title="导出"
                aria-label="导出"
                onClick={() => { setExportNotice(''); setExportOpen(true) }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3v12" />
                  <path d="M7 10l5 5 5-5" />
                  <path d="M4 21h16" />
                </svg>
              </button>
            ) : null}
            {selected.kind === 'app' && apps.find((app) => app.id === selected.viewerId)?.canManage === true ? (
              <button
                type="button"
                className="dsh-ac__icon"
                title="分享"
                aria-label="分享"
                data-action="share"
                onClick={() => setShareTarget({ id: selected.viewerId, name: selected.name })}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                  <path d="M8.6 13.5l6.8 4" /><path d="M15.4 6.5l-6.8 4" />
                </svg>
              </button>
            ) : null}
          </div>
          <div data-artifact-fullscreen-host style={{ flex: 1, minHeight: 0 }}>
            <CockpitViewer artifactId={selected.viewerId} reloadToken={reloadToken} />
          </div>
        </div>
        {exportOpen && (
          <div className="dsh-ac__dialog-mask" data-export-dialog role="dialog" aria-modal="true" aria-label="导出驾驶舱">
            <div className="dsh-ac__dialog">
              <div className="dsh-ac__dialog-head">
                <span>导出驾驶舱</span>
                <button type="button" className="dsh-ac__icon" aria-label="关闭" onClick={() => setExportOpen(false)}>×</button>
              </div>
              <div className="dsh-ac__dialog-body">
                <section className="dsh-ac__export-option">
                  <div className="dsh-ac__export-title">常规导出</div>
                  <p className="dsh-ac__export-desc">zip 包：HTML 与 assets 分离，解压后需静态托管；HTML 通过相对路径引用素材。</p>
                  <button
                    type="button"
                    className="dsh-ac__btn is-primary"
                    data-export-mode="external"
                    disabled={exporting !== null}
                    onClick={() => void downloadExport('external')}
                  >{exporting === 'external' ? '导出中…' : '下载 zip'}</button>
                </section>
                <section className="dsh-ac__export-option">
                  <div className="dsh-ac__export-title">全量导出（内联 assets）</div>
                  <p className="dsh-ac__export-desc">单文件 HTML：双击即可打开；取数时需要粘贴 token。</p>
                  <button
                    type="button"
                    className="dsh-ac__btn is-primary"
                    data-export-mode="inline"
                    disabled={exporting !== null}
                    onClick={() => void downloadExport('inline')}
                  >{exporting === 'inline' ? '导出中…' : '下载 HTML'}</button>
                </section>
                <section className="dsh-ac__export-option">
                  <div className="dsh-ac__export-title">当前 token</div>
                  <p className="dsh-ac__export-desc">全量导出取数时使用。当前 JWT 约到 2027-09，实际以登录态为准。</p>
                  <button type="button" className="dsh-ac__btn" data-copy-token onClick={() => void copyToken()}>复制当前 token</button>
                </section>
                {exportNotice !== '' ? <div className="dsh-ac__export-notice" role="status">{exportNotice}</div> : null}
              </div>
            </div>
          </div>
        )}
        {notice !== '' ? <div className="dsh-ac__toast" role="status">{notice}</div> : null}
        {shareTarget !== null ? <CockpitShareDialog cockpit={shareTarget} onClose={() => setShareTarget(null)} /> : null}
      </div>
    )
  }

  return (
    <div className="dsh-ac">
      <style>{CSS}</style>
      <div className="dsh-ac__head">
        <span className="dsh-ac__glyph" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 18a8 8 0 1 1 16 0" />
            <path d="M12 18l4.2-5" />
            <circle cx="12" cy="18" r="1.4" />
          </svg>
        </span>
        <div className="dsh-ac__heading">
          <div className="dsh-ac__name">驾驶舱</div>
          <div className="dsh-ac__sub">
            {view === 'internal'
              ? <>
                  {apps.length} 个应用 · {styles.length} 个风格 · {templates.length} 个模板 · {components.length} 个组件
                  {catalogSuffix}
                </>
              : '外部注册表 · 新窗口打开 · M1'}
          </div>
        </div>
        <button
          type="button"
          className="dsh-ac__icon"
          title="刷新"
          aria-label="刷新"
          onClick={() => {
            if (view === 'external') setExternalReload((value) => value + 1)
            else void load()
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-3-6.7" />
            <path d="M21 4v5h-5" />
          </svg>
        </button>
      </div>

      <div className="dsh-ac__views" role="tablist" aria-label="驾驶舱来源">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'internal'}
          className={'dsh-ac__view' + (view === 'internal' ? ' is-active' : '')}
          onClick={() => setView('internal')}
        >内部资产</button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'external'}
          className={'dsh-ac__view' + (view === 'external' ? ' is-active' : '')}
          onClick={() => setView('external')}
        >外部驾驶舱</button>
      </div>

      {view === 'external' && <ExternalCockpitPanel reloadToken={externalReload} />}
      {view === 'internal' && (
      <div className="dsh-ac__body">
        {loading ? <div className="dsh-ac__state">正在加载驾驶舱资产…</div> : null}
        {error !== null ? <div className="dsh-ac__error" role="alert">{error}</div> : null}

        {!loading && error === null && (
          <section className="dsh-ac__section">
            <div className="dsh-ac__section-head">
              <span>应用</span>
              <span className="dsh-ac__count">{apps.length}</span>
            </div>
            {apps.length === 0 && <div className="dsh-ac__state">暂无驾驶舱应用</div>}
            {apps.length > 0 && (
              <div className="dsh-ac__list">
                {apps.map((app) => (
                  <article
                    key={app.id}
                    className="dsh-ac__card"
                    data-cockpit-id={app.id}
                    tabIndex={0}
                    onClick={() => openApp(app)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openApp(app) }
                    }}
                  >
                    <div className="dsh-ac__card-top">
                      <span className="dsh-ac__badge is-app">应用</span>
                      <span className={`dsh-ac__status ${app.status === 'PUBLISHED' ? 'is-published' : 'is-draft'}`}>
                        {app.status === 'PUBLISHED' ? '已发布' : '草稿'}
                      </span>
                    </div>
                    <h3 className="dsh-ac__card-title" title={app.name}>{app.name}</h3>
                    {app.description ? <p className="dsh-ac__card-desc">{app.description}</p> : null}
                    <div className="dsh-ac__meta">
                      <span>{app.catalog ?? '未分类'}</span>
                      <span className="dot" />
                      <span>{versionLabel(app)}</span>
                    </div>
                    <div className="dsh-ac__actions" onClick={(event) => event.stopPropagation()}>
                      <button type="button" className="dsh-ac__btn is-primary" data-action="view" onClick={() => openApp(app)}>查看</button>
                      <button
                        type="button"
                        className="dsh-ac__btn"
                        data-action="insert"
                        onClick={() => addToConversation({ kind: 'app', id: app.id, name: app.name, catalog: app.catalog })}
                      >添加到对话</button>
                      {app.canManage === true ? (
                        <button
                          type="button"
                          className="dsh-ac__btn"
                          data-action="share"
                          onClick={() => setShareTarget({ id: app.id, name: app.name })}
                        >分享</button>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {!loading && (
          <section className="dsh-ac__section">
            <div className="dsh-ac__section-head">
              <span>风格模板</span>
              <span className="dsh-ac__count">{styles.length}</span>
            </div>
            {styleError !== null ? <div className="dsh-ac__error" role="alert">风格模板加载失败：{styleError}</div> : null}
            {styleError === null && styles.length === 0 ? <div className="dsh-ac__state">暂无风格模板</div> : null}
            {styles.length > 0 && (
              <div className="dsh-ac__list">
                {styles.map((style) => (
                  <article
                    key={style.id}
                    className="dsh-ac__card"
                    data-style-id={style.id}
                    tabIndex={0}
                    onClick={() => openStyle(style)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openStyle(style) }
                    }}
                  >
                    <div className="dsh-ac__card-top">
                      <span className="dsh-ac__badge is-style">风格</span>
                      {style.id === defaultStyle ? <span className="dsh-ac__status is-published">默认</span> : null}
                      <span className="dsh-ac__swatches" aria-hidden="true">
                        {['bg', 'accent', 'accent2'].map((key) => (
                          <span key={key} className="dsh-ac__swatch" style={{ background: style.palette[key] ?? 'transparent' }} />
                        ))}
                      </span>
                    </div>
                    <h3 className="dsh-ac__card-title" title={style.name}>{style.name}</h3>
                    <p className="dsh-ac__card-desc">{style.description}</p>
                    <div className="dsh-ac__meta">
                      <span>{style.theme === 'light' ? '浅色' : '深色'}</span>
                      <span className="dot" />
                      <span>{style.scenarios.join(' / ')}</span>
                      <span className="dot" />
                      <span>{style.license}</span>
                    </div>
                    <div className="dsh-ac__actions" onClick={(event) => event.stopPropagation()}>
                      <button type="button" className="dsh-ac__btn is-primary" data-action="view" onClick={() => openStyle(style)}>查看</button>
                      <button
                        type="button"
                        className="dsh-ac__btn"
                        data-action="insert"
                        onClick={() => addToConversation({ kind: 'style', id: style.id, name: style.name })}
                      >添加到对话</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {!loading && (
          <section className="dsh-ac__section">
            <div className="dsh-ac__section-head">
              <span>模板</span>
              <span className="dsh-ac__count">{templates.length}</span>
            </div>
            {templateError !== null ? <div className="dsh-ac__error" role="alert">模板加载失败：{templateError}</div> : null}
            {templateError === null && templates.length === 0 ? <div className="dsh-ac__state">暂无驾驶舱模板</div> : null}
            {templates.length > 0 && (
              <div className="dsh-ac__list">
                {templates.map((template) => {
                  const slots = template.contract?.slots ?? []
                  return (
                    <article
                      key={template.id}
                      className="dsh-ac__card"
                      data-template-id={template.id}
                      tabIndex={0}
                      onClick={() => openTemplate(template)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openTemplate(template) }
                      }}
                    >
                      <div className="dsh-ac__card-top">
                        <span className="dsh-ac__badge is-template">模板</span>
                        <span className="dsh-ac__status">{versionLabel(template)}</span>
                      </div>
                      <h3 className="dsh-ac__card-title" title={template.name}>{template.name}</h3>
                      <p className="dsh-ac__card-desc">
                        {template.description || template.contract?.question || '驾驶舱模板，可选择后填写数据槽位。'}
                      </p>
                      <div className="dsh-ac__meta">
                        <span>{template.catalog ?? '未分类'}</span>
                        {slots.length > 0 ? <span className="dot" /> : null}
                        {slots.length > 0 ? <span>{slots.length} 个槽位</span> : null}
                      </div>
                      <div className="dsh-ac__actions" onClick={(event) => event.stopPropagation()}>
                        <button type="button" className="dsh-ac__btn is-primary" data-action="view" onClick={() => openTemplate(template)}>查看</button>
                        <button
                          type="button"
                          className="dsh-ac__btn"
                          data-action="insert"
                          onClick={() => addToConversation({ kind: 'template', id: template.id, name: template.name, catalog: template.catalog })}
                        >添加到对话</button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {!loading && (
          <section className="dsh-ac__section">
            <div className="dsh-ac__section-head">
              <span>组件</span>
              <span className="dsh-ac__count">{components.length}</span>
            </div>
            {componentError !== null ? <div className="dsh-ac__error" role="alert">组件加载失败：{componentError}</div> : null}
            {componentError === null && components.length === 0 ? <div className="dsh-ac__state">暂无组件参考</div> : null}
            {components.length > 0 && (
              <div className="dsh-ac__list">
                {components.map((component) => {
                  const tags = Array.isArray((component.contract as { tags?: unknown } | null)?.tags)
                    ? ((component.contract as { tags: string[] }).tags)
                    : []
                  return (
                    <article
                      key={component.id}
                      className="dsh-ac__card"
                      data-component-id={component.id}
                      tabIndex={0}
                      onClick={() => openComponent(component)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openComponent(component) }
                      }}
                    >
                      <div className="dsh-ac__card-top">
                        <span className="dsh-ac__badge is-component">组件</span>
                        <span className="dsh-ac__status">{versionLabel(component)}</span>
                      </div>
                      <h3 className="dsh-ac__card-title" title={component.name}>{component.name}</h3>
                      <p className="dsh-ac__card-desc">{component.description || '可预览、供 AI 参考的组件实现。'}</p>
                      <div className="dsh-ac__meta">
                        <span>{component.catalog ?? '未分类'}</span>
                        {tags.length > 0 ? <span className="dot" /> : null}
                        {tags.slice(0, 4).map((tag) => <span key={tag}>{tag}</span>)}
                      </div>
                      <div className="dsh-ac__actions" onClick={(event) => event.stopPropagation()}>
                        <button type="button" className="dsh-ac__btn is-primary" data-action="view" onClick={() => openComponent(component)}>查看</button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}
      </div>
      )}
      {notice !== '' ? <div className="dsh-ac__toast" role="status">{notice}</div> : null}
      {shareTarget !== null ? <CockpitShareDialog cockpit={shareTarget} onClose={() => setShareTarget(null)} /> : null}
    </div>
  )
}
