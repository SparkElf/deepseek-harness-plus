/**
 * The memory page's product contract.
 *
 * The list and dialogs are rendered from an explicit snapshot, so the test can
 * assert the four-track single-line list, the settings dialog behind the gear
 * button, the confirmation copy and the two empty states without mounting a fetch
 * lifecycle. Source-shape checks cover what a server render cannot: the panel menu
 * entry, the personal-edition audit gate, and the fact that only `confirmToggle`
 * ever calls `memory.set-enabled` while only the footer save writes the numeric
 * settings.
 */
import { readFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { zh } from '../src/client/locales.ts'
import type { KnowledgeMemoryViewProps, MemoryEntryView } from '../src/client/KnowledgeMemory.tsx'

// The primitives package imports CSS at module scope; these stand-ins keep the
// renderer focused on the memory markup rather than the host component library.
vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', () => {
  // The real Button passes native attributes through; the stand-in keeps that
  // contract so a data-testid or an aria-label on a Button is assertable here too.
  const Button = (props: {
    children?: unknown
    onClick?: () => void
    disabled?: boolean
    'data-testid'?: string
    'aria-label'?: string
    title?: string
    icon?: unknown
  }) => (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      data-testid={props['data-testid']}
      aria-label={props['aria-label']}
      title={props.title}
    >
      {props.icon as never}{props.children as never}
    </button>
  )
  const Input = (props: {
    id?: string
    value?: string
    onChange?: (event: { target: { value: string } }) => void
    placeholder?: string
    className?: string
    'aria-label'?: string
    type?: string
    min?: number
    max?: number
    step?: number
    disabled?: boolean
  }) => (
    <input
      id={props.id}
      className={props.className}
      type={props.type}
      min={props.min}
      max={props.max}
      step={props.step}
      disabled={props.disabled}
      value={props.value}
      placeholder={props.placeholder}
      aria-label={props['aria-label']}
      onChange={props.onChange as never}
    />
  )
  const Switch = (props: { checked?: boolean; disabled?: boolean; onChange?: (next: boolean) => void; label?: string }) => (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked === true}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={() => { props.onChange?.(props.checked !== true) }}
    />
  )
  const Modal = (props: { open?: boolean; title?: string; children?: unknown; footer?: unknown; closeLabel?: string }) => (
    props.open === true
      ? (
        <div role="dialog" aria-label={props.title}>
          <h2>{props.title}</h2>
          <div>{props.children as never}</div>
          <div data-testid="modal-footer">{props.footer as never}</div>
        </div>
        )
      : null
  )
  return { __esModule: true, Button, Input, Switch, Modal }
})

const { KnowledgeMemoryView } = await import('../src/client/KnowledgeMemory.tsx')

const t = (key: string): string => (zh as Record<string, string>)[key] ?? key
const now = Date.now()
const iso = (daysAgo: number): string => new Date(now - daysAgo * 86_400_000).toISOString()

const entries: MemoryEntryView[] = [
  {
    id: 'm-preference',
    title: '结论先行',
    content: '回答先说结论，再展开细节。',
    type: 'preference',
    privacy: 'private',
    updatedAt: iso(2),
    source: { label: '驾驶舱下钻', at: iso(2), sessionId: 'session-dcf91e5c-secret', eventSeqs: [3, 8] },
  },
  {
    id: 'm-pitfall',
    title: '文件写入路径错误',
    content: '写入前先确认目录存在。',
    type: 'lesson',
    privacy: 'normal',
    updatedAt: iso(1),
    source: { label: '历史会话', at: iso(1), sessionId: 'session-abc-123' },
  },
  {
    id: 'm-fact',
    title: '指标口径先查上游',
    content: '口径冲突时以上游表定义为准。',
    type: 'fact',
    privacy: 'sensitive',
    updatedAt: iso(3),
    sourceRefs: [
      { label: '指标排查', at: iso(3), sessionId: 'session-def-456' },
      { label: '驾驶舱下钻', at: iso(4), sessionId: 'session-ghi-789' },
    ],
  },
  {
    id: 'm-sop',
    title: '发布前核对回滚点',
    content: '每次发布前确认回滚点和窗口。',
    type: 'sop',
    privacy: 'secret',
    updatedAt: new Date(now - 5 * 3_600_000).toISOString(),
    source: { label: '发布检查', at: iso(1) },
  },
]

