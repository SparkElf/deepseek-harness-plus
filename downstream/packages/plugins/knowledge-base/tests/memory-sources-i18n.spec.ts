/**
 * Sources i18n + 证据可读化（task=sources-i18n）。
 *
 * 覆盖：
 * - Sources 标签跟随 locale（zh/en 词典，兜底 历史会话↔History）；
 * - 证据剥离 raw session-id/seq 前缀、逐条成 bullet；raw 指针只存 SQLite entry_json；
 * - supersedes 显示可读标题（权威可解析）/短 id，绝不上长 uuid；
 * - 迁移把已迁移文件的 Sources 刷新为新格式（幂等、可回滚、正文不动）；
 * - 零 frontmatter / SQLite 权威 / P0/P1 契约不破坏。
 */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MemoryStore,
  MEMORY_SOURCES_MARKER,
  memoryEntryRelPath,
} from '../src/memoryStore.ts'
import { SqliteMemoryMetaStore } from '../src/memoryMetaStore.ts'
import { indexPathFor } from '../src/ftsIndex.ts'
import { serializeMemoryEntry, type AnyMemoryEntry } from '../src/memoryTypes.ts'
import {
  MEMORY_SOURCES_COPY,
  humanizeMemoryEvidence,
  memoryEntrySourceLabel,
  memorySourcesLines,
  memorySourcesLocale,
  shortMemoryId,
} from '../src/memoryDisplay.ts'

const roots: string[] = []
const NOW = new Date('2026-12-03T10:00:00+08:00')
afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true })
})

async function fixture(locale?: 'zh' | 'en') {
  const root = await mkdtemp(join(tmpdir(), 'kb-mem-sources-'))
  roots.push(root)
  const actual = join(root, 'actual')
  const memoryRoot = join(actual, 'personal/u1/个人记忆图谱')
  await mkdir(memoryRoot, { recursive: true })
  const indexPath = indexPathFor(join(root, 'index'))
  const seam = new SqliteMemoryMetaStore({ indexPath, ownerId: 'u1', actualRoot: actual, memoryRoot })
  const store = new MemoryStore(memoryRoot, { meta: seam, now: () => NOW, ...(locale === undefined ? {} : { locale }) })
  return { root, actual, indexPath, memoryRoot, seam, store }
}

const read = (path: string): Promise<string> => readFile(path, 'utf8')

const RAW_EVIDENCE = [
  '934c76da USER seq4975：就不该叫红线应该叫规则 rules',
  'seq5014：是否强制注入不看权威看 rules 在 agents.md 是否稳定触发',
]

