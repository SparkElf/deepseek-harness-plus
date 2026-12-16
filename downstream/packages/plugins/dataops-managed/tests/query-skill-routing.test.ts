/**
 * Routing stability and selection exclusion for the query skill.
 *
 * The catalog description is the only routing text the model sees before it loads the
 * skill, and it lives in three carriers: the provider constant, the SKILL.md frontmatter
 * and the i18n restatement. These cases pin the carriers together, pin the user
 * vocabulary and the two-sided analysis boundary, and run the exclusion script's
 * negative controls so old/tmp candidates cannot reach the selection list or the SQL.
 */

import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { apply } from '../src/index.ts'
import type { Config } from '../src/index.ts'
import { excludeTables } from '../skills/dataops-query/scripts/table-exclusion.mjs'

const SKILL_DIR = fileURLToPath(new URL('../skills/dataops-query/', import.meta.url))
const SKILL_FILE = `${SKILL_DIR}SKILL.md`

/** The smallest config the plugin accepts (same shape as activation.test.ts). */
const CONFIG = {
  baseUrl: 'http://dataops.test:3101',
  authMode: 'managed',
  serverName: 'dataops',
  credentialRef: 'DATAOPS_ACCESS_TOKEN',
  toolCallTimeoutMs: 300_000,
  distributedSettingsNamespaces: [],
} as unknown as Config

/** A Host double that records skill providers; the MCP connect always fails. */
function catalogContext() {
  const registered: Array<{ name: string; list: () => Promise<Record<string, unknown>[]> }> = []
  const context = {
    credentials: { resolve: vi.fn(async () => ({ value: 'stale-jwt' })) },
    webServer: { register: () => () => undefined },
    effect: (factory: () => unknown) => { factory(); return () => undefined },
    on: () => undefined,
    plugin: () => ({ uid: 1, await: async () => { throw new Error('MCP connect refused the stored JWT') }, dispose: async () => undefined }),
    logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
    settings: { describe: () => [], update: async () => undefined },
    skills: { list: () => [], registerProvider: (create: () => unknown) => { registered.push(create() as { name: string; list: () => Promise<Record<string, unknown>[]> }); return () => undefined } },
    tools: { register: () => undefined },
  }
  return { context, registered }
}

/** Activate with a refused MCP connect and return the query skill's catalog candidate. */
async function queryCandidate(): Promise<Record<string, unknown>> {
  const { context, registered } = catalogContext()
  await apply(context as never, CONFIG)
  const provider = registered.find(item => item.name === 'dataops-query')
  expect(provider).toBeDefined()
  const [candidate] = await provider!.list()
  return candidate!
}

/** The frontmatter scalar for one key (the carriers write it on a single line). */
function frontmatterValue(text: string, key: string): string {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(text)?.[1] ?? ''
  return new RegExp(`^${key}:\\s*(.+?)\\s*$`, 'mu').exec(block)?.[1] ?? ''
}

describe('query skill routing carriers', () => {
  it('keeps catalog description, frontmatter and i18n identical', async () => {
    const candidate = await queryCandidate()
    const text = await readFile(SKILL_FILE, 'utf8')
    const i18n = JSON.parse(await readFile(`${SKILL_DIR}i18n/zh.json`, 'utf8')) as { description?: unknown }
    const description = String(candidate.description)
    expect(frontmatterValue(text, 'description')).toBe(description)
    expect(i18n.description).toBe(description)
    expect(frontmatterValue(text, 'summary')).toBe(String(candidate.summary))
  })

  it('serves relative resources from the skill directory', async () => {
    const candidate = await queryCandidate()
    expect(candidate.resourceBase).toEqual({ kind: 'directory', path: SKILL_DIR })
  })

  it('covers the user vocabulary in the routing description', async () => {
    const candidate = await queryCandidate()
    for (const word of ['问数', '取数', '查数', '查数据', '拉表', '出报表', '要报表', '统计', '有多少', '查一下', '平台数据', 'SQL 取数']) {
      expect(String(candidate.description)).toContain(word)
    }
  })

  it('states both sides of the analysis boundary', async () => {
    const candidate = await queryCandidate()
    expect(String(candidate.description)).toContain('仅用本技能')
    expect(String(candidate.description)).toContain('data-insight-analysis')
    expect(String(candidate.description)).toContain('取数执行层')
  })
})

