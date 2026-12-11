/**
 * The model tools that drive cockpit artifacts, the external cockpit registry, and
 * external share links.
 *
 * They are deliberately thin: every authorization and data decision stays on the
 * DataOps API, and the tools only shape a small JSON answer for the model. HTML is
 * read from the workspace, validated against the template contract, and published
 * through the same endpoint the browser uses.
 *
 * @module tools
 */

import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { defineTool, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import { packTemplateDir } from './client/pack.ts'
import type { Context } from '@deepseek-ai/cordis'
import { ArtifactApi, type GrantInput } from './api.ts'
import type { Config } from './config.ts'
import { assertExternalCockpitId } from './external.ts'
import { losslessJson } from './lossless-json.ts'
import { SHARE_VIEW_PATH } from './share-routes.ts'
import { ShareStore, shareStatus, type ShareRecord } from './shares.ts'
import { listCockpitStyles, readCockpitStyleHtml, readCockpitStyleManifest, resolveDefaultStyle } from './styles.ts'
import { assertCockpitHtml } from './templates.ts'
import type { OpenCockpitHub } from './open-hub.ts'

type ToolJson = null | boolean | number | string | ToolJson[] | { [key: string]: ToolJson }
const toolJson = <T,>(value: T): Record<string, ToolJson> => value as unknown as Record<string, ToolJson>
const open = { type: 'object', additionalProperties: true } as const
const textOutput = (_args: unknown, value: unknown): Array<{ type: 'text'; text: string }> => [
  { type: 'text', text: JSON.stringify(value, null, 2) },
]

/** Everything the tools need from the plugin instance. */
export interface ToolDeps {
  ctx: Context
  api: ArtifactApi
  hub: OpenCockpitHub
  config: Config
  store: ShareStore
}

/** Resolve a tool-supplied HTML path inside the configured workspace root. */
const resolveHtmlPath = (config: Config, htmlPath: string): string => {
  const root = resolve(config.workspaceRoot)
  const target = resolve(root, htmlPath)
  if (target !== root && !target.startsWith(root + sep)) {
    throw new Error('html_path 必须位于工作区内：' + config.workspaceRoot)
  }
  return target
}

/** Read the cockpit HTML a publish call names. */
const readCockpitHtml = async (config: Config, htmlPath: string): Promise<string> => {
  const target = resolveHtmlPath(config, htmlPath)
  const html = await readFile(target, 'utf8')
  assertCockpitHtml(html, config.htmlMaxBytes)
  return html
}

/** Shape one app row for a tool answer. */
/**
 * 组件 HTML 里内联的可信 vendor 包（echarts-gl 等）不返回给模型。
 * 与后端 `stripVendorBundles` 同一约定：只认 `data-vendor` 标记，不是用户输入。
 */
const stripVendorBundles = (html: string): string =>
  html.replace(/<script\b[^>]*\bdata-vendor\b[^>]*>[\s\S]*?<\/script>/giu, '<!-- vendor bundle omitted -->')

/** 组件契约（contract 是 Json，读时做窄化）。 */
const componentMeta = (contract: unknown) => {
  const record = typeof contract === 'object' && contract !== null ? contract as Record<string, unknown> : {}
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '') : []
  return { tags: strings(record.tags), capabilities: strings(record.capabilities), requires: strings(record.requires) }
}

const appSummary = (app: { id: string; name: string; description?: string | null; catalog?: string | null; status: string; currentVersion: number; publishedVersion: number; refreshIntervalSeconds?: number; keepConnection?: boolean; canManage?: boolean; updatedAt: string }) => ({
  id: app.id,
  name: app.name,
  description: app.description ?? null,
  catalog: app.catalog ?? null,
  status: app.status,
  currentVersion: app.currentVersion,
  publishedVersion: app.publishedVersion,
  refreshIntervalSeconds: app.refreshIntervalSeconds ?? null,
  keepConnection: app.keepConnection ?? false,
  canManage: app.canManage ?? false,
  updatedAt: app.updatedAt,
})

/**
 * Register the cockpit tools on one plugin instance.
 * @param deps - API client, SSE hub and host config.
 */
