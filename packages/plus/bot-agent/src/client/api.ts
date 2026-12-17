/**
 * Bot-agent API client: same-origin fetch over the host route family. The host
 * owns the trust fence; this half only calls the shared method names.
 *
 * @module @sparkelf/dsh-bot-agent/client/api
 */
import {
  BOT_API, BOT_API_PREFIX,
  type BotCompositionWire, type BotDispatchWire, type BotDraftWire, type BotSuperReinitWire, type BotWire,
  type MemoryTaskDraftWire, type MemoryTaskWire,
} from '../api.ts'

/** One thrown API error carrying the host's message. */
export class BotApiError extends Error {}

/** Resolve one method against the document base, so a path-prefixed deployment keeps the route. */
function routeUrl(method: string): string {
  const base = typeof document === 'undefined' ? 'http://localhost/' : document.baseURI
  const prefix = BOT_API_PREFIX.startsWith('/') ? BOT_API_PREFIX.slice(1) : BOT_API_PREFIX
  return new URL(`${prefix}/${method}`, base.endsWith('/') ? base : `${base}/`).href
}

/** Bot CRUD client. */
export class BotApi {
  /** Every bot, built-in first. */
  async list(): Promise<BotWire[]> {
    return (await this.request<{ bots: BotWire[] }>(BOT_API.list)).bots
  }

  /** Create a custom bot. */
  async create(draft: BotDraftWire): Promise<BotWire> {
    return (await this.request<{ bot: BotWire }>(BOT_API.create, draft)).bot
  }

  /** Update a bot's editable fields. */
  async update(id: string, draft: BotDraftWire): Promise<BotWire> {
    return (await this.request<{ bot: BotWire }>(BOT_API.update, { id, ...draft })).bot
  }

  /** Delete a custom bot; the host refuses the built-in. */
  async remove(id: string): Promise<void> {
    await this.request<{ ok: boolean }>(BOT_API.delete, { id })
  }

  /** The read-only tool/skill surface of one bot, or of a marketplace template. */
  async composition(body: { id?: string; templateId?: string }): Promise<BotCompositionWire> {
    return (await this.request<{ composition: BotCompositionWire }>(BOT_API.composition, body)).composition
  }

  /** Spawn one bot subagent inside the given session; the child reports back to it. */
  async dispatch(body: { sessionId: string; botId: string; text: string }): Promise<BotDispatchWire> {
    return await this.request<BotDispatchWire>(BOT_API.dispatch, body)
  }

  /** Reinitialize the dedicated super-assistant session: the host archives it and creates a fresh greeted one. */
  async superReinit(): Promise<BotSuperReinitWire> {
    return await this.request<BotSuperReinitWire>(BOT_API.superReinit)
  }

  /** Every memory task: read-only built-ins first, then user tasks. */
  async listMemoryTasks(): Promise<MemoryTaskWire[]> {
    return (await this.request<{ tasks: MemoryTaskWire[] }>(BOT_API.memoryTaskList)).tasks
  }

  /** Create one user memory task. */
  async createMemoryTask(draft: MemoryTaskDraftWire): Promise<MemoryTaskWire> {
    return (await this.request<{ task: MemoryTaskWire }>(BOT_API.memoryTaskCreate, draft)).task
  }

  /** Update one user memory task; the host syncs bound automation tasks. */
  async updateMemoryTask(id: string, draft: MemoryTaskDraftWire): Promise<MemoryTaskWire> {
    return (await this.request<{ task: MemoryTaskWire }>(BOT_API.memoryTaskUpdate, { id, ...draft })).task
  }

  /** Delete one user memory task; the host unbinds it and cleans its automations. */
  async deleteMemoryTask(id: string): Promise<void> {
    await this.request<{ ok: boolean }>(BOT_API.memoryTaskDelete, { id })
  }

  /** Copy one memory task into a new editable user task. */
  async copyMemoryTask(id: string): Promise<MemoryTaskWire> {
    return (await this.request<{ task: MemoryTaskWire }>(BOT_API.memoryTaskCopy, { id })).task
  }

  /** Install one built-in market task into a local editable copy. */
  async installMemoryTask(id: string): Promise<MemoryTaskWire> {
    return (await this.request<{ task: MemoryTaskWire }>(BOT_API.memoryTaskInstall, { id })).task
  }

  private async request<T>(method: string, body?: unknown): Promise<T> {
    const response = await fetch(routeUrl(method), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    })
    let parsed: unknown
    try { parsed = await response.json() } catch { parsed = undefined }
    if (!response.ok) {
      const reported = typeof parsed === 'object' && parsed !== null && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : ''
      throw new BotApiError(reported === '' ? `HTTP ${String(response.status)}` : reported)
    }
    return parsed as T
  }
}
