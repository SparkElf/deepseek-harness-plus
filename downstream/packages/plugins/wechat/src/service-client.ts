/**
 * The HTTP client for the Windows-side WeChatFerry bridge service. The plugin
 * dials OUT (long-poll inbound, POST outbound); the service never reaches into
 * WSL. `fetch` is injectable so tests run the whole client against a mock.
 * @module @sparkelf/dsh-wechat/service-client
 */
import type { ContactInfo, EventsPage, GroupInfo, QuoteTarget, SendResult, ServiceStatus } from './protocol.ts'

/** The structural fetch face the client needs; Node's global fetch satisfies it. */
export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>

/** A classified service failure; `code` drives the bridge state machine. */
export class ServiceError extends Error {
  constructor(
    message: string,
    readonly code: 'network' | 'http' | 'service' | 'timeout',
    readonly status?: number,
  ) {
    super(message)
    this.name = 'ServiceError'
  }
}

/** Client construction inputs; endpoint and token are read live per request. */
export interface ServiceClientOptions {
  baseUrl: () => string
  token: () => string
  fetch?: FetchLike
  /** Per-request deadline for short calls; long-poll adds its own grace. */
  timeoutMs?: number
}

/** One typed client over the bridge service contract (windows/README.md). */
export class WeChatServiceClient {
  private readonly fetchImpl: FetchLike
  private readonly timeoutMs: number

  constructor(private readonly options: ServiceClientOptions) {
    this.fetchImpl = options.fetch ?? ((url, init) => fetch(url, init))
    this.timeoutMs = options.timeoutMs ?? 15000
  }

  private async request<T>(path: string, init?: { method?: string; body?: unknown; timeoutMs?: number; signal?: AbortSignal }): Promise<T> {
    const base = this.options.baseUrl().replace(/\/+$/u, '')
    if (base === '') throw new ServiceError('WeChatFerry endpoint is not configured', 'service')
    const controller = new AbortController()
    const deadline = init?.timeoutMs ?? this.timeoutMs
    const timer = setTimeout(() => { controller.abort() }, deadline)
    const onOuterAbort = (): void => { controller.abort() }
    init?.signal?.addEventListener('abort', onOuterAbort, { once: true })
    try {
      const response = await this.fetchImpl(base + path, {
        method: init?.method ?? 'GET',
        headers: {
          'content-type': 'application/json',
          ...this.options.token() === '' ? {} : { authorization: `Bearer ${this.options.token()}` },
        },
        ...init?.body === undefined ? {} : { body: JSON.stringify(init.body) },
        signal: controller.signal,
      })
      if (!response.ok) {
        const text = await response.text().catch(() => '')
        throw new ServiceError(`bridge service HTTP ${String(response.status)}: ${text.slice(0, 200)}`, 'http', response.status)
      }
      return await response.json() as T
    } catch (error) {
      if (error instanceof ServiceError) throw error
      if (controller.signal.aborted && init?.signal?.aborted !== true) {
        throw new ServiceError(`bridge service request timed out after ${String(deadline)}ms`, 'timeout')
      }
      throw new ServiceError(`bridge service unreachable: ${error instanceof Error ? error.message : String(error)}`, 'network')
    } finally {
      clearTimeout(timer)
      init?.signal?.removeEventListener('abort', onOuterAbort)
    }
  }

  /** Read the service status (versions, login, kill switch). */
  status(signal?: AbortSignal): Promise<ServiceStatus> {
    return this.request<ServiceStatus>('/status', { signal })
  }

  /** List the group chats the service can see. */
  groups(signal?: AbortSignal): Promise<GroupInfo[]> {
    return this.request<GroupInfo[]>('/groups', { signal })
  }

  /** List the personal contacts the service can see. */
  async contacts(signal?: AbortSignal): Promise<ContactInfo[]> {
    const response = await this.request<{ contacts?: unknown }>('/contacts', { signal })
    if (!Array.isArray(response?.contacts)) throw new ServiceError('bridge service /contacts returned no contacts array', 'service')
    return response.contacts.filter((row): row is ContactInfo =>
      typeof row === 'object' && row !== null
      && typeof (row as { wxid?: unknown }).wxid === 'string'
      && typeof (row as { name?: unknown }).name === 'string')
  }

  /** Fetch the login QR image (base64) while the account is logged out. */
  loginQr(signal?: AbortSignal): Promise<{ qrBase64: string }> {
    return this.request<{ qrBase64: string }>('/login/qr', { signal })
  }

  /** Long-poll queued inbound events; the server holds up to `timeoutMs`. */
  pollEvents(cursor: string, timeoutMs: number, signal?: AbortSignal): Promise<EventsPage> {
    const query = `cursor=${encodeURIComponent(cursor)}&timeout=${String(timeoutMs)}`
    return this.request<EventsPage>(`/events?${query}`, { timeoutMs: timeoutMs + 10000, signal })
  }

  /** Send one group text, optionally @-mentioning wxids or quoting the latest message. */
  send(request: { roomId: string; text: string; atWxids?: string[]; quote?: QuoteTarget }, signal?: AbortSignal): Promise<SendResult> {
    return this.request<SendResult>('/send', { method: 'POST', body: request, signal })
  }

  /** Set the service-side hard kill switch. */
  async kill(enabled: boolean): Promise<void> {
    await this.request<{ ok: boolean }>('/kill', { method: 'POST', body: { enabled } })
  }
}