describe('Sources i18n：标签跟随 locale', () => {
  it('默认 zh：来源/时间/证据/替代，兜底 历史会话', async () => {
    const { store, memoryRoot } = await fixture()
    const written = await store.upsertFact({
      type: 'fact', factKind: 'decision', key: '规则命名', statement: '叫 rules 不叫红线',
      sourceTime: '2026-12-02T20:10:00+08:00', evidence: RAW_EVIDENCE,
    })
    const text = await read(join(memoryRoot, memoryEntryRelPath('fact', written.id)))
    expect(text).toContain('## Sources')
    expect(text).toContain('- 来源：历史会话')
    expect(text).toContain('- 时间：2026-12-02T20:10:00+08:00')
    expect(text).toContain('- 证据：')
    expect(text).not.toContain('Source:')
  })

  it('locale=en：Source/Time/Evidence/Supersedes，兜底 History', async () => {
    const { store, memoryRoot } = await fixture('en')
    const written = await store.upsertPreference({
      type: 'preference', topic: '输出风格', value: '结论先行',
      sourceLabel: '记忆插件个人化开发', evidence: RAW_EVIDENCE,
    })
    const text = await read(join(memoryRoot, memoryEntryRelPath('preference', written.id)))
    expect(text).toContain('- Source: 记忆插件个人化开发')
    expect(text).toContain('- Time: ')
    expect(text).toContain('- Evidence:')
    expect(text).not.toContain('来源：')
    expect(text).not.toContain('证据：')

    const fallback = await store.upsertPreference({ type: 'preference', topic: '日期格式', value: 'YYYY-MM-DD' })
    const fallbackText = await read(join(memoryRoot, memoryEntryRelPath('preference', fallback.id)))
    expect(fallbackText).toContain('- Source: History')
  })

  it('locale 归一：zh-CN→zh、en-US→en、未知/缺省→zh', () => {
    expect(memorySourcesLocale('zh-CN')).toBe('zh')
    expect(memorySourcesLocale('en-US')).toBe('en')
    expect(memorySourcesLocale('EN')).toBe('en')
    expect(memorySourcesLocale('fr')).toBe('zh')
    expect(memorySourcesLocale(undefined)).toBe('zh')
  })

  it('词典两语言键集一致', () => {
    expect(Object.keys(MEMORY_SOURCES_COPY.zh).sort()).toEqual(Object.keys(MEMORY_SOURCES_COPY.en).sort())
  })

  it('列表行 sourceLabel 兜底与 Sources 同词典（历史会话 ↔ History）', () => {
    const entry: AnyMemoryEntry = {
      type: 'fact', id: 'mem-ffffffff-1111-2222-3333-444444444444', privacy: 'private',
      createdAt: '2026-11-12T02:00:00.000Z', factKind: 'decision', key: 'K', statement: 'V',
    }
    expect(memoryEntrySourceLabel(entry)).toBe('历史会话')
    expect(memoryEntrySourceLabel(entry, 'zh')).toBe(MEMORY_SOURCES_COPY.zh.fallback)
    expect(memoryEntrySourceLabel(entry, 'en')).toBe(MEMORY_SOURCES_COPY.en.fallback)
    expect(memoryEntrySourceLabel(entry, 'en')).toBe('History')
    // 记录在案的来源快照是数据不是文案：任何语言下都原样保留。
    expect(memoryEntrySourceLabel({ ...entry, sourceLabel: '驾驶舱下钻' }, 'en')).toBe('驾驶舱下钻')
    expect(memoryEntrySourceLabel({ ...entry, scenario: '导出场景' }, 'en')).toBe('导出场景')
  })
})

