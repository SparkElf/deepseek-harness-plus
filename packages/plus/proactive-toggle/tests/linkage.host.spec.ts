/** The live switch drives the executor when mounted and the schedule-only fallback otherwise. */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { liveConfig, omitsGeneratedPage } from '../../../settings/settings/tests/live-config.ts'
import { plainConfig } from '../../../settings/settings/src/schema.ts'
import * as HostPlugin from '../src/index.ts'
import { Config, apply, name } from '../src/index.ts'
import { PROACTIVE_SCHEDULE_PREFIX } from '../src/linkage.ts'

/** One stored task row the stub schedule serves. */
interface StubTask { id: string; title: string; status: 'active' | 'paused' | 'ended' }

/** A schedule service stub over mutable task rows, recording every accepted edit. */
function scheduleStub(tasks: StubTask[]) {
  const edits: { id: string; active: boolean }[] = []
  const service = {
    catalog: vi.fn(async () => tasks.map(task => ({ ...task }))),
    edit: vi.fn(async (request: { id: string; action: string; patch: { active?: boolean } }) => {
      const task = tasks.find(row => row.id === request.id)
      if (task === undefined) return { id: request.id, code: 'schedule_not_found' }
      edits.push({ id: request.id, active: request.patch.active === true })
      task.status = request.patch.active === true ? 'active' : 'paused'
      return { ...task }
    }),
  }
  return { edits, service, tasks }
}

/** Mount the plugin behind the Loader with the given services provided. */
async function mount(provide: (ctx: Context) => void = () => {}) {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  provide(ctx)
  const configuration = await liveConfig(ctx, { name, Config, apply })
  return { ctx, configuration }
}

const proactiveTasks = (): StubTask[] => [
  { id: 'sched-heartbeat', title: `${PROACTIVE_SCHEDULE_PREFIX}heartbeat`, status: 'active' },
  { id: 'sched-digest', title: `${PROACTIVE_SCHEDULE_PREFIX}digest`, status: 'active' },
  { id: 'sched-ended', title: `${PROACTIVE_SCHEDULE_PREFIX}idle-planner`, status: 'ended' },
  { id: 'sched-guardian', title: '记忆守护会话', status: 'active' },
  { id: 'sched-ordinary', title: '每日站会提醒', status: 'active' },
]

describe('proactive-toggle live switch', () => {
  it('defaults to enabled and keeps the entry off the generated pages', async () => {
    const { configuration } = await mount()
    expect(plainConfig(configuration.fiber.effectiveConfig)).toMatchObject({ enabled: true })
  })

  it('calls the mounted executor once per accepted change and never the fallback', async () => {
    const applyEnabled = vi.fn(async (enabled: boolean) => ({ changed: true, paused: [], resumed: [], skillEnabled: enabled }))
    const { edits, service } = scheduleStub(proactiveTasks())
    const { configuration } = await mount(ctx => {
      ctx.provide('proactiveAgent', { applyEnabled })
      ctx.provide('schedule', service)
    })
    await configuration.update({ enabled: false })
    await vi.waitFor(() => { expect(applyEnabled).toHaveBeenCalledWith(false) })
    await configuration.update({ enabled: true })
    await vi.waitFor(() => { expect(applyEnabled).toHaveBeenCalledWith(true) })
    expect(applyEnabled).toHaveBeenCalledTimes(2)
    expect(edits).toEqual([])
    expect(service.catalog).not.toHaveBeenCalled()
  })

  it('does nothing when the accepted value does not change', async () => {
    const applyEnabled = vi.fn(async () => ({ changed: false, paused: [], resumed: [], skillEnabled: true }))
    const { edits, service } = scheduleStub(proactiveTasks())
    const { configuration } = await mount(ctx => {
      ctx.provide('proactiveAgent', { applyEnabled })
      ctx.provide('schedule', service)
    })
    await configuration.update({ enabled: true })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(applyEnabled).not.toHaveBeenCalled()
    expect(edits).toEqual([])
  })

  it('pauses only proactive schedules in the fallback, leaving guardian, ordinary, and ended tasks untouched', async () => {
    const { edits, service, tasks } = scheduleStub(proactiveTasks())
    const { configuration } = await mount(ctx => { ctx.provide('schedule', service) })
    await configuration.update({ enabled: false })
    await vi.waitFor(() => { expect(edits).toHaveLength(2) })
    expect(edits).toEqual([
      { id: 'sched-heartbeat', active: false },
      { id: 'sched-digest', active: false },
    ])
    expect(tasks.find(task => task.id === 'sched-guardian')?.status).toBe('active')
    expect(tasks.find(task => task.id === 'sched-ordinary')?.status).toBe('active')
    expect(tasks.find(task => task.id === 'sched-ended')?.status).toBe('ended')
  })

  it('resumes paused proactive schedules when switched back on', async () => {
    const tasks = proactiveTasks().map(task => task.id.startsWith('sched-heartbeat') || task.id.startsWith('sched-digest')
      ? { ...task, status: 'paused' as const } : task)
    const { edits, service } = scheduleStub(tasks)
    const { configuration } = await mount(ctx => { ctx.provide('schedule', service) })
    await configuration.update({ enabled: false })
    await vi.waitFor(() => { expect(service.catalog).toHaveBeenCalled() })
    expect(edits).toEqual([])
    await configuration.update({ enabled: true })
    await vi.waitFor(() => { expect(edits).toHaveLength(2) })
    expect(edits).toEqual([
      { id: 'sched-heartbeat', active: true },
      { id: 'sched-digest', active: true },
    ])
  })

  it('logs a refused edit and keeps the remaining tasks moving', async () => {
    const { service, tasks } = scheduleStub(proactiveTasks())
    service.edit.mockImplementationOnce(async () => ({ id: 'sched-heartbeat', code: 'schedule_conflict' }))
    const { configuration } = await mount(ctx => { ctx.provide('schedule', service) })
    await configuration.update({ enabled: false })
    await vi.waitFor(() => { expect(service.edit).toHaveBeenCalledTimes(2) })
    expect(tasks.find(task => task.id === 'sched-digest')?.status).toBe('paused')
  })

  it('loads and toggles without a schedule service', async () => {
    const { configuration } = await mount()
    await expect(configuration.update({ enabled: false })).resolves.toBeUndefined()
  })
})

