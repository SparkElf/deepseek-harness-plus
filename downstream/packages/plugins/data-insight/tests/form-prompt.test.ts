/**
 * The form hint must follow the catalog: query present means team delegation,
 * query absent means the personal user-data fallback, and a catalog change flips
 * the section without leaking the previous registration.
 */

import { describe, expect, it, vi } from 'vitest'
import { apply } from '../src/index.ts'

/** One registered prompt section, with its disposal observed. */
interface SectionRecord {
  name: string
  order: number
  text: string
  disposed: boolean
}

/** A Host double with prompt assembly and a controllable query-skill presence. */
function promptContext(initialQueryPresent: boolean) {
  let queryPresent = initialQueryPresent
  let listFailure = false
  let listCalls = 0
  const sections: SectionRecord[] = []
  const listeners = new Set<() => void>()
  const disposers: Array<() => void> = []
  const registered: string[] = []
  const context = {
    skills: {
      registerProvider: (create: () => { name: string }) => {
        registered.push(create().name)
        return () => undefined
      },
      list: async () => {
        listCalls += 1
        if (listFailure) throw new Error('catalog unavailable')
        return queryPresent ? [{ name: 'dataops-query' }] : []
      },
    },
    inject: (deps: readonly string[], run: (scoped: unknown) => void) => {
      if (!deps.includes('systemPrompt')) return
      run({
        systemPrompt: {
          section: (section: { name: string; order: number; text: string }) => {
            const record: SectionRecord = { ...section, disposed: false }
            sections.push(record)
            return () => { record.disposed = true }
          },
        },
        effect: (run: () => () => void) => { disposers.push(run()) },
      })
    },
    on: (event: string, listener: () => void) => {
      if (event !== 'skills/change') throw new Error('unexpected event: ' + event)
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  return {
    context,
    sections,
    registered,
    setQueryPresent: (value: boolean) => { queryPresent = value },
    setListFailure: (value: boolean) => { listFailure = value },
    emitChange: () => { for (const listener of [...listeners]) listener() },
    listenerCount: () => listeners.size,
    listCalls: () => listCalls,
    dispose: () => { for (const disposer of disposers.splice(0)) disposer() },
  }
}

/** The live (undisposed) sections, in registration order. */
function live(sections: readonly SectionRecord[]): SectionRecord[] {
  return sections.filter(section => !section.disposed)
}

describe('form prompt section', () => {
  it('announces the personal form when the query skill is absent', async () => {
    const host = promptContext(false)
    apply(host.context as never)
    await vi.waitFor(() => expect(live(host.sections)).toHaveLength(1))
    const [section] = live(host.sections)
    expect(section!.name).toBe('data-insight:form')
    expect(section!.order).toBe(5200)
    expect(section!.text).toContain('个人版')
    expect(section!.text).toContain('dataops-query 不可用')
    expect(section!.text).toContain('用户提供/上传的数据')
    expect(section!.text).toContain('严禁尝试调用问数工具或以外部搜索替代取数')
    expect(host.registered).toEqual(['data-insight-analysis'])
  })

  it('announces the team form when the query skill is present', async () => {
    const host = promptContext(true)
    apply(host.context as never)
    await vi.waitFor(() => expect(live(host.sections)).toHaveLength(1))
    const [section] = live(host.sections)
    expect(section!.text).toContain('团队/受管')
    expect(section!.text).toContain('委托 dataops-query 取数')
    expect(section!.text).toContain('问数边界与选表策略')
  })

  it('flips personal to team on a catalog change and retires the old section', async () => {
    const host = promptContext(false)
    apply(host.context as never)
    await vi.waitFor(() => expect(live(host.sections)).toHaveLength(1))
    host.setQueryPresent(true)
    host.emitChange()
    await vi.waitFor(() => expect(host.sections).toHaveLength(2))
    expect(host.sections[0]!.disposed).toBe(true)
    expect(live(host.sections)).toHaveLength(1)
    expect(live(host.sections)[0]!.text).toContain('团队/受管')
  })

  it('flips team back to personal when the managed integration unmounts', async () => {
    const host = promptContext(true)
    apply(host.context as never)
    await vi.waitFor(() => expect(live(host.sections)).toHaveLength(1))
    host.setQueryPresent(false)
    host.emitChange()
    await vi.waitFor(() => expect(host.sections).toHaveLength(2))
    expect(host.sections[0]!.disposed).toBe(true)
    expect(live(host.sections)[0]!.text).toContain('个人版')
  })

  it('does not re-register when the form is unchanged', async () => {
    const host = promptContext(false)
    apply(host.context as never)
    await vi.waitFor(() => expect(live(host.sections)).toHaveLength(1))
    const readsBefore = host.listCalls()
    host.emitChange()
    host.emitChange()
    await vi.waitFor(() => expect(host.listCalls()).toBeGreaterThanOrEqual(readsBefore + 2))
    expect(host.sections).toHaveLength(1)
  })

  it('falls back to the personal form when the catalog read fails', async () => {
    const host = promptContext(true)
    host.setListFailure(true)
    apply(host.context as never)
    await vi.waitFor(() => expect(live(host.sections)).toHaveLength(1))
    expect(live(host.sections)[0]!.text).toContain('个人版')
  })

  it('retires the section and the catalog listener on disposal', async () => {
    const host = promptContext(false)
    apply(host.context as never)
    await vi.waitFor(() => expect(live(host.sections)).toHaveLength(1))
    expect(host.listenerCount()).toBe(1)
    host.dispose()
    expect(live(host.sections)).toHaveLength(0)
    expect(host.listenerCount()).toBe(0)
  })

  it('still registers the skill on a Host without prompt assembly', () => {
    const registered: string[] = []
    const context = {
      skills: {
        registerProvider: (create: () => { name: string }) => {
          registered.push(create().name)
          return () => undefined
        },
        list: async () => [],
      },
      inject: () => undefined,
      on: () => () => undefined,
    }
    expect(() => apply(context as never)).not.toThrow()
    expect(registered).toEqual(['data-insight-analysis'])
  })
})