describe('证据可读化：剥离 raw 指针，逐条 bullet，raw 只存 SQLite', () => {
  it('humanizeMemoryEvidence 覆盖生产可见的指针形态', () => {
    const cases: Array<[string, string]> = [
      ['934c76da seq3725 USER：加个快速配置按钮', '加个快速配置按钮'],
      ['f35395fc USER seq1216：让个人版和团队版都默认启用', '让个人版和团队版都默认启用'],
      ['934c76da USER seq4975：就不该叫红线应该叫规则 rules', '就不该叫红线应该叫规则 rules'],
      ['seq3314：用原生小 title 就可以了', '用原生小 title 就可以了'],
      ['ASST seq2261 连接器入口在插件页 tab', '连接器入口在插件页 tab'],
      ['ASST seq7319 新 provider 先试 anysearch', '新 provider 先试 anysearch'],
      ['seq3909 tool-result：仓库 visibility:PRIVATE', '仓库 visibility:PRIVATE'],
      ['session-acec1089 seq 21 tool/result: {ok:true}', '{ok:true}'],
      ['session-acec1089 seq 24: 守护会话是懒解析的', '守护会话是懒解析的'],
      ['seq43725/43726：老子不急着恢复正常', '老子不急着恢复正常'],
      ['USER seq3925：重复申请只是 UI 上提示', '重复申请只是 UI 上提示'],
      ['seq3380/3427 edit：复用按标题匹配', '复用按标题匹配'],
      ['seq4774 Fork delta audit clean', 'Fork delta audit clean'],
      ['8a5f63ff seq168：java.net.http.HttpClient 需 11+', 'java.net.http.HttpClient 需 11+'],
      // 无指针前缀的人读内容原样保留。
      ['/workspace/city_customer_sales.csv（15 城 sales_amount_2026）', '/workspace/city_customer_sales.csv（15 城 sales_amount_2026）'],
      ['commander Legal 55,235 条中 hasContentWarning=0 全部', 'commander Legal 55,235 条中 hasContentWarning=0 全部'],
      ['AGENTS.md digest 17067e99 新增 §2.1', 'AGENTS.md digest 17067e99 新增 §2.1'],
      ['17067e99 新增 §2.1（commit hash 开头不是指针）', '17067e99 新增 §2.1（commit hash 开头不是指针）'],
      // 纯指针无人读引文：剥完为空，调用方跳过。
      ['session-acec1089 seq 5', ''],
    ]
    for (const [input, expected] of cases) {
      expect(humanizeMemoryEvidence(input), input).toBe(expected)
    }
  })

  it('写入面：md 只有人读引文 bullet；SQLite entry_json 保留 raw 指针', async () => {
    const { store, memoryRoot, indexPath } = await fixture()
    const written = await store.upsertFact({
      type: 'fact', factKind: 'decision', key: '规则命名', statement: '叫 rules',
      evidence: RAW_EVIDENCE,
    })
    const text = await read(join(memoryRoot, memoryEntryRelPath('fact', written.id)))
    expect(text).toContain('- 证据：\n  - 就不该叫红线应该叫规则 rules\n  - 是否强制注入不看权威看 rules 在 agents.md 是否稳定触发')
    expect(text).not.toContain('934c76da')
    expect(text).not.toContain('seq4975')
    expect(text).not.toContain('seq5014')
    expect(text).not.toContain('USER')
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const row = db.prepare('SELECT entry_json FROM kb_memory_meta WHERE entry_id = ?').get(written.id) as { entry_json: string }
      expect(JSON.parse(row.entry_json).evidence).toEqual(RAW_EVIDENCE)
    } finally {
      db.close()
    }
  })

  it('纯指针证据不上人读面（无证据行），raw 仍在 SQLite', async () => {
    const { store, memoryRoot, indexPath } = await fixture()
    const written = await store.upsertFact({
      type: 'fact', factKind: 'clarification', key: 'K', statement: 'V',
      evidence: ['session-acec1089 seq 5'],
    })
    const text = await read(join(memoryRoot, memoryEntryRelPath('fact', written.id)))
    expect(text).not.toContain('- 证据：')
    expect(text).not.toContain('session-acec1089')
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const row = db.prepare('SELECT entry_json FROM kb_memory_meta WHERE entry_id = ?').get(written.id) as { entry_json: string }
      expect(JSON.parse(row.entry_json).evidence).toEqual(['session-acec1089 seq 5'])
    } finally {
      db.close()
    }
  })
})

describe('supersedes 可读化：标题/短 id，不上长 uuid', () => {
  it('权威（日文档）可解析时显示被替代条目的标题', async () => {
    const { store, memoryRoot } = await fixture()
    const oldId = 'mem-aaaaaaaa-1111-2222-3333-444444444444'
    await store.appendLog({
      type: 'preference', id: oldId, topic: '输出风格', value: '旧值',
      displayTitle: '旧偏好标题', createdAt: '2026-11-12T02:00:00.000Z',
    })
    const written = await store.upsertPreference({ type: 'preference', topic: '输出风格', value: '新值', supersedes: oldId })
    const text = await read(join(memoryRoot, memoryEntryRelPath('preference', written.id)))
    expect(text).toContain('- 替代：旧偏好标题')
    expect(text).not.toContain(oldId)
  })

  it('权威查不到时回退短 id（mem- 前 8 位 hex）', async () => {
    const { store, memoryRoot } = await fixture()
    const ghost = 'mem-bbbbbbbb-1111-2222-3333-444444444444'
    const written = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K', statement: 'V', supersedes: ghost })
    const text = await read(join(memoryRoot, memoryEntryRelPath('fact', written.id)))
    expect(text).toContain('- 替代：mem-bbbbbbbb')
    expect(text).not.toContain(ghost)
    expect(shortMemoryId(ghost)).toBe('mem-bbbbbbbb')
    expect(shortMemoryId('other-id')).toBe('other-id')
  })

  it('en locale 下 supersedes 标签为 Supersedes', async () => {
    const { store, memoryRoot } = await fixture('en')
    const written = await store.upsertFact({
      type: 'fact', factKind: 'decision', key: 'K', statement: 'V',
      supersedes: 'mem-bbbbbbbb-1111-2222-3333-444444444444',
    })
    const text = await read(join(memoryRoot, memoryEntryRelPath('fact', written.id)))
    expect(text).toContain('- Supersedes: mem-bbbbbbbb')
  })
})