function baseProps(overrides: Partial<KnowledgeMemoryViewProps> = {}): KnowledgeMemoryViewProps {
  return {
    t,
    locale: 'zh-CN',
    enabled: false,
    settingsLoading: false,
    consolidationIntervalMinutes: 60,
    intervalMin: 15,
    intervalMax: 1440,
    intervalDraft: '60',
    onIntervalDraftChange: () => undefined,
    guardianMaxSubagents: 4,
    subagentsMin: 1,
    subagentsMax: 8,
    subagentsDraft: '4',
    onSubagentsDraftChange: () => undefined,
    settingsOpen: false,
    onOpenSettings: () => undefined,
    onCloseSettings: () => undefined,
    onSaveSettings: () => undefined,
    settingsSaving: false,
    gitRemoteEnabled: false,
    gitRemoteBusy: false,
    gitRemoteSaved: false,
    onToggleGitRemote: () => undefined,
    quickConfigBusy: false,
    onQuickConfig: () => undefined,
    list: { status: 'ready', entries },
    query: '',
    typeFilter: '',
    onQueryChange: () => undefined,
    onTypeFilterChange: () => undefined,
    agents: [],
    agentId: undefined,
    onAgentChange: () => undefined,
    onToggleRequest: () => undefined,
    toggleBusy: false,
    onCancelToggle: () => undefined,
    onConfirmToggle: () => undefined,
    detailLoading: false,
    onOpenDetail: () => undefined,
    onCloseDetail: () => undefined,
    editBusy: false,
    onEditContent: () => undefined,
    onStartEdit: () => undefined,
    onCancelEdit: () => undefined,
    onSaveEdit: () => undefined,
    forgetBusy: false,
    onStartForget: () => undefined,
    onCancelForget: () => undefined,
    onConfirmForget: () => undefined,
    onRetrySettings: () => undefined,
    onRetryList: () => undefined,
    ...overrides,
  }
}

function render(overrides: Partial<KnowledgeMemoryViewProps> = {}): string {
  return renderToStaticMarkup(<KnowledgeMemoryView {...baseProps(overrides)} />)
}

/** The first list row's markup, up to the next row (or the end of the list). */
function firstRow(html: string): string {
  const start = html.indexOf('data-testid="memory-row"')
  if (start < 0) return ''
  const next = html.indexOf('data-testid="memory-row"', start + 1)
  return html.slice(start, next < 0 ? html.length : next)
}

