/**
 * Memory task market install, durable mirror, and model-tool disclosure:
 * installing a built-in market task creates one local copy, repeated installs
 * reuse it, copies do not inherit the installation source, the optional
 * memoryTasksDir mirror restores local tasks on a fresh domain, and every
 * memory-task tool carries the hidden `memory-task` group declaration that the
 * memory-task skill's sections reference unlocks.
 */
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { callRoute, harness } from './harness.ts'
import type { MemoryTaskWire } from '../src/api.ts'
import { MEMORY_TASK_TOOL_DISCLOSURE, MEMORY_TASK_TOOL_GROUP } from '../src/memory-task-tools.ts'
import { BUILTIN_MEMORY_TASKS } from '../src/memory-tasks.ts'

let ctx: Context
let routes: WebRoute[]
const tempDirs: string[] = []

beforeEach(async () => { ({ ctx, routes } = await harness()) })
afterEach(async () => {
  await ctx.fiber.dispose()
  for (const dir of tempDirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

/** Create one temporary mirror directory tracked for cleanup. */
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'bot-agent-memory-tasks-'))
  tempDirs.push(dir)
  return dir
}

describe('memory task market install', () => {
  it('installs a built-in as one local copy and reuses it on repeated install', async () => {
    const first = await callRoute(routes, 'memory-task-install', { id: 'memory-guardian' })
    expect(first.status).toBe(200)
    const task = first.json.task as MemoryTaskWire
    expect(task).toMatchObject({
      builtin: false,
      installedFrom: 'memory-guardian',
      name: '记忆守护（整理）',
      description: BUILTIN_MEMORY_TASKS.find(item => item.id === 'memory-guardian')?.description,
      kind: 'organize',
      enabled: true,
    })
    expect(task.description).not.toBe('')
    expect(task.id).toMatch(/^task-/)
    expect(first.json.created).toBe(true)

    const second = await callRoute(routes, 'memory-task-install', { id: 'memory-guardian' })
    expect(second.status).toBe(200)
    expect(second.json.created).toBe(false)
    expect((second.json.task as MemoryTaskWire).id).toBe(task.id)

    const list = (await callRoute(routes, 'memory-task-list')).json.tasks as MemoryTaskWire[]
    expect(list.filter(item => item.installedFrom === 'memory-guardian')).toHaveLength(1)
    expect(list.find(item => item.id === 'memory-guardian')?.builtin).toBe(true)
  })

  it('copies without inheriting installedFrom and refuses installing a local task', async () => {
    const installed = (await callRoute(routes, 'memory-task-install', { id: 'proactive-14' })).json.task as MemoryTaskWire
    const copied = await callRoute(routes, 'memory-task-copy', { id: installed.id })
    expect(copied.status).toBe(200)
    expect(copied.json.task).toMatchObject({
      builtin: false, name: installed.name, description: installed.description,
    })
    expect((copied.json.task as MemoryTaskWire).installedFrom).toBeUndefined()
    expect((copied.json.task as MemoryTaskWire).description).toBe(installed.description)
    expect((await callRoute(routes, 'memory-task-install', { id: installed.id })).status).toBe(400)
    expect((await callRoute(routes, 'memory-task-install', { id: 'nope' })).status).toBe(404)
  })
})

