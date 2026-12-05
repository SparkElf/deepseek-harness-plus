// @vitest-environment jsdom
/**
 * The editable scope card: mode switches over the live name universes with a
 * searchable checked-name list and selected chips, and a checkable knowledge
 * file tree in the personal-edition caliber. Saving the detail writes the
 * edited policies to the draft.
 */
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { BotScopeSection } from '../src/client/BotScopeSection.tsx'
import { BotDetail } from '../src/client/BotDetail.tsx'
import { zh } from '../src/client/locales.ts'
import type { BotKbScopeWire, BotPolicyWire, BotWire } from '../src/api.ts'

afterEach(cleanup)
afterEach(() => { vi.unstubAllGlobals() })

const t = (key: keyof typeof zh): string => zh[key]

/** One knowledge directory level keyed by its view-relative path. */
const KB_LEVELS: Record<string, { name: string; relPath: string; isDir: boolean }[]> = {
  'personal/local': [
    { name: '演示', relPath: 'personal/local/演示', isDir: true },
    { name: '笔记.md', relPath: 'personal/local/笔记.md', isDir: false },
    { name: '知识图谱', relPath: 'personal/local/知识图谱', isDir: true },
  ],
  'personal/local/演示': [
    { name: 'a.md', relPath: 'personal/local/演示/a.md', isDir: false },
  ],
}

/**
 * Stub the same-origin reads: the composition universe plus the knowledge-base
 * config/status/list routes the tree selector performs.
 */
function stubRoutes(options: { compositionFails?: boolean; kbFails?: boolean } = {}): void {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const path = new URL(url).pathname
    const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>
    const reply = (payload: unknown): { ok: boolean; json: () => Promise<unknown> } => ({ ok: true, json: async () => payload })
    if (path.endsWith('/bot-agent/api/composition')) {
      if (options.compositionFails === true) return { ok: false, json: async () => ({}) }
      return reply({
        composition: {
          tools: { mode: 'all', enabled: ['bash', 'kb_file_write'], excluded: [] },
          skills: { mode: 'all', enabled: ['word', 'pdf'], excluded: [] },
          toolUniverse: [
            { name: 'bash', description: 'Run a shell command' },
            { name: 'kb_file_write', description: 'Write a knowledge file' },
          ],
          skillUniverse: [
            { name: 'word', description: 'Word documents' },
            { name: 'pdf', description: 'PDF documents' },
          ],
        },
      })
    }
    if (path.endsWith('/knowledge-base/api/config')) return reply({ backendConfigured: false })
    if (path.endsWith('/knowledge-base/api/status')) return reply({ caller: { userId: 'local' } })
    if (path.endsWith('/knowledge-base/api/list')) {
      if (options.kbFails === true) return { ok: false, json: async () => ({}) }
      return reply({ entries: KB_LEVELS[String(body.path ?? '')] ?? [], permissionsResolved: true })
    }
    throw new Error(`unexpected fetch ${path}`)
  }))
}

const allPolicy: BotPolicyWire = { mode: 'all', list: [] }
const allKb: BotKbScopeWire = { mode: 'all', paths: [] }

/** A stateful owner so the controlled section reflects each edit, as BotDetail does. */
function StatefulScope({ initial, spies }: {
  initial: { kbScope: BotKbScopeWire; skillPolicy: BotPolicyWire; toolPolicy: BotPolicyWire }
  spies: { kb: (n: BotKbScopeWire) => void; skill: (n: BotPolicyWire) => void; tool: (n: BotPolicyWire) => void }
}) {
  const [kbScope, setKb] = useState(initial.kbScope)
  const [skillPolicy, setSkill] = useState(initial.skillPolicy)
  const [toolPolicy, setTool] = useState(initial.toolPolicy)
  return (
    <BotScopeSection
      kbScope={kbScope} skillPolicy={skillPolicy} toolPolicy={toolPolicy}
      onKbScope={(n) => { spies.kb(n); setKb(n) }}
      onSkillPolicy={(n) => { spies.skill(n); setSkill(n) }}
      onToolPolicy={(n) => { spies.tool(n); setTool(n) }}
      t={t}
    />
  )
}

function mountScope(over: { kbScope?: BotKbScopeWire; skillPolicy?: BotPolicyWire; toolPolicy?: BotPolicyWire } = {}) {
  const spies = { kb: vi.fn(), skill: vi.fn(), tool: vi.fn() }
  render(<StatefulScope
    initial={{ kbScope: over.kbScope ?? allKb, skillPolicy: over.skillPolicy ?? allPolicy, toolPolicy: over.toolPolicy ?? allPolicy }}
    spies={spies}
  />)
  return spies
}