describe('memory list', () => {
  it('renders a real table with five aligned columns including privacy', () => {
    const html = render()
    expect(html).toContain('data-testid="memory-table"')
    expect(html).toMatch(/<table[^>]*data-testid="memory-table"/)
    expect(html).toContain('<thead>')
    expect(html).toContain('<tbody>')
    const headers = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map(match => match[1])
    expect(headers).toEqual(['记忆', '来源', '更新时间', '隐私', '操作'])

    const row = firstRow(html)
    expect(row).toContain('data-testid="memory-row"')
    expect((row.match(/<td\b/g) ?? [])).toHaveLength(5)
    // Title and type chip share the first cell, inline on one line.
    expect(row).toContain('结论先行')
    expect(row).toContain('偏好')
    expect(row.indexOf('偏好')).toBeLessThan(row.indexOf('驾驶舱下钻'))
    // The source cell is the label only: no duplicated time sub-row. The update
    // instant appears exactly once, in its own column.
    expect(row).toContain('驾驶舱下钻')
    expect((row.match(/2 天前/g) ?? [])).toHaveLength(1)
    // The privacy chip is its own cell in the right-aligned group, immediately
    // before the actions cell; the actions cell carries the buttons only.
    expect(row).toContain('仅自己')
    const actions = row.slice(row.indexOf('data-testid="memory-row-actions"'))
    expect(actions).not.toContain('仅自己')
    expect(actions).toContain('查看')
    expect(actions).toContain('纠正')
    expect(actions).toContain('忘记')
  })

  it('never puts a raw session id or tool name in a row', () => {
    const html = render()
    expect(html).not.toContain('session-dcf91e5c-secret')
    expect(html).not.toContain('session-abc-123')
    expect(html).not.toContain('eventSeqs')
    expect(html).not.toContain('kb_search')
    expect(html).toContain('驾驶舱下钻')
  })

  it('renders the list-row sourceLabel shape without the sourceTime sub-row', () => {
    const html = render({
      list: {
        status: 'ready',
        entries: [{
          id: 'm-flat',
          title: '测试来源',
          type: 'preference',
          privacy: 'private',
          updatedAt: iso(1),
          sourceLabel: '指标排查',
          sourceTime: iso(2),
        }],
      },
    })
    expect(html).toContain('指标排查')
    // The update column shows the entry's own instant; the source instant is not
    // a second time line under the label.
    expect(html).toContain('1 天前')
    expect(html).not.toContain('2 天前')
  })

  it('filters by search term and by type', () => {
    expect((render({ query: '结论' }).match(/data-testid="memory-row"/g) ?? [])).toHaveLength(1)
    expect((render({ typeFilter: 'lesson' }).match(/data-testid="memory-row"/g) ?? [])).toHaveLength(1)
    expect(render({ typeFilter: 'lesson' })).toContain('文件写入路径错误')
    expect(render({ typeFilter: 'lesson' })).not.toContain('结论先行')
    expect(render({ query: '没有这个' })).toContain('没有匹配的记忆。')
  })

  it('shows the total memory count and the filtered count', () => {
    expect(render()).toContain('共 4 条记忆')
    expect(render({ query: '结论' })).toContain('显示 1 / 共 4 条')
    expect(render({ typeFilter: 'lesson' })).toContain('显示 1 / 共 4 条')
    expect(render({ query: '没有这个' })).toContain('显示 0 / 共 4 条')
  })

  it('offers the bot-agent namespaces with legacy as the explicit fallback', () => {
    const agents = [
      { id: 'bot-super', name: '超级助手' },
      { id: 'bot-helper', name: '协作助手' },
    ]
    const selected = render({ agents, agentId: 'bot-super' })
    expect(selected).toContain('data-testid="memory-agent-select"')
    expect(selected).toContain('智能体')
    expect(selected).toContain('超级助手')
    expect(selected).toContain('协作助手')
    expect(selected).toContain('旧个人记忆（未归属）')
    expect(selected).toMatch(/<option value="bot-super"[^>]*selected/)
    const legacy = render({ agents, agentId: undefined })
    expect(legacy).toMatch(/<option value=""[^>]*selected/)
    expect(render({ agents: [], agentId: undefined })).not.toContain('data-testid="memory-agent-select"')
  })

  it('scopes every memory request to the selected agent query', async () => {
    const source = await readFile(new URL('../src/client/KnowledgeMemory.tsx', import.meta.url), 'utf8')
    expect(source).toContain("memoryRequest('memory.agents')")
    expect(source).toContain('?agentId=${encodeURIComponent(agentId)}')
    expect(source).toContain("memoryRequest('memory.list', {}, scopeAgentId)")
    expect(source).toContain("memoryRequest('memory.get', { id: entry.id }, agentId)")
    expect(source).toContain("memoryRequest('memory.settings', {}, scopeAgentId)")
    expect(source).toContain("memoryRequest('memory.update', { id: editing.id, content: editing.content }, agentId)")
    expect(source).toContain("memoryRequest('memory.forget', { id: forgetTarget.id }, agentId)")
    expect(source).not.toContain("memoryRequest('memory.list')")
  })

  it('shows the paused state and the empty state by default', () => {
    const html = render({ enabled: false })
    expect(html).toContain('暂停')
    expect(html).toContain('记忆已暂停')
    const empty = render({ list: { status: 'ready', entries: [] } })
    expect(empty).toContain('还没有记忆')
  })

  it('shows loading and error states', () => {
    expect(render({ list: { status: 'loading', entries: [] } })).toContain('正在读取记忆')
    const failed = render({ list: { status: 'error', entries: [], error: 'offline' } })
    expect(failed).toContain('记忆读取失败')
    expect(failed).toContain('重试')
  })
})