describe('迁移刷新已迁移文件的 Sources（幂等、可回滚、正文不动）', () => {
  const legacyEntry: AnyMemoryEntry = {
    type: 'fact', id: 'mem-cccccccc-1111-2222-3333-444444444444', privacy: 'private',
    createdAt: '2026-11-12T02:00:00.000Z', factKind: 'decision', key: '导出格式', statement: '默认 CSV',
    sourceLabel: '旧场景', sourceTime: '2026-11-12T02:00:00.000Z',
    evidence: RAW_EVIDENCE,
    supersedes: 'mem-99999999-8888-7777-6666-555555555555',
  }
  const legacyBody = '# 导出格式\n\nkey: 导出格式\nstatement: 默认 CSV'
  const legacyText = `${legacyBody}\n\n${MEMORY_SOURCES_MARKER}\n## Sources\n`
    + '- 来源：旧场景\n- 时间：2026-11-12T02:00:00.000Z\n'
    + `- 证据：${RAW_EVIDENCE.join('；')}\n`
    + '- 替代：mem-99999999-8888-7777-6666-555555555555\n'

  async function seedLegacy(memoryRoot: string, seam: SqliteMemoryMetaStore): Promise<string> {
    const relPath = memoryEntryRelPath('fact', legacyEntry.id)
    await mkdir(join(memoryRoot, 'fact'), { recursive: true })
    await seam.putEntry(legacyEntry, relPath)
    await writeFile(join(memoryRoot, relPath), legacyText, 'utf8')
    return relPath
  }

  it('旧格式 Sources（raw 证据一行流 + 长 uuid）刷新为新格式并备份', async () => {
    const { store, memoryRoot, seam } = await fixture()
    const relPath = await seedLegacy(memoryRoot, seam)
    const result = await store.migrateToPerEntry()
    expect(result.perType.fact).toBe(1)
    expect(result.backupDir).toBeTruthy()
    const text = await read(join(memoryRoot, relPath))
    // 正文保持原字节。
    expect(text.startsWith(`${legacyBody}\n\n`)).toBe(true)
    expect(text).toContain('- 来源：旧场景')
    expect(text).toContain('  - 就不该叫红线应该叫规则 rules')
    expect(text).toContain('- 替代：mem-99999999')
    expect(text).not.toContain('934c76da')
    expect(text).not.toContain('mem-99999999-8888-7777-6666-555555555555')
    // 幂等：格式已新，再次迁移不重写、不备份。
    const again = await store.migrateToPerEntry()
    expect(again.migrated).toBe(0)
    expect(again.backupDir).toBeUndefined()
    // 回滚精确还原旧格式。
    const rollback = await store.rollbackMigration(result.backupDir!)
    expect(rollback.restored).toBeGreaterThanOrEqual(1)
    expect(await read(join(memoryRoot, relPath))).toBe(legacyText)
  })

  it('设置语言切到 en 后，迁移把 zh Sources 刷新为 en', async () => {
    const { store, memoryRoot, seam } = await fixture('en')
    const relPath = await seedLegacy(memoryRoot, seam)
    const result = await store.migrateToPerEntry()
    expect(result.perType.fact).toBe(1)
    const text = await read(join(memoryRoot, relPath))
    expect(text).toContain('- Source: 旧场景')
    expect(text).toContain('- Evidence:')
    expect(text).toContain('- Supersedes: mem-99999999')
    expect(text).not.toContain('来源：')
  })

  it('兼容模式（无 seam）：per-entry frontmatter 保留，只刷新 Sources', async () => {
    const root = await mkdtemp(join(tmpdir(), 'kb-mem-sources-compat-'))
    roots.push(root)
    const store = new MemoryStore(root, { now: () => NOW })
    const entry: AnyMemoryEntry = {
      type: 'preference', id: 'mem-dddddddd-1111-2222-3333-444444444444', privacy: 'private',
      createdAt: '2026-11-12T02:00:00.000Z', topic: '输出风格', value: '结论先行',
      evidence: ['934c76da USER seq1：先给结论'],
    }
    const relPath = memoryEntryRelPath('preference', entry.id)
    await mkdir(join(root, 'preference'), { recursive: true })
    const oldText = `${serializeMemoryEntry(entry)}\n${MEMORY_SOURCES_MARKER}\n## Sources\n`
      + '- 来源：历史会话\n- 时间：2026-11-12T02:00:00.000Z\n- 证据：934c76da USER seq1：先给结论\n'
    await writeFile(join(root, relPath), oldText, 'utf8')
    const result = await store.migrateToPerEntry()
    expect(result.perType.preference).toBe(1)
    const text = await read(join(root, relPath))
    expect(text).toContain('<!-- memory:entry -->')
    // 兼容模式 frontmatter 仍是权威兜底，raw 证据保留在 frontmatter；
    // 人读面（marker 之后的 Sources）只有剥离指针的引文。
    expect(text).toContain('evidence:')
    const sources = text.slice(text.indexOf(MEMORY_SOURCES_MARKER))
    expect(sources).toContain('  - 先给结论')
    expect(sources).not.toContain('934c76da')
    expect((await store.migrateToPerEntry()).migrated).toBe(0)
  })
})