export function registerCockpitTools(deps: ToolDeps): void {
  const { ctx, api, hub, config } = deps

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'artifact_template_list',
    description: 'List the published cockpit templates (id, name, catalog, slots, question). Call this before writing cockpit HTML; pick a template instead of writing a layout from scratch.',
    parameters: {},
    output: { schema: open, render: textOutput },
    execute: async () => {
      const rows = await api.listTemplates()
      return toolJson({
        ok: true,
        items: rows.map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description ?? null,
          catalog: row.catalog ?? null,
          slots: row.contract?.slots ?? [],
          question: row.contract?.question ?? null,
          version: row.currentVersion ?? 1,
          updatedAt: row.updatedAt ?? null,
        })),
      })
    },
  })), 'artifact-app: template list tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'artifact_template_publish',
    description:
      'Publish a cockpit template from a directory in the workspace. The directory must contain template.json '
      + '(id/name/catalog/slots/question), template.html, and an optional assets/ folder. Reference assets in the HTML '
      + 'as asset://<logical-name> where <logical-name> is the file name without extension. The server validates the '
      + 'archive (path traversal, size, extension whitelist, SVG scripts) before storing it.',
    parameters: {
      directory: { type: 'string', required: true, description: 'Workspace-relative directory holding the template package.' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { directory: string }) => {
      const dir = args.directory.trim()
      if (dir === '') throw new Error('directory 不能为空')
      const zip = await packTemplateDir(dir)
      const result = await api.publishTemplatePackage(zip.toString('base64'))
      return toolJson({
        ok: true,
        templateId: result.templateId,
        version: result.version,
        assets: result.assets,
        bytes: zip.byteLength,
        hint: '模板已发布。现在可以用 artifact_app_create 或 artifact_app_publish 引用 template_id 建应用。',
      })
    },
  })), 'artifact-app: template publish tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'artifact_template_get',
    description: 'Read one cockpit template: metadata, required slots, and its full HTML skeleton. Fill only the data-slot regions; never rewrite the artifactApp runtime or the required markers.',
    parameters: {
      template_id: { type: 'string', required: true, description: 'Template id from artifact_template_list.' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { template_id: string }) => {
      const [meta, body] = await Promise.all([api.getTemplate(args.template_id), api.getTemplateHtml(args.template_id)])
      return toolJson({
        ok: true,
        id: meta.id,
        name: meta.name,
        description: meta.description ?? null,
        catalog: meta.catalog ?? null,
        slots: meta.contract?.slots ?? [],
        question: meta.contract?.question ?? null,
        // 模板 HTML 接口只返回 { id, html }；版本取元数据，避免输出里出现 undefined。
        version: meta.currentVersion ?? body.version ?? 1,
        html: body.html,
      })
    },
  })), 'artifact-app: template get tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'artifact_style_list',
    description:
      'List the bundled visual style templates (id, name, theme, scenarios, palette, license). '
      + 'Styles are self-contained HTML skeletons sharing one layout grid; pick one by visual scenario '
      + 'when the user names a look (科技蓝黑/淡雅白底/红金/国风科技融合) or no DataOps business template fits. '
      + 'The default style applies when the user names none.',
    parameters: {},
    output: { schema: open, render: textOutput },
    execute: async () => {
      const items = await listCockpitStyles()
      const fallback = resolveDefaultStyle(items, config.defaultStyle)
      return toolJson({
        ok: true,
        defaultStyle: fallback.id,
        items: items.map((manifest) => ({
          id: manifest.id,
          name: manifest.name,
          description: manifest.description,
          theme: manifest.theme,
          scenarios: manifest.scenarios,
          palette: manifest.palette,
          slots: manifest.slots,
          license: manifest.license,
          version: manifest.version,
        })),
      })
    },
  })), 'artifact-app: style list tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'artifact_style_get',
    description:
      'Read one bundled visual style template: manifest plus its full self-contained HTML skeleton. '
      + 'Fill the data-slot regions with real data (artifactApp.query/callApi) and attach the block-lineage attributes of authoring hard rule 10; '
      + 'keep the shared grid, the token layer and the artifactApp runtime markers unchanged. '
      + 'The document theme follows the style manifest; the host injects the matching theme reset.',
    parameters: {
      style_id: { type: 'string', required: true, description: 'Style id from artifact_style_list, e.g. tech-blue.' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { style_id: string }) => {
      const [manifest, html] = await Promise.all([readCockpitStyleManifest(args.style_id), readCockpitStyleHtml(args.style_id)])
      return toolJson({ ok: true, ...manifest, html })
    },
  })), 'artifact-app: style get tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'component_search',
    description:
      '优先复用模板里已有的组件实现（直接改数据/文案/样式）。\n'
      + '只有当模板中没有该组件、或模板里的实现达不到需求，且你自己不确定怎么写时，才检索组件库获取参考实现。\n'
      + '适用：已选定模板/正在改模板，但其中某个组件（图表、地图、交互控件）不知道怎么落地。\n'
      + '不适用：还没选模板（先看模板库）；或自己完全会写。',
    parameters: {
      query: { type: 'string', description: '关键词：能力、图表类型或业务名，如 geo3d / 南宁 / 3D 地图。' },
      tags: { type: 'string', description: '逗号分隔的能力标签，如 geo3d,3d-map,echarts-gl。' },
      limit: { type: 'number', description: '最大条数，默认 10，最多 20。' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { query?: string; tags?: string; limit?: number }) => {
      const tags = args.tags === undefined ? undefined : args.tags.split(',').map((tag) => tag.trim()).filter((tag) => tag !== '')
      const items = await api.searchComponents({ q: args.query, tags, limit: args.limit })
      return toolJson({
        ok: true,
        total: items.length,
        items: items.map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description ?? null,
          tags: item.tags ?? [],
          capabilities: item.capabilities ?? [],
          requires: item.requires ?? [],
          version: item.currentVersion ?? 1,
          snippet: item.snippet ?? '',
        })),
      })
    },
  })), 'artifact-app: component search tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'component_read',
    description:
      '读取一个组件参考实现的完整 HTML（内联 vendor 库已省略，依赖见 requires）与元数据。'
      + '改造模板已有组件时，优先在模板实现上改，不要整段替换。',
    parameters: {
      id: { type: 'string', required: true, description: 'component_search 返回的组件 id，如 nanning-geo3d。' },
      part: { type: 'string', description: "meta | html | all（默认 all）。" },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { id: string; part?: string }) => {
      const [meta, body] = await Promise.all([api.getTemplate(args.id), api.getTemplateHtml(args.id)])
      const contract = componentMeta(meta.contract)
      const part = args.part === 'meta' || args.part === 'html' ? args.part : 'all'
      return toolJson({
        ok: true,
        id: meta.id,
        name: meta.name,
        description: meta.description ?? null,
        catalog: meta.catalog ?? null,
        tags: contract.tags,
        capabilities: contract.capabilities,
        requires: contract.requires,
        version: meta.currentVersion ?? body.version ?? 1,
        note: '若是改造模板已有组件，优先在模板实现上改，不要整段替换；内联 vendor 库已省略（见 requires）。',
        html: part === 'meta' ? null : stripVendorBundles(body.html),
      })
    },
  })), 'artifact-app: component read tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'cockpit_list',
    description: 'List cockpit apps the current user can see, newest first. Use it to find an existing cockpit before publishing a new one.',
    parameters: {
      query: { type: 'string', description: 'Case-insensitive name/description filter.' },
      catalog: { type: 'string', description: 'Catalog (folder) filter.' },
      status: { type: 'string', description: 'DRAFT or PUBLISHED.' },
      limit: { type: 'number', description: 'Maximum rows, default 20, max 50.' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { query?: string; catalog?: string; status?: string; limit?: number }) => {
      const pageSize = Math.max(1, Math.min(50, Math.trunc(args.limit ?? 20)))
      const page = await api.listApps({ q: args.query, catalog: args.catalog, status: args.status, page: 1, pageSize })
      return toolJson({ ok: true, total: page.total, items: page.items.map(appSummary) })
    },
  })), 'artifact-app: cockpit list tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'cockpit_get',
    description: 'Read one cockpit by id: metadata, grants visibility, and optionally its published HTML.',
    parameters: {
      cockpit_id: { type: 'string', required: true },
      include_html: { type: 'boolean', description: 'Include the HTML the viewer would render.' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { cockpit_id: string; include_html?: boolean }) => {
      const app = await api.getApp(args.cockpit_id)
      const answer: Record<string, unknown> = { ok: true, cockpit: appSummary(app) }
      if (args.include_html === true) {
        const body = await api.getAppHtml(app.id)
        answer.html = body.html
        answer.version = body.version
      }
      return toolJson(answer)
    },
  })), 'artifact-app: cockpit get tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'cockpit_publish',
    description: 'Publish a cockpit from a workspace HTML file. Without artifact_id it creates and publishes a new cockpit; with artifact_id it publishes a new version. Validates the artifactApp markers and size first. Call only after the user explicitly confirms publishing.',
    parameters: {
      html_path: { type: 'string', required: true, description: 'Workspace path, e.g. /workspace/artifact-apps/sales.html or artifact-apps/sales.html.' },
      artifact_id: { type: 'string', description: 'Existing cockpit id; omit to create a new one.' },
      name: { type: 'string', description: 'Cockpit name; defaults to the existing name or the file name.' },
      description: { type: 'string' },
      catalog: { type: 'string' },
      template_id: { type: 'string' },
      template_version: { type: 'string' },
      refresh_interval_seconds: { type: 'number', description: 'Polling interval for the runtime, 5..86400.' },
      keep_connection: { type: 'boolean', description: 'Keep the viewer connected instead of timing out.' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: {
      html_path: string
      artifact_id?: string
      name?: string
      description?: string
      catalog?: string
      template_id?: string
      template_version?: string
      refresh_interval_seconds?: number
      keep_connection?: boolean
    }) => {
      const html = await readCockpitHtml(config, args.html_path)
      const published = await api.publish({
        ...(args.artifact_id === undefined ? {} : { artifactId: args.artifact_id }),
        ...(args.name === undefined ? {} : { name: args.name }),
        ...(args.description === undefined ? {} : { description: args.description }),
        ...(args.catalog === undefined ? {} : { catalog: args.catalog }),
        ...(args.template_id === undefined ? {} : { templateId: args.template_id }),
        ...(args.template_version === undefined ? {} : { templateVersion: args.template_version }),
        html,
      })
      const metadata: Record<string, unknown> = {}
      if (args.refresh_interval_seconds !== undefined) metadata.refreshIntervalSeconds = Math.max(5, Math.min(86_400, Math.trunc(args.refresh_interval_seconds)))
      if (args.keep_connection !== undefined) metadata.keepConnection = args.keep_connection
      if (Object.keys(metadata).length > 0) {
        await api.patchApp(published.id, metadata as { refreshIntervalSeconds?: number; keepConnection?: boolean })
      }
      const app = await api.getApp(published.id)
      hub.broadcastUpdated({ cockpitId: published.id, nonce: randomUUID() })
      return toolJson({
        ok: true,
        id: published.id,
        version: published.version,
        publishedVersion: published.publishedVersion,
        created: published.created,
        name: app.name,
        refreshIntervalSeconds: args.refresh_interval_seconds ?? app.refreshIntervalSeconds ?? null,
        keepConnection: args.keep_connection ?? app.keepConnection ?? false,
      })
    },
  })), 'artifact-app: cockpit publish tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'cockpit_open',
    description: 'Open a cockpit viewer in the right sidebar. Navigation only: it grants nothing and changes no data.',
    parameters: {
      cockpit_id: { type: 'string', required: true },
      mode: { type: 'string', description: 'focus (default) or detail.' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { cockpit_id: string; mode?: string }) => {
      const app = await api.getApp(args.cockpit_id)
      const mode = args.mode === 'detail' ? 'detail' : 'focus'
      const event = hub.broadcastOpen({ cockpitId: app.id, cockpitName: app.name, mode, nonce: randomUUID() })
      return toolJson({ ok: true, opened: true, subscribers: hub.size(), requestId: event.requestId, cockpitId: app.id })
    },
  })), 'artifact-app: cockpit open tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'cockpit_update',
    description: 'Update cockpit metadata only (name, description, catalog, refresh interval, keep-connection). Never touches HTML; publish a file for content changes.',
    parameters: {
      cockpit_id: { type: 'string', required: true },
      name: { type: 'string' },
      description: { type: 'string' },
      catalog: { type: 'string' },
      refresh_interval_seconds: { type: 'number' },
      keep_connection: { type: 'boolean' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: {
      cockpit_id: string
      name?: string
      description?: string
      catalog?: string
      refresh_interval_seconds?: number
      keep_connection?: boolean
    }) => {
      const patch: Record<string, unknown> = {}
      if (args.name !== undefined) patch.name = args.name
      if (args.description !== undefined) patch.description = args.description
      if (args.catalog !== undefined) patch.catalog = args.catalog
      if (args.refresh_interval_seconds !== undefined) patch.refreshIntervalSeconds = Math.max(5, Math.min(86_400, Math.trunc(args.refresh_interval_seconds)))
      if (args.keep_connection !== undefined) patch.keepConnection = args.keep_connection
      if (Object.keys(patch).length === 0) throw new Error('cockpit_update 至少需要一个要修改的字段')
      await api.patchApp(args.cockpit_id, patch)
      hub.broadcastUpdated({ cockpitId: args.cockpit_id, nonce: randomUUID() })
      return toolJson({ ok: true, cockpit: appSummary(await api.getApp(args.cockpit_id)) })
    },
  })), 'artifact-app: cockpit update tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'cockpit_delete',
    description: 'Soft-delete one cockpit after explicit user approval. Deletion is reversible only by an administrator.',
    parameters: {
      cockpit_id: { type: 'string', required: true },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { cockpit_id: string }, exec: ToolRunContext) => {
      if (exec.agent === undefined) throw new Error('cockpit_delete requires an initiating agent')
      const app = await api.getApp(args.cockpit_id)
      const outcome = await ctx.approval.request({
        agent: exec.agent,
        toolName: 'cockpit_delete',
        callId: exec.callId,
        signal: exec.signal,
        reason: '删除驾驶舱「' + app.name + '」（' + app.id + '）',
      })
      if (outcome !== 'allowed-once') throw new Error('删除未获批准：' + outcome)
      await api.deleteApp(app.id)
      return toolJson({ ok: true, deleted: app.id, name: app.name })
    },
  })), 'artifact-app: cockpit delete tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'cockpit_grant',
    description: 'Replace one cockpit\'s grants. Only call when the user names the principals and their access; never share automatically.',
    parameters: {
      cockpit_id: { type: 'string', required: true },
      grants: {
        type: 'array',
        required: true,
        description: 'Full desired grant list; it replaces the current grants.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            principal_type: { type: 'string', enum: ['USER', 'ROLE', 'DEPARTMENT'], required: true },
            principal_id: { type: 'string', required: true },
            action: { type: 'string', enum: ['READ', 'MANAGE'], required: true },
          },
        },
      },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { cockpit_id: string; grants: Array<{ principal_type: string; principal_id: string; action: string }> }) => {
      const grants: GrantInput[] = args.grants.map((grant) => {
        const principalType = grant.principal_type.toUpperCase()
        const action = grant.action.toUpperCase()
        if (principalType !== 'USER' && principalType !== 'ROLE' && principalType !== 'DEPARTMENT') {
          throw new Error('principal_type 必须是 USER / ROLE / DEPARTMENT')
        }
        if (action !== 'READ' && action !== 'MANAGE') throw new Error('action 必须是 READ / MANAGE')
        return { principalType, principalId: grant.principal_id, action }
      })
      const result = await api.putGrants(args.cockpit_id, grants)
      // The backend answers a grant replacement with { success, count }, not the owner/grant list
      // a read returns; copying absent fields would leave undefined values the Host tool-output
      // snapshot rejects. Report the real count and normalize the answer to lossless JSON.
      return toolJson(losslessJson({ ok: true, count: result.count }))
    },
  })), 'artifact-app: cockpit grant tool')

  // External cockpit registry (M1). These tools only accept a registry id or search
  // terms; arbitrary URLs never reach DataOps, and login/cookies are M2.

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'external_cockpit_search',
    description:
      'Search the external cockpit registry by name/description/tag. Returns display metadata and a registry id only; '
      + 'it never accepts a URL and never returns credentials, cookies or launch tickets. Call external_cockpit_get '
      + 'or external_cockpit_link with the returned id before opening anything.',
    parameters: {
      query: { type: 'string', description: 'Name/description/tag keyword. Not a URL.' },
      tag: { type: 'string', description: 'One business tag, e.g. crm.' },
      limit: { type: 'number', description: 'Maximum rows, default 20, max 50.' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { query?: string; tag?: string; limit?: number }) => {
      const requested = Number.isFinite(args.limit) ? Math.trunc(args.limit as number) : 20
      const pageSize = Math.max(1, Math.min(50, requested))
      const page = await api.searchExternalCockpits({
        search: args.query,
        tag: args.tag,
        page: 1,
        pageSize,
      })
      return toolJson({
        ok: true,
        total: page.total,
        page: page.page,
        pageSize: page.pageSize,
        items: page.items,
      })
    },
  })), 'artifact-app: external cockpit search tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'external_cockpit_get',
    description:
      'Read one external cockpit from the registry by id. Returns display metadata and the target HTTPS URL only. '
      + 'The id must come from external_cockpit_search; arbitrary URLs are rejected. Secrets, cookies, login recipes '
      + 'and launch tickets are never returned.',
    parameters: {
      id: { type: 'string', required: true, description: 'Registry id from external_cockpit_search. Never a URL.' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { id: string }) => {
      const id = assertExternalCockpitId(args.id)
      return toolJson({ ok: true, cockpit: await api.getExternalCockpit(id) })
    },
  })), 'artifact-app: external cockpit get tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'external_cockpit_link',
    description:
      'Get a stable HTTPS link for one registered external cockpit by id, for opening in a new browser window. '
      + 'Accepts only a registry id, never a URL. M1 returns the stable link; login, credential selection and the '
      + 'Playwright viewer are M2 and are not performed by this tool.',
    parameters: {
      id: { type: 'string', required: true, description: 'Registry id from external_cockpit_search. Never a URL.' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: { id: string }) => {
      const id = assertExternalCockpitId(args.id)
      const link = await api.linkExternalCockpit(id)
      return toolJson({
        ok: true,
        id: link.id,
        url: link.url,
        expiresAt: link.expiresAt,
        mode: link.mode,
        note: 'M1 稳定链接：请在新窗口打开。M2 才提供凭据选择与 Playwright 登录查看。',
      })
    },
  })), 'artifact-app: external cockpit link tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'cockpit_share',
    description:
      'Manage external share links for one published cockpit: create/list/update/revoke. '
      + 'A share link opens a read-only viewer behind Wanxiang sign-in; its signed token grants temporary READ '
      + 'to signed-in accounts without a permanent grant, bounded by expiry, use count and revocation. '
      + 'Only call when the user explicitly asks to share a cockpit or manage its share links; never share automatically.',
    parameters: {
      cockpit_id: { type: 'string', required: true },
      action: { type: 'string', enum: ['create', 'list', 'update', 'revoke'], required: true },
      share_id: { type: 'string', description: 'Share id; required for update/revoke.' },
      expires_in_seconds: { type: 'number', description: 'create: omit for no expiry. update: omit to keep, 0 for no expiry. Max 366 days.' },
      max_uses: { type: 'number', description: 'create: omit for unlimited opens. update: omit to keep, 0 for unlimited.' },
      label: { type: 'string', description: 'Optional note shown in share management.' },
    },
    output: { schema: open, render: textOutput },
    execute: async (args: {
      cockpit_id: string
      action: string
      share_id?: string
      expires_in_seconds?: number
      max_uses?: number
      label?: string
    }) => {
      const { store } = deps
      const app = await api.getApp(args.cockpit_id)
      if (app.canManage !== true) throw new Error('仅所有者或持有 MANAGE 授权的账号可以管理分享')
      const actor = async (): Promise<string | null> => {
        try { return (await api.me()).user?.id ?? null } catch { return null }
      }
      const urlFor = (token: string): { url: string | null; path: string } => {
        const path = SHARE_VIEW_PATH + '/' + token
        const base = config.webBaseUrl.trim().replace(/\/+$/u, '')
        return { url: base === '' ? null : base + path, path }
      }
      const view = async (record: ShareRecord): Promise<Record<string, ToolJson>> => {
        const token = record.revokedAt !== null ? null : await store.sign(record)
        return toolJson({
          id: record.id,
          cockpitId: record.cockpitId,
          label: record.label,
          status: shareStatus(record),
          createdAt: record.createdAt,
          expiresAt: record.expiresAt,
          maxUses: record.maxUses,
          usedCount: record.usedCount,
          revokedAt: record.revokedAt,
          ...(token === null ? { url: null, path: null } : urlFor(token)),
        })
      }
      const readPositive = (value: number | undefined, field: string, max: number): number | undefined => {
        if (value === undefined) return undefined
        if (!Number.isInteger(value) || value <= 0 || value > max) throw new Error(field + ' 必须是 1..' + String(max) + ' 的整数')
        return value
      }
      const ownedRecord = async (): Promise<ShareRecord> => {
        if (args.share_id === undefined || args.share_id.trim() === '') throw new Error('update/revoke 需要 share_id')
        const record = await store.get(args.share_id.trim())
        if (record === undefined) throw new Error('分享不存在：' + args.share_id)
        if (record.cockpitId !== app.id) throw new Error('该分享不属于驾驶舱 ' + app.id)
        return record
      }

      if (args.action === 'create') {
        if (app.status !== 'PUBLISHED' || app.publishedVersion <= 0) throw new Error('仅已发布的驾驶舱可以生成外链分享')
        const seconds = readPositive(args.expires_in_seconds, 'expires_in_seconds', 366 * 24 * 60 * 60)
        const maxUses = readPositive(args.max_uses, 'max_uses', 1_000_000)
        const record = await store.create({
          cockpitId: app.id,
          cockpitName: app.name,
          createdBy: await actor() ?? 'unknown',
          expiresAt: seconds === undefined ? null : Date.now() + seconds * 1000,
          maxUses: maxUses ?? null,
          label: (args.label ?? '').trim().slice(0, 200),
        })
        const token = await store.sign(record)
        await store.audit({ event: 'create', shareId: record.id, cockpitId: app.id, actor: record.createdBy, detail: '生成外链（工具）' })
        const address = urlFor(token)
        return toolJson({
          ok: true,
          share: await view(record),
          token,
          ...address,
          hint: address.url === null
            ? '未配置 webBaseUrl：把 path 拼到万相门户 origin 后分发；打开需登录万相账号。'
            : '把 url 发给接收者；打开需登录万相账号，只读查看。',
        })
      }
      if (args.action === 'list') {
        const records = await store.list(app.id)
        const items = []
        for (const record of records) items.push(await view(record))
        return toolJson({ ok: true, total: items.length, items, audit: await store.auditTail(app.id, 10) })
      }
      if (args.action === 'update') {
        const record = await ownedRecord()
        const patch: { expiresAt?: number | null; maxUses?: number | null; label?: string } = {}
        if (args.expires_in_seconds !== undefined) {
          patch.expiresAt = args.expires_in_seconds === 0 ? null : Date.now() + readPositive(args.expires_in_seconds, 'expires_in_seconds', 366 * 24 * 60 * 60)! * 1000
        }
        if (args.max_uses !== undefined) patch.maxUses = args.max_uses === 0 ? null : readPositive(args.max_uses, 'max_uses', 1_000_000)!
        if (args.label !== undefined) patch.label = args.label.trim().slice(0, 200)
        if (Object.keys(patch).length === 0) throw new Error('update 至少需要一个要修改的字段')
        const updated = await store.update(record.id, patch)
        await store.audit({ event: 'update', shareId: record.id, cockpitId: app.id, actor: await actor(), detail: '修改有效期/次数/备注（工具）' })
        return toolJson({ ok: true, share: updated === undefined ? null : await view(updated) })
      }
      if (args.action === 'revoke') {
        const record = await ownedRecord()
        await store.revoke(record.id)
        await store.audit({ event: 'revoke', shareId: record.id, cockpitId: app.id, actor: await actor(), detail: '吊销外链（工具）' })
        return toolJson({ ok: true, revoked: record.id })
      }
      throw new Error('action 必须是 create/list/update/revoke')
    },
  })), 'artifact-app: cockpit share tool')
}