describe('memory settings dialog', () => {
  it('keeps the settings off the list page; the gear button opens them', () => {
    const html = render()
    expect(html).toContain('data-testid="memory-settings-open"')
    expect(html).toContain('记忆设置')
    // No inline settings block and no open dialog on the list page.
    expect(html).not.toContain('data-testid="memory-interval"')
    expect(html).not.toContain('data-testid="memory-settings"')
    // The enable switch lives in the dialog, not in the page header.
    expect(html).not.toContain('role="switch"')
  })

  it('renders one flat panel with every setting as a row', () => {
    const html = render({ settingsOpen: true })
    const panel = html.slice(html.indexOf('data-testid="memory-settings"'))
    expect(panel).toContain('启用记忆')
    expect(panel).toContain('整理间隔')
    expect(panel).toContain('守护子代理数')
    expect(panel).toContain('Git 远程备份')
    // The enable switch is the first row's control.
    expect(panel).toContain('role="switch"')
    // Footer follows the skill-page dialog semantics: close (outline) + save.
    const footer = html.slice(html.indexOf('data-testid="modal-footer"'))
    expect(footer).toContain('关闭')
    expect(footer).toContain('保存')
  })

  it('renders the consolidation interval with the saved value and bounds', () => {
    const html = render({ settingsOpen: true, consolidationIntervalMinutes: 30, intervalDraft: '30' })
    expect(html).toContain('data-testid="memory-interval"')
    expect(html).toContain('整理间隔')
    expect(html).toContain('15–1440')
    expect(html).toContain('value="30"')
    expect(html).toContain('data-saved-minutes="30"')
  })

  it('shows an interval validation error', () => {
    const html = render({ settingsOpen: true, intervalError: '请输入 15–1440 之间的整数分钟。' })
    expect(html).toContain('请输入 15–1440 之间的整数分钟。')
  })

  it('renders the guardian subagents with the saved value and bounds', () => {
    const html = render({ settingsOpen: true, guardianMaxSubagents: 6, subagentsDraft: '6' })
    expect(html).toContain('data-testid="memory-subagents"')
    expect(html).toContain('守护子代理数')
    expect(html).toContain('1–8')
    expect(html).toContain('value="6"')
    expect(html).toContain('data-saved-subagents="6"')
  })

  it('shows a subagents validation error', () => {
    const html = render({ settingsOpen: true, subagentsError: '请输入 1–8 之间的整数。' })
    expect(html).toContain('请输入 1–8 之间的整数。')
  })

  it('renders the Git remote backup switch off by default', () => {
    const html = render({ settingsOpen: true })
    expect(html).toContain('data-testid="memory-git-remote"')
    expect(html).toContain('Git 远程备份')
    expect(html).toContain('默认关闭')
    expect(html).toContain('data-saved-git-remote="false"')
    const section = html.slice(html.indexOf('data-testid="memory-git-remote"'), html.indexOf('data-testid="memory-git-remote"') + 2000)
    expect(section).toContain('aria-checked="false"')
  })

  it('renders the Git remote backup switch on with a saved marker and error', () => {
    const html = render({ settingsOpen: true, gitRemoteEnabled: true, gitRemoteSaved: true })
    expect(html).toContain('data-saved-git-remote="true"')
    const section = html.slice(html.indexOf('data-testid="memory-git-remote"'))
    expect(section).toContain('aria-checked="true"')
    expect(section).toContain('已保存')
    const failed = render({ settingsOpen: true, gitRemoteError: '网络错误' })
    expect(failed).toContain('网络错误')
  })

  it('reports a refused footer save at dialog level', () => {
    const html = render({ settingsOpen: true, settingsSaveError: 'offline' })
    expect(html).toContain('offline')
    expect(html).toContain('data-testid="memory-settings"')
  })

  it('renders the quick-config button in the header', () => {
    const html = render({ settingsOpen: true })
    expect(html).toContain('data-testid="memory-quick-config"')
    expect(html).toContain('快速配置')
    // The button sits in the header, before the settings dialog.
    expect(html.indexOf('data-testid="memory-quick-config"')).toBeLessThan(html.indexOf('data-testid="memory-interval"'))
    const busy = render({ quickConfigBusy: true })
    const tag = busy.slice(busy.lastIndexOf('<button', busy.indexOf('data-testid="memory-quick-config"')))
    expect(tag.slice(0, tag.indexOf('>'))).toContain('disabled')
  })

  it('shows a quick-config failure without hiding the page', () => {
    const html = render({ quickConfigError: '无法新建引导会话，请重试。' })
    expect(html).toContain('data-testid="memory-quick-config-error"')
    expect(html).toContain('无法新建引导会话，请重试。')
    expect(html).toContain('data-testid="memory-page"')
  })
})