describe('投影契约：零 frontmatter / SQLite 权威 / 检索正文不回归', () => {
  it('干净 md 仍零 frontmatter 零 entry marker；Sources 在 marker 之后', async () => {
    const { store, memoryRoot } = await fixture()
    const written = await store.upsertPreference({
      type: 'preference', topic: '输出风格', value: '结论先行',
      sourceSession: 'session-x', sourceSeqs: [7], evidence: RAW_EVIDENCE,
    })
    const text = await read(join(memoryRoot, memoryEntryRelPath('preference', written.id)))
    expect(text).not.toContain('<!-- memory:entry -->')
    expect(text).not.toContain('createdAt:')
    expect(text).not.toContain('sourceSession:')
    const markerAt = text.indexOf(MEMORY_SOURCES_MARKER)
    expect(markerAt).toBeGreaterThan(0)
    expect(text.slice(markerAt)).toContain('## Sources')
    // 读取面以 SQLite 为权威，元信息无损。
    const entry = await store.getEntry(written.id)
    expect(entry).toMatchObject({ sourceSession: 'session-x', sourceSeqs: [7], evidence: RAW_EVIDENCE })
  })

  it('memorySourcesLines 不含标题/marker，zh/en 同结构', () => {
    const entry: AnyMemoryEntry = {
      type: 'fact', id: 'mem-eeeeeeee-1111-2222-3333-444444444444', privacy: 'private',
      createdAt: '2026-11-12T02:00:00.000Z', factKind: 'decision', key: 'K', statement: 'V',
      evidence: RAW_EVIDENCE, supersedes: 'mem-99999999-8888-7777-6666-555555555555',
    }
    const zh = memorySourcesLines(entry)
    const en = memorySourcesLines(entry, { locale: 'en' })
    expect(zh.length).toBe(en.length)
    expect(zh[0]).toBe('- 来源：历史会话')
    expect(en[0]).toBe('- Source: History')
    expect(zh.join('\n')).not.toContain('## Sources')
    expect(zh.join('\n')).not.toContain(MEMORY_SOURCES_MARKER)
  })
})