describe('table exclusion negative controls', () => {
  it('removes old/tmp candidates and keeps business tables', () => {
    const kept = ['dwd_order', 'dim_region', 'fact_oil_sales_contract', 'equipment_order', 'bold_orders', 'temperature_reading']
    const excluded = [
      'dwd_order_old', 'dwd_order_tmp', 'dwd_order_bak', 'dwd_order_temp',
      'dwd_order_old_20261101', 'dwd_order_tmp_01',
      'tmp_sales', 'old_sales', 'temp_sales', 'bak_sales',
      '_bak_workflows_20261101', '__dataops_bak_dim_customer_20261101',
      '#tmp_orders', '##global_tmp', 'mcp_result_20261208_0a61c1b9e873', 'tmp',
    ]
    const result = excludeTables([...kept, ...excluded])
    expect(result.kept.map(row => row.name)).toEqual(kept)
    expect(result.excludedCount).toBe(excluded.length)
    expect(result.excluded.map(row => row.name).sort()).toEqual([...excluded].sort())
    for (const row of result.excluded) expect(row.reason).toBeTruthy()
  })

  it('excludes system schemas, temp schemas and platform-internal databases', () => {
    const result = excludeTables([
      { name: 'tables', schema: 'information_schema' },
      { name: 'pg_class', schema: 'pg_catalog' },
      { name: 't', schema: 'pg_temp_3' },
      { name: 'user', schema: 'mysql' },
      { name: 'x', schema: '__internal_schema' },
      { name: 'mcp_result_20261209_358e062cef5b', schema: 'dataops_agent_staging' },
      { name: 'audit_log', schema: 'dataops_audit' },
      'information_schema.tables',
      { name: 'dwd_order', schema: 'wanxiang_demo' },
    ])
    expect(result.excludedCount).toBe(8)
    expect(result.kept).toEqual([{ name: 'dwd_order', schema: 'wanxiang_demo' }])
  })
})

describe('exclusion hard rule and admin reminder contract', () => {
  it('pins the exclusion hard rule in the skill entry', async () => {
    const skill = await readFile(SKILL_FILE, 'utf8')
    for (const marker of ['规则 0', '两处生效', '披露被排除表数', 'scripts/table-exclusion.mjs', 'information_schema', '__dataops_bak_', 'mcp_result_']) {
      expect(skill).toContain(marker)
    }
  })

  it('pins the admin branch, the approval gate and the non-admin silence', async () => {
    const skill = await readFile(SKILL_FILE, 'utf8')
    const reference = await readFile(`${SKILL_DIR}references/table-exclusion.md`, 'utf8')
    for (const marker of ['管理员提醒', '是否要把这些被排除', 'AI 不可见', '未批准', '非管理员', '判定不了按非管理员']) {
      expect(skill).toContain(marker)
    }
    for (const marker of ['roleCodes', 'primaryRole', 'isAdmin', 'search_resources', 'preview', 'govern_metadata', 'confirmed=true', '回读', '不提醒变更']) {
      expect(reference).toContain(marker)
    }
  })

  it('ships the exclusion script and reference in the publish whitelist', async () => {
    const pkg = JSON.parse(await readFile(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as { files: string[] }
    expect(pkg.files).toContain('skills/dataops-query/scripts/*.mjs')
    expect(pkg.files).toContain('skills/**/references/**/*.md')
    expect(existsSync(`${SKILL_DIR}scripts/table-exclusion.mjs`)).toBe(true)
    expect(existsSync(`${SKILL_DIR}references/table-exclusion.md`)).toBe(true)
  })
})