describe('memory confirmations', () => {
  it('shows the enable explanation and confirm label when turning memory on', () => {
    const html = render({ enabled: false, pendingEnabled: true })
    expect(html).toContain('开启记忆')
    expect(html).toContain('会从会话中学习偏好、事实、踩坑和方法')
    expect(html).toContain('确认开启')
    expect(html).toContain('取消')
  })

  it('shows the pause explanation and confirm label when turning memory off', () => {
    const html = render({ enabled: true, pendingEnabled: false })
    expect(html).toContain('暂停记忆')
    expect(html).toContain('暂停后不再学习新记忆，已有记忆保留')
    expect(html).toContain('确认暂停')
  })

  it('only applies the switch in confirmToggle', async () => {
    const source = await readFile(new URL('../src/client/KnowledgeMemory.tsx', import.meta.url), 'utf8')
    const request = source.slice(source.indexOf('const requestToggle'), source.indexOf('const confirmToggle'))
    const confirm = source.slice(source.indexOf('const confirmToggle'), source.indexOf('const openSettings'))
    expect(request).toContain('setPendingEnabled(next)')
    expect(request).not.toContain('memory.set-enabled')
    expect(confirm).toContain("memoryRequest('memory.set-enabled'")
  })

  it('writes both numeric settings through one footer save-settings call', async () => {
    const source = await readFile(new URL('../src/client/KnowledgeMemory.tsx', import.meta.url), 'utf8')
    const save = source.slice(source.indexOf('const saveSettings'), source.indexOf('const saveGitRemote'))
    expect(save).toContain("t('memoryIntervalInvalid')")
    expect(save).toContain("t('memorySubagentsInvalid')")
    expect(save).toContain("memoryRequest('memory.save-settings'")
    expect(save).toContain('consolidationIntervalMinutes: minutes')
    expect(save).toContain('guardianMaxSubagents: subagents')
    // Success closes the dialog; a refusal keeps it open with a dialog-level error.
    expect(save).toContain('setSettingsOpen(false)')
    expect(save).toContain('setSettingsSaveError(failureText(error))')
    // The toggle path must not silently save a half-edited interval.
    const confirm = source.slice(source.indexOf('const confirmToggle'), source.indexOf('const openSettings'))
    expect(confirm).toContain("memoryRequest('memory.set-enabled', { enabled: target }, agentId)")
    expect(confirm).not.toContain('consolidationIntervalMinutes:')
  })

  it('discards the numeric drafts when the dialog closes without saving', async () => {
    const source = await readFile(new URL('../src/client/KnowledgeMemory.tsx', import.meta.url), 'utf8')
    const close = source.slice(source.indexOf('const closeSettings'), source.indexOf('const saveSettings'))
    expect(close).toContain('setIntervalDraft(String(consolidationIntervalMinutes))')
    expect(close).toContain('setSubagentsDraft(String(guardianMaxSubagents))')
    expect(close).not.toContain('memoryRequest')
  })

  it('persists the Git remote switch through one save-settings call', async () => {
    const source = await readFile(new URL('../src/client/KnowledgeMemory.tsx', import.meta.url), 'utf8')
    const save = source.slice(source.indexOf('const saveGitRemote'), source.indexOf('const runQuickConfig'))
    expect(save).toContain("memoryRequest('memory.save-settings', { gitRemoteEnabled: next }, agentId)")
    // A failed save must not flip the stored switch optimistically.
    expect(save).toContain('setGitRemoteError(failureText(error))')
  })

  it('runs quick config through the injected session orchestration', async () => {
    const source = await readFile(new URL('../src/client/KnowledgeMemory.tsx', import.meta.url), 'utf8')
    const run = source.slice(source.indexOf('const runQuickConfig'), source.indexOf('const startEdit'))
    expect(run).toContain('startMemoryQuickConfig(quickConfig)')
    expect(run).toContain("t(outcome.failure === 'prompt-failed'")
    // The page itself never creates sessions or sends prompts; the launcher does.
    expect(source).not.toContain('sessions.create')
  })
})