/** The narrowed knowledge block with its tree loaded. */
async function mountKb(paths: string[] = []): Promise<{ kb: HTMLElement; spies: ReturnType<typeof mountScope> }> {
  const spies = mountScope({ kbScope: { mode: 'include', paths } })
  const kb = document.querySelector('[data-policy="bot-scope-kb"]') as HTMLElement
  await within(kb).findByRole('checkbox', { name: '演示' })
  return { kb, spies }
}

describe('BotScopeSection policy lists', () => {
  it('offers the tool universe as checkboxes once a whitelist is selected', async () => {
    stubRoutes()
    const spies = mountScope()
    const tools = document.querySelector('[data-policy="bot-scope-tools"]') as HTMLElement
    fireEvent.click(within(tools).getByRole('tab', { name: zh.compositionAllow }))
    expect(spies.tool).toHaveBeenCalledWith({ mode: 'allow', list: [] })
    const bash = await within(tools).findByRole('checkbox', { name: 'bash' })
    fireEvent.click(bash)
    expect(spies.tool).toHaveBeenLastCalledWith({ mode: 'allow', list: ['bash'] })
  })

  it('filters the offered names through the search field', async () => {
    stubRoutes()
    mountScope({ toolPolicy: { mode: 'allow', list: [] } })
    const tools = document.querySelector('[data-policy="bot-scope-tools"]') as HTMLElement
    await within(tools).findByRole('checkbox', { name: 'bash' })
    fireEvent.change(within(tools).getByRole('searchbox', { name: zh.scopeSearchTools }), { target: { value: 'kb_file' } })
    expect(within(tools).getByRole('checkbox', { name: 'kb_file_write' })).toBeTruthy()
    expect(within(tools).queryByRole('checkbox', { name: 'bash' })).toBeNull()
    fireEvent.change(within(tools).getByRole('searchbox', { name: zh.scopeSearchTools }), { target: { value: 'zzz' } })
    expect(within(tools).getByText(zh.scopeNoMatches)).toBeTruthy()
  })

  it('seeds checked names from the stored policy and removes them on uncheck', async () => {
    stubRoutes()
    const spies = mountScope({ skillPolicy: { mode: 'deny', list: ['pdf'] } })
    const skills = document.querySelector('[data-policy="bot-scope-skills"]') as HTMLElement
    const pdf = await within(skills).findByRole('checkbox', { name: 'pdf' }) as HTMLInputElement
    expect(pdf.checked).toBe(true)
    fireEvent.click(pdf)
    expect(spies.skill).toHaveBeenLastCalledWith({ mode: 'deny', list: [] })
  })

  it('shows selected names as chips with removal and clear', async () => {
    stubRoutes()
    const spies = mountScope({ toolPolicy: { mode: 'deny', list: [] } })
    const tools = document.querySelector('[data-policy="bot-scope-tools"]') as HTMLElement
    fireEvent.click(await within(tools).findByRole('checkbox', { name: 'bash' }))
    fireEvent.click(within(tools).getByRole('checkbox', { name: 'kb_file_write' }))
    const chips = tools.querySelector('[data-catalog-chips]') as HTMLElement
    expect(within(chips).getByText('bash')).toBeTruthy()
    fireEvent.click(within(chips).getByRole('button', { name: `${zh.scopeRemove} bash` }))
    expect(spies.tool).toHaveBeenLastCalledWith({ mode: 'deny', list: ['kb_file_write'] })
    fireEvent.click(within(chips).getByRole('button', { name: zh.scopeClear }))
    expect(spies.tool).toHaveBeenLastCalledWith({ mode: 'deny', list: [] })
  })

  it('reports a failed universe read with a retry that recovers', async () => {
    stubRoutes({ compositionFails: true })
    mountScope({ toolPolicy: { mode: 'allow', list: [] } })
    const tools = document.querySelector('[data-policy="bot-scope-tools"]') as HTMLElement
    expect(await within(tools).findByRole('alert')).toBeTruthy()
    stubRoutes()
    fireEvent.click(within(tools).getByRole('button', { name: zh.retry }))
    expect(await within(tools).findByRole('checkbox', { name: 'bash' })).toBeTruthy()
  })
})

