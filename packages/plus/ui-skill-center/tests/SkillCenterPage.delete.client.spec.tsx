// @vitest-environment jsdom
/**
 * Skill deletion asks for confirmation in a dialog before the request runs:
 * cancelling leaves the skill alone, confirming deletes and reloads the list,
 * and a failed delete closes the dialog, keeps the row, and reports the failure
 * to the app-wide notice instead of replacing the list with an error state.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { ComponentProps } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SkillCenterPage } from '../src/client/SkillCenterPage.tsx'
import { zh } from '../src/client/locales.ts'
import type { SkillEntry } from '../src/client/api.ts'

const skill: SkillEntry = {
  name: 'alpha', description: 'A', level: 'user-dsh', path: '/ws/.dsh/skills/alpha/SKILL.md',
  modelInvocable: true, userInvocable: true,
}
const original = globalThis.fetch

afterEach(() => {
  cleanup()
  globalThis.fetch = original
  vi.restoreAllMocks()
})

interface Script {
  deleteStatus?: number
  /** List payload after the first read; a successful delete reloads through it. */
  afterDelete?: SkillEntry[]
  /** Hold the delete response open until the returned resolver runs. */
  holdDelete?: boolean
}

function stubFetch(script: Script = {}): { releaseDelete: () => void; deleteBodies: Record<string, unknown>[] } {
  let listReads = 0
  const deleteBodies: Record<string, unknown>[] = []
  let releaseDelete = (): void => {}
  const held = script.holdDelete === true
    ? new Promise<void>((resolve) => { releaseDelete = resolve })
    : Promise.resolve()
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/api/dsh-skill-center/list')) {
      listReads += 1
      const skills = listReads > 1 && script.afterDelete !== undefined ? script.afterDelete : [skill]
      return new Response(JSON.stringify({
        cwd: '/ws', projectRoots: ['/ws'], complete: true,
        groups: [{ key: 'user-dsh', title: '用户', skills }],
      }), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/delete')) {
      deleteBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
      await held
      return script.deleteStatus !== undefined && script.deleteStatus >= 400
        ? new Response(JSON.stringify({ error: 'trash is full' }), { status: script.deleteStatus })
        : new Response(JSON.stringify({ ok: true, moved: '/ws/.dsh/skills/.trash/1-alpha' }), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/translation-progress')) return new Response('{}', { status: 200 })
    if (url.includes('/integrations/dataops/skill-plaza')) return new Response(JSON.stringify({ skills: [] }), { status: 200 })
    return new Response('{}', { status: 200 })
  }) as unknown as typeof fetch
  return { releaseDelete, deleteBodies }
}

function mount(): { reportDeleteFailure: Mock<(message: string) => void> } {
  const t = (key: keyof typeof zh, params?: Record<string, unknown>): string =>
    zh[key].replace(/\{(\w+)\}/g, (match, name: string) => (params !== undefined && name in params ? String(params[name]) : match))
  const reportDeleteFailure = vi.fn<(message: string) => void>()
  const props = {
    t,
    renderSlot: () => null,
    useWorkspaces: () => [{ path: '/ws', sessionIds: ['s1'] }],
    reportDeleteFailure,
  } as unknown as ComponentProps<typeof SkillCenterPage>
  render(<SkillCenterPage {...props} />)
  fireEvent.click(document.querySelector('[data-tab="personal"]') as HTMLElement)
  return { reportDeleteFailure }
}

async function openDeleteDialog(): Promise<void> {
  await waitFor(() => expect(document.querySelector('[data-skill-name="alpha"]')).not.toBeNull())
  fireEvent.click(screen.getByRole('button', { name: zh['action.more'] }))
  fireEvent.click(await screen.findByText(zh['action.delete']))
  await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
}

describe('skill delete confirmation', () => {
  it('names the skill and the recoverable trash before any request runs', async () => {
    const { deleteBodies } = stubFetch()
    mount()
    await openDeleteDialog()
    const dialog = screen.getByRole('dialog')
    expect(dialog.getAttribute('aria-label')).toBe(zh['delete.title'])
    expect(dialog.textContent).toContain('alpha')
    expect(dialog.textContent).toContain('.trash')
    expect(deleteBodies).toEqual([])
  })

  it('cancelling closes the dialog without deleting', async () => {
    const { deleteBodies } = stubFetch()
    mount()
    await openDeleteDialog()
    fireEvent.click(screen.getByRole('button', { name: zh['action.cancel'] }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(deleteBodies).toEqual([])
    expect(document.querySelector('[data-skill-name="alpha"]')).not.toBeNull()
  })

  it('confirming deletes the listed file and reloads the list without the row', async () => {
    const { deleteBodies } = stubFetch({ afterDelete: [] })
    mount()
    await openDeleteDialog()
    fireEvent.click(screen.getByRole('button', { name: zh['action.delete'] }))
    await waitFor(() => expect(document.querySelector('[data-skill-name="alpha"]')).toBeNull())
    expect(deleteBodies).toEqual([{ name: 'alpha', path: skill.path }])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows the pending state and blocks close while the request is in flight', async () => {
    const { releaseDelete } = stubFetch({ holdDelete: true })
    mount()
    await openDeleteDialog()
    fireEvent.click(screen.getByRole('button', { name: zh['action.delete'] }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(zh['delete.pending']))
    const dialog = screen.getByRole('dialog')
    const actions = [...dialog.querySelectorAll('button')].filter(button => button.textContent === zh['action.cancel'] || button.textContent === zh['action.delete'])
    expect(actions.length).toBe(2)
    for (const button of actions) expect(button.hasAttribute('disabled')).toBe(true)
    fireEvent.click(dialog.querySelector('[aria-label="' + zh['action.close'] + '"]') as HTMLElement)
    expect(screen.getByRole('dialog')).toBeTruthy()
    releaseDelete()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('a failed delete keeps the row and reports the failure to the notice', async () => {
    stubFetch({ deleteStatus: 500 })
    const { reportDeleteFailure } = mount()
    await openDeleteDialog()
    fireEvent.click(screen.getByRole('button', { name: zh['action.delete'] }))
    await waitFor(() => expect(reportDeleteFailure).toHaveBeenCalledWith('trash is full'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.querySelector('[data-skill-name="alpha"]')).not.toBeNull()
    expect(screen.queryByText(new RegExp(zh['state.failed']))).toBeNull()
  })
})