describe('memory detail', () => {
  it('renders content, source and the original link when the source resolves', () => {
    const html = render({ detail: entries[0], onOpenSource: () => undefined })
    expect(html).toContain('回答先说结论，再展开细节。')
    expect(html).toContain('偏好 · 仅自己')
    expect(html).toContain('驾驶舱下钻')
    expect(html).toContain('查看原文')
    expect(html).not.toContain('session-dcf91e5c-secret')
  })

  it('hides the original link when no source handler is mounted', () => {
    const html = render({ detail: entries[0] })
    expect(html).not.toContain('查看原文')
  })

  it('lists every merged source in the detail', () => {
    const html = render({ detail: entries[2], onOpenSource: () => undefined })
    expect(html).toContain('指标排查')
    expect(html).toContain('驾驶舱下钻')
  })

  it('renders humanized evidence bullets and a short supersedes, localized by props.locale (zh)', () => {
    const html = render({
      detail: {
        ...entries[0]!,
        evidence: ['934c76da USER seq4975：就不该叫红线应该叫规则 rules', 'seq5014：是否强制注入看稳定触发'],
        supersedes: 'mem-bbbbbbbb-1111-2222-3333-444444444444',
      },
    })
    expect(html).toContain('data-testid="memory-evidence"')
    expect(html).toContain('就不该叫红线应该叫规则 rules')
    expect(html).toContain('是否强制注入看稳定触发')
    // raw 指针不上页面。
    expect(html).not.toContain('934c76da')
    expect(html).not.toContain('seq4975')
    expect(html).toContain('data-testid="memory-supersedes"')
    expect(html).toContain('替代：mem-bbbbbbbb')
    expect(html).not.toContain('mem-bbbbbbbb-1111-2222-3333-444444444444')
  })

  it('localizes the Sources projection to English when props.locale is en', () => {
    const html = render({
      locale: 'en-US',
      detail: {
        ...entries[0]!,
        evidence: ['934c76da USER seq4975：call them rules'],
        supersedes: 'mem-bbbbbbbb-1111-2222-3333-444444444444',
        supersedesTitle: 'Old preference',
      },
    })
    expect(html).toContain('data-testid="memory-evidence"')
    expect(html).toContain('call them rules')
    expect(html).not.toContain('934c76da')
    expect(html).toContain('Supersedes: Old preference')
    expect(html).not.toContain('替代：')
  })
})

describe('panel integration source shape', () => {
  it('offers the memory menu between Home and Trash and renders the page', async () => {
    const source = await readFile(new URL('../src/client/KnowledgePanel.tsx', import.meta.url), 'utf8')
    const sections = source.slice(source.indexOf('const SECTIONS'), source.indexOf('const rendered'))
    const home = sections.indexOf("kind: 'home'")
    const memory = sections.indexOf("kind: 'memory'")
    const trash = sections.indexOf("kind: 'trash'")
    expect(home).toBeGreaterThanOrEqual(0)
    expect(memory).toBeGreaterThan(home)
    expect(trash).toBeGreaterThan(memory)
    expect(source).toContain('rendered.kind === \'memory\' && (')
    expect(source).toContain('<KnowledgeMemory')
    expect(source).toContain("if (selection.kind === 'memory') return t('menu.memory')")
  })

  it('wires the memory page quick config to the shared session launcher', async () => {
    const source = await readFile(new URL('../src/client/KnowledgePanel.tsx', import.meta.url), 'utf8')
    const mount = source.slice(source.indexOf('<KnowledgeMemory'), source.indexOf('/>', source.indexOf('<KnowledgeMemory')))
    expect(mount).toContain('quickConfig={createSessionLauncher(props.ctx as SessionLauncherContext | undefined)}')
  })

  it('hides the audit surface on the personal edition, keeping the Host answer authoritative', async () => {
    const source = await readFile(new URL('../src/client/KnowledgePanel.tsx', import.meta.url), 'utf8')
    // The edition fact is the Host's own backendConfigured answer, declared before
    // the permission gates that consume it.
    expect(source).toContain("const personalEdition = state.kind === 'ready' && state.config.backendConfigured === false")
    expect(source.indexOf('const personalEdition')).toBeLessThan(source.indexOf('const canSeeAudit'))
    expect(source).toContain("const canSeeAudit = !personalEdition && (permissionKeys === undefined || hasPermission('kb:audit:read'))")
    // The rail offers the row only through canSeeAudit, and a lingering selection
    // is reset by the existing refusal effect.
    expect(source).toContain("...(canSeeAudit ? [{ kind: 'audit', key: 'menu.audit' }] as const : [])")
    expect(source).toContain("if (current.kind === 'audit' && !canSeeAudit) return { kind: 'search' }")
  })
})