describe('memoryTasksDir durable mirror', () => {
  it('writes local tasks as JSON files, restores them on a fresh domain, and deletes on remove', async () => {
    await ctx.fiber.dispose()
    const dir = await tempDir()
    const booted = await harness(undefined, { memoryTasksDir: dir })
    ctx = booted.ctx
    routes = booted.routes

    const created = (await callRoute(routes, 'memory-task-create', {
      name: '镜像任务', description: '镜像任务的一句话介绍', kind: 'organize', dims: [], types: ['fact'], prompt: '整理事实',
    })).json.task as MemoryTaskWire
    const installed = (await callRoute(routes, 'memory-task-install', { id: 'proactive-a1' })).json.task as MemoryTaskWire
    const files = (await readdir(dir)).filter(name => name.endsWith('.json')).sort()
    expect(files).toEqual([`${created.id}.json`, `${installed.id}.json`].sort())
    const persisted = JSON.parse(await readFile(join(dir, `${installed.id}.json`), 'utf8')) as MemoryTaskWire
    expect(persisted).toMatchObject({
      id: installed.id,
      installedFrom: 'proactive-a1',
      builtin: false,
      description: BUILTIN_MEMORY_TASKS.find(item => item.id === 'proactive-a1')?.description,
    })
    const persistedCreated = JSON.parse(await readFile(join(dir, `${created.id}.json`), 'utf8')) as MemoryTaskWire
    expect(persistedCreated.description).toBe('镜像任务的一句话介绍')

    // A fresh domain over the same directory hydrates the local tasks on boot.
    await ctx.fiber.dispose()
    const restored = await harness(undefined, { memoryTasksDir: dir })
    ctx = restored.ctx
    routes = restored.routes
    const list = (await callRoute(routes, 'memory-task-list')).json.tasks as MemoryTaskWire[]
    expect(list.find(item => item.id === created.id)).toMatchObject({
      name: '镜像任务', description: '镜像任务的一句话介绍', builtin: false,
    })
    expect(list.find(item => item.id === installed.id)).toMatchObject({
      installedFrom: 'proactive-a1', builtin: false, description: installed.description,
    })

    await callRoute(routes, 'memory-task-delete', { id: created.id })
    expect((await readdir(dir)).includes(`${created.id}.json`)).toBe(false)
  })
})

describe('memory-task model tools', () => {
  const toolNames = [
    'memory_task_list', 'memory_task_create', 'memory_task_update', 'memory_task_delete',
    'memory_task_copy', 'memory_task_install', 'memory_task_bind',
  ]

  it('registers every tool hidden under the memory-task group', () => {
    const definitions = ctx.tools.getAll()
    for (const name of toolNames) {
      const definition = definitions.find(tool => tool.name === name) as ToolDefinition | undefined
      expect(definition, name).toBeDefined()
      expect(definition!.group).toBe(MEMORY_TASK_TOOL_GROUP)
      expect(definition!.disclosure).toEqual(MEMORY_TASK_TOOL_DISCLOSURE)
      expect(definition!.disclosure).toEqual({ default: 'hidden', unlockBy: ['skill:memory-task'] })
    }
  })

  const toolByName = (name: string): ToolDefinition => ctx.tools.getAll().find(tool => tool.name === name)!

  it('lists, installs, copies, and binds tasks through the tool definitions', async () => {
    const byName = toolByName
    const exec = {} as never
    const listed = await byName('memory_task_list').execute({ scope: 'local' }, exec) as { count: number; tasks: MemoryTaskWire[] }
    expect(listed.count).toBe(0)

    const installed = await byName('memory_task_install').execute({ id: 'memory-guardian' }, exec) as { task: MemoryTaskWire; created: boolean }
    expect(installed.created).toBe(true)
    expect(installed.task.installedFrom).toBe('memory-guardian')
    expect(installed.task.description).toContain('整理本智能体的记忆库')

    const copied = await byName('memory_task_copy').execute({ id: installed.task.id }, exec) as { task: MemoryTaskWire }
    expect(copied.task.builtin).toBe(false)
    expect(copied.task.installedFrom).toBeUndefined()
    expect(copied.task.description).toBe(installed.task.description)

    const bound = await byName('memory_task_bind').execute({
      botId: 'bot-super', add: [installed.task.id],
    }, exec) as { botId: string; taskIds: string[] }
    expect(bound.botId).toBe('bot-super')
    expect(bound.taskIds).toContain(installed.task.id)

    await expect(byName('memory_task_bind').execute({
      botId: 'bot-super', add: ['memory-guardian'],
    }, exec)).rejects.toThrow(/install it locally/)
  })
  it('creates and updates a task with a one-line description through the model tools', async () => {
    const exec = {} as never
    const created = await toolByName('memory_task_create').execute({
      name: '自定义整理', description: '  一句话介绍  ', kind: 'organize', types: ['fact'], prompt: '整理事实',
    }, exec) as { task: MemoryTaskWire }
    expect(created.task.description).toBe('一句话介绍')
    const updated = await toolByName('memory_task_update').execute({
      id: created.task.id, description: '更新的介绍',
    }, exec) as { task: MemoryTaskWire }
    expect(updated.task.description).toBe('更新的介绍')
    const kept = await toolByName('memory_task_update').execute({
      id: created.task.id, name: '改名',
    }, exec) as { task: MemoryTaskWire }
    expect(kept.task.description).toBe('更新的介绍')
  })
})
