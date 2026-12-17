/**
 * Durable memory task operations shared by the HTTP routes and the model-facing
 * memory-task tools: listing, creating, updating, deleting, copying, and
 * installing one built-in market task into a local editable copy.
 *
 * The `memory_tasks` storage domain is authoritative. When `memoryTasksDir` is
 * configured (the team profile points it at a directory on the persistent
 * volume), every local (non-built-in) task is also written there as one JSON
 * file per task so a profile rebuild can restore local installs; boot hydrates
 * files that are missing from the domain while keeping stored domain rows
 * authoritative.
 *
 * @module @sparkelf/dsh-bot-agent/memory-task-service
 */
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { MemoryTaskDraftWire, MemoryTaskWire } from './api.ts'
import {
  BUILTIN_MEMORY_TASKS,
  cloneMemoryTask,
  newMemoryTaskId,
  normalizeMemoryTaskDraft,
} from './memory-tasks.ts'
import {
  memoryTaskSchema,
  type MemoryTask,
  type MemoryTaskId,
  type memoryTasksDomain,
} from './storage.ts'

/** One failed memory task operation, carrying the HTTP status the route answers. */
export class MemoryTaskError extends Error {
  /** HTTP status code the route reports. */
  readonly status: number

  /**
   * @param status - HTTP status code the route reports.
   * @param message - caller-facing failure message.
   */
  constructor(status: number, message: string) {
    super(message)
    this.name = 'MemoryTaskError'
    this.status = status
  }
}

/** Dependencies of the memory task service. */
export interface MemoryTaskServiceOptions {
  /** The open `memory_tasks` domain. */
  readonly domain: Domain<typeof memoryTasksDomain>
  /** Optional durable directory holding one JSON file per local task. */
  readonly mirrorDir?: string | undefined
  /** Sync one updated local task onto the automation tasks of bots bound to it. */
  readonly syncTaskBoundBots: (task: MemoryTask) => Promise<void>
  /** Unbind a deleted task from every bot and remove its automation tasks. */
  readonly removeTaskEverywhere: (task: MemoryTask) => Promise<void>
  /** Logger for unreadable mirror files; absent keeps failures silent. */
  readonly warn?: ((message: string, error?: unknown) => void) | undefined
}

/** Operations over the memory task domain. */
export interface MemoryTaskService {
  /** Every memory task, built-in first then local tasks by creation order. */
  list(): MemoryTask[]
  /** Validate and persist one new user memory task. */
  create(body: unknown): Promise<MemoryTask>
  /** Update one local memory task and sync its bound automations. */
  update(body: unknown): Promise<MemoryTask>
  /** Delete one local memory task, unbind it, and remove its automations. */
  remove(id: unknown): Promise<void>
  /** Copy one task into a new local editable task. */
  copy(id: unknown): Promise<MemoryTask>
  /** Install one built-in market task as a local copy, idempotently. */
  install(id: unknown): Promise<{ readonly task: MemoryTask; readonly created: boolean }>
  /** Restore local tasks from the configured mirror directory when the domain lacks them. */
  hydrate(): Promise<void>
}

/** One required string field. */
function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') throw new MemoryTaskError(400, `missing ${field}`)
  return value
}

/** Sort tasks built-in first, then by creation order. */
function listSorted(domain: Domain<typeof memoryTasksDomain>): MemoryTask[] {
  return [...domain.table('tasks').entries()].map(([, task]) => task)
    .sort((a, b) => Number(b.builtin) - Number(a.builtin) || a.createdAt - b.createdAt)
}

/** Safe mirror filename for one task id. */
function mirrorFile(dir: string, id: string): string {
  return join(dir, `${encodeURIComponent(id)}.json`)
}

/**
 * Create the shared memory task service over one opened domain.
 * @param options - domain, optional mirror directory, automation hooks, and logger.
 * @returns the service routes and tools call.
 */