describe('memory promotion surface', () => {
  const basePromotion = {
    promotions: [{
      id: 'mp-1',
      memoryId: 'm-pitfall',
      title: '文件写入路径错误',
      type: 'lesson',
      status: 'pending' as const,
      targetScope: 'department' as const,
      departmentCode: 'dept-a',
      requestedAt: iso(1),
    }],
    reviewQueue: [],
    shared: [],
    canPromoteGlobal: false,
    canPromoteDepartments: ['dept-a'],
    canReview: false,
    busy: false,
  }

  const actions = {
    onStart: () => undefined,
    onCancel: () => undefined,
    onScopeChange: () => undefined,
    onConfirmChange: () => undefined,
    onSubmit: () => undefined,
    onReview: () => undefined,
  }

  it('shows the review status next to the memory without changing the five columns', () => {
    const html = render({ promotion: basePromotion, promotionActions: actions })
    const headers = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map(match => match[1])
    expect(headers).toEqual(['记忆', '来源', '更新时间', '隐私', '操作'])
    expect(html).toContain('待审核')
    // Only the promotable (normal privacy) row offers the action.
    expect(html).toContain('晋升')
    const privateRow = html.slice(html.indexOf('结论先行'), html.indexOf('文件写入路径错误'))
    expect(privateRow).not.toContain('晋升')
  })

  it('hides the promote action from a member who cannot review', () => {
    const html = render({ promotion: basePromotion, promotionActions: actions })
    expect(html).not.toContain('memory-promotion-message')
    const shared = render({
      promotion: { ...basePromotion, canPromoteDepartments: [], canPromoteGlobal: false },
      promotionActions: actions,
    })
    expect(shared).not.toContain('>晋升<')
  })

  it('renders the review queue with approve/reject, but disables self-approval', () => {
    const html = render({
      promotion: {
        ...basePromotion,
        canReview: true,
        reviewQueue: [
          {
            promotion: {
              id: 'mp-1', memoryId: 'm-pitfall', title: '文件写入路径错误', type: 'lesson',
              content: '写入前先确认目录存在。',
              status: 'pending', targetScope: 'department', departmentCode: 'dept-a', selfApproval: true,
            },
            selfApproval: true,
          },
        ],
      },
      promotionActions: actions,
    })
    expect(html).toContain('data-testid="memory-review"')
    expect(html).toContain('晋升审核')
    expect(html).toContain('通过')
    expect(html).toContain('拒绝')
    expect(html).toContain('自己提交的晋升需要另一位管理员审核。')
    // The reviewer sees what is being approved, not only a title.
    expect(html).toContain('写入前先确认目录存在。')
  })

  it('renders the department/global list as read-only content', () => {
    const html = render({
      promotion: {
        ...basePromotion,
        shared: [{
          id: 'mp-9', title: '指标口径排查', type: 'sop', content: '先查上游',
          scope: 'global', promotedAt: iso(1), promotedBy: '管理员',
        }],
      },
      promotionActions: actions,
    })
    expect(html).toContain('data-testid="memory-shared"')
    expect(html).toContain('部门和全局记忆')
    expect(html).toContain('指标口径排查')
    // The shared section carries no row actions at all.
    const sharedSection = html.slice(html.indexOf('data-testid="memory-shared"'))
    expect(sharedSection).not.toContain('查看')
    expect(sharedSection).not.toContain('忘记')
  })

  it('opens a target picker that distinguishes review from direct promotion', () => {
    const html = render({
      promotion: {
        ...basePromotion,
        target: { entry: entries[1]!, scope: 'department', confirm: false },
      },
      promotionActions: actions,
    })
    expect(html).toContain('晋升记忆')
    expect(html).toContain('提交审核')
    expect(html).toContain('直接生效（管理员确认）')
  })
})