describe('proactive-toggle fallback summary', () => {
  let home: string | undefined
  const previousHome = process.env.DSH_HOME

  afterEach(() => {
    if (home !== undefined) rmSync(home, { recursive: true, force: true })
    home = undefined
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
  })

  function isolateHome(): string {
    home = mkdtempSync(join(tmpdir(), 'proactive-toggle-'))
    process.env.DSH_HOME = home
    return home
  }

  it('records one summary when the fallback changes schedules', async () => {
    const root = isolateHome()
    const { service } = scheduleStub(proactiveTasks())
    const { configuration } = await mount(ctx => { ctx.provide('schedule', service) })
    await configuration.update({ enabled: false })
    const dir = join(root, '.memory', 'users', 'local', 'proactive-agent', 'summary')
    await vi.waitFor(() => { expect(readdirSync(dir)).toHaveLength(1) })
    const [file] = readdirSync(dir)
    expect(file).toMatch(/^\d{4}-\d{2}-\d{2}-toggle-fallback-off-\d{6}\.md$/)
    const body = readFileSync(join(dir, file!), 'utf8')
    expect(body).toContain('enabled: false')
    expect(body).toContain('sched-heartbeat')
    expect(body).toContain('sched-digest')
  })

  it('writes no summary when nothing changed', async () => {
    const root = isolateHome()
    const { service } = scheduleStub([
      { id: 'sched-guardian', title: '记忆守护会话', status: 'active' },
    ])
    const { configuration } = await mount(ctx => { ctx.provide('schedule', service) })
    await configuration.update({ enabled: false })
    await vi.waitFor(() => { expect(service.catalog).toHaveBeenCalled() })
    expect(() => readdirSync(join(root, '.memory', 'users', 'local', 'proactive-agent', 'summary'))).toThrow()
  })

  it('writes no fallback summary while the executor is mounted', async () => {
    const root = isolateHome()
    const applyEnabled = vi.fn(async () => ({ changed: true, paused: ['sched-heartbeat'], resumed: [], skillEnabled: false }))
    const { service } = scheduleStub(proactiveTasks())
    const { configuration } = await mount(ctx => {
      ctx.provide('proactiveAgent', { applyEnabled })
      ctx.provide('schedule', service)
    })
    await configuration.update({ enabled: false })
    await vi.waitFor(() => { expect(applyEnabled).toHaveBeenCalled() })
    expect(() => readdirSync(join(root, '.memory', 'users', 'local', 'proactive-agent', 'summary'))).toThrow()
  })
})

it('keeps its own instance off the generated Settings pages', () => omitsGeneratedPage(ctx => ctx.plugin(HostPlugin)))