describe('BotScopeSection knowledge tree', () => {
  it('shows the owner children flush at the top and hides internal folders', async () => {
    stubRoutes()
    const { kb } = await mountKb()
    expect(within(kb).getByRole('checkbox', { name: '演示' })).toBeTruthy()
    expect(within(kb).getByRole('checkbox', { name: '笔记.md' })).toBeTruthy()
    expect(within(kb).queryByRole('checkbox', { name: '知识图谱' })).toBeNull()
    expect(within(kb).queryByRole('checkbox', { name: 'personal' })).toBeNull()
  })

  it('selects a folder prefix and marks covered children checked and disabled', async () => {
    stubRoutes()
    const { kb, spies } = await mountKb()
    fireEvent.click(within(kb).getByRole('button', { name: '演示' }))
    const child = await within(kb).findByRole('checkbox', { name: 'a.md' }) as HTMLInputElement
    fireEvent.click(within(kb).getByRole('checkbox', { name: '演示' }))
    expect(spies.kb).toHaveBeenLastCalledWith({ mode: 'include', paths: ['personal/local/演示'] })
    expect(child.checked).toBe(true)
    expect(child.disabled).toBe(true)
  })

  it('drops redundant descendant selections when a parent folder is checked', async () => {
    stubRoutes()
    const { kb, spies } = await mountKb(['personal/local/演示/a.md'])
    fireEvent.click(within(kb).getByRole('checkbox', { name: '演示' }))
    expect(spies.kb).toHaveBeenLastCalledWith({ mode: 'include', paths: ['personal/local/演示'] })
  })

  it('shows stored paths as chips without the owner prefix and clears them', async () => {
    stubRoutes()
    const { kb, spies } = await mountKb(['personal/local/演示'])
    const chips = kb.querySelector('[data-kb-chips]') as HTMLElement
    expect(within(chips).getByText('演示')).toBeTruthy()
    fireEvent.click(within(chips).getByRole('button', { name: `${zh.scopeRemove} personal/local/演示` }))
    expect(spies.kb).toHaveBeenLastCalledWith({ mode: 'include', paths: [] })
  })

  it('search keeps matches and their ancestor chain only', async () => {
    stubRoutes()
    const { kb } = await mountKb()
    fireEvent.click(within(kb).getByRole('button', { name: '演示' }))
    await within(kb).findByRole('checkbox', { name: 'a.md' })
    fireEvent.change(within(kb).getByRole('searchbox', { name: zh.scopeSearchKb }), { target: { value: 'a.md' } })
    expect(within(kb).getByRole('checkbox', { name: 'a.md' })).toBeTruthy()
    expect(within(kb).getByRole('checkbox', { name: '演示' })).toBeTruthy()
    expect(within(kb).queryByRole('checkbox', { name: '笔记.md' })).toBeNull()
  })

  it('reports a failed knowledge read with a retry that recovers', async () => {
    stubRoutes({ kbFails: true })
    const spies = mountScope({ kbScope: { mode: 'include', paths: [] } })
    const kb = document.querySelector('[data-policy="bot-scope-kb"]') as HTMLElement
    expect(await within(kb).findByRole('alert')).toBeTruthy()
    stubRoutes()
    fireEvent.click(within(kb).getByRole('button', { name: zh.retry }))
    expect(await within(kb).findByRole('checkbox', { name: '演示' })).toBeTruthy()
    expect(spies.kb).not.toHaveBeenCalled()
  })
})

describe('BotDetail scope persistence', () => {
  const bot: BotWire = {
    id: 'bot-x', name: 'Helper', avatar: 'super',
    preset: { identity: '', duties: '', workStyle: '', replyStyle: '' },
    retrievalSummary: '', summary: '', kbScope: allKb, skillPolicy: allPolicy, toolPolicy: allPolicy,
    selfProfile: { address: '', replyStyle: '', verbosity: '', taboos: '', habits: '', notes: '' }, createdAt: 0, builtin: false,
  }

  it('writes the edited tool policy and knowledge scope into the saved draft', async () => {
    stubRoutes()
    const onSave = vi.fn()
    render(<BotDetail bot={bot} t={t} saving={false} onSave={onSave} onDelete={vi.fn()} onStartSession={vi.fn()} onBack={vi.fn()} />)
    const tools = document.querySelector('[data-policy="bot-scope-tools"]') as HTMLElement
    fireEvent.click(within(tools).getByRole('tab', { name: zh.compositionDeny }))
    const bash = await within(tools).findByRole('checkbox', { name: 'bash' })
    fireEvent.click(bash)
    const kb = document.querySelector('[data-policy="bot-scope-kb"]') as HTMLElement
    fireEvent.click(within(kb).getByRole('tab', { name: zh.kbExclude }))
    fireEvent.click(await within(kb).findByRole('checkbox', { name: '演示' }))
    fireEvent.click(screen.getByText(zh.save))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      toolPolicy: { mode: 'deny', list: ['bash'] },
      kbScope: { mode: 'exclude', paths: ['personal/local/演示'] },
      skillPolicy: allPolicy,
    }))
  })
})