export function createMemoryTaskService(options: MemoryTaskServiceOptions): MemoryTaskService {
  const { domain, mirrorDir } = options
  const table = domain.table('tasks')

  const writeMirror = async (task: MemoryTask): Promise<void> => {
    if (mirrorDir === undefined || task.builtin) return
    try {
      await mkdir(mirrorDir, { recursive: true, mode: 0o700 })
      const target = mirrorFile(mirrorDir, task.id)
      const staged = `${target}.${String(process.pid)}.${String(Date.now())}.tmp`
      await writeFile(staged, `${JSON.stringify(task, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      await rename(staged, target)
    } catch (error) {
      options.warn?.(`bot-agent: memory task mirror write for '${task.id}' failed`, error)
    }
  }
  const removeMirror = async (id: string): Promise<void> => {
    if (mirrorDir === undefined) return
    try {
      await rm(mirrorFile(mirrorDir, id), { force: true })
    } catch (error) {
      options.warn?.(`bot-agent: memory task mirror file for '${id}' was not removed`, error)
    }
  }

  const list = (): MemoryTask[] => listSorted(domain)

  const create = async (body: unknown): Promise<MemoryTask> => {
    const draft = normalizeMemoryTaskDraft(body as MemoryTaskDraftWire)
    const task = memoryTaskSchema.parse({
      ...draft,
      id: newMemoryTaskId(),
      builtin: false,
      createdAt: Date.now(),
    }) as MemoryTask
    await table.put(task.id, task)
    await writeMirror(task)
    return task
  }

  const update = async (body: unknown): Promise<MemoryTask> => {
    const raw = body as Record<string, unknown>
    const id = brandString<MemoryTaskId>(requireString(raw.id, 'id'))
    const existing = table.get(id)
    if (existing === undefined) throw new MemoryTaskError(404, 'unknown memory task')
    if (existing.builtin) {
      throw new MemoryTaskError(403, 'builtin memory tasks are read-only; copy it to edit')
    }
    const draft = normalizeMemoryTaskDraft({ ...existing, ...raw } as unknown as MemoryTaskDraftWire)
    const next = memoryTaskSchema.parse({
      ...existing,
      ...draft,
      id: existing.id,
      builtin: false,
      ...existing.installedFrom === undefined ? {} : { installedFrom: existing.installedFrom },
      createdAt: existing.createdAt,
      updatedAt: Date.now(),
    }) as MemoryTask
    await table.put(next.id, next)
    await options.syncTaskBoundBots(next)
    await writeMirror(next)
    return next
  }

  const remove = async (idValue: unknown): Promise<void> => {
    const id = brandString<MemoryTaskId>(requireString(idValue, 'id'))
    const existing = table.get(id)
    if (existing === undefined) throw new MemoryTaskError(404, 'unknown memory task')
    if (existing.builtin) throw new MemoryTaskError(403, 'builtin memory tasks are read-only')
    await table.delete(id)
    await options.removeTaskEverywhere(existing)
    await removeMirror(id)
  }

  const copy = async (idValue: unknown): Promise<MemoryTask> => {
    const id = brandString<MemoryTaskId>(requireString(idValue, 'id'))
    const source = table.get(id)
    if (source === undefined) throw new MemoryTaskError(404, 'unknown memory task')
    const sourceCopy = cloneMemoryTask(source)
    const task = memoryTaskSchema.parse({
      id: newMemoryTaskId(),
      name: sourceCopy.name,
      kind: sourceCopy.kind,
      dims: sourceCopy.dims,
      types: sourceCopy.types,
      prompt: sourceCopy.prompt,
      trigger: sourceCopy.trigger,
      enabled: sourceCopy.enabled,
      builtin: false,
      createdAt: Date.now(),
    }) as MemoryTask
    await table.put(task.id, task)
    await writeMirror(task)
    return task
  }

  const install = async (idValue: unknown): Promise<{ readonly task: MemoryTask; readonly created: boolean }> => {
    const id = requireString(idValue, 'id')
    const storedSource = table.get(brandString<MemoryTaskId>(id))
    const catalogSource = BUILTIN_MEMORY_TASKS.find(task => task.id === id)
    const source = storedSource ?? catalogSource
    if (source === undefined) throw new MemoryTaskError(404, 'unknown memory task')
    if (!source.builtin) throw new MemoryTaskError(400, 'only built-in market tasks can be installed')
    const existing = [...table.entries()].map(([, task]) => task)
      .find(task => !task.builtin && task.installedFrom === source.id)
    if (existing !== undefined) return { task: existing, created: false }
    const sourceCopy = cloneMemoryTask(source as MemoryTaskWire)
    const task = memoryTaskSchema.parse({
      id: newMemoryTaskId(),
      name: sourceCopy.name,
      kind: sourceCopy.kind,
      dims: sourceCopy.dims,
      types: sourceCopy.types,
      prompt: sourceCopy.prompt,
      trigger: sourceCopy.trigger,
      enabled: true,
      builtin: false,
      installedFrom: source.id,
      createdAt: Date.now(),
    }) as MemoryTask
    await table.put(task.id, task)
    await writeMirror(task)
    return { task, created: true }
  }

  const hydrate = async (): Promise<void> => {
    if (mirrorDir === undefined) return
    let names: string[]
    try {
      names = await readdir(mirrorDir)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT') return
      options.warn?.(`bot-agent: memory task mirror directory '${mirrorDir}' is unreadable`, error)
      return
    }
    for (const name of names.filter(entry => entry.endsWith('.json')).sort()) {
      try {
        const raw = await readFile(join(mirrorDir, name), 'utf8')
        const parsed = memoryTaskSchema.parse(JSON.parse(raw) as unknown)
        if (parsed.builtin) continue
        if (table.get(parsed.id) !== undefined) continue
        const task = parsed as MemoryTask
        await table.put(task.id, task)
      } catch (error) {
        options.warn?.(`bot-agent: memory task mirror file '${name}' is invalid and was skipped`, error)
      }
    }
  }

  return { list, create, update, remove, copy, install, hydrate }
}
