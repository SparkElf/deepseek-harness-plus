/**
 * The fallback search provider: runs the primary registered backend and falls back to the
 * fallback backend when the primary is unregistered, unavailable, or fails. Cancellation is
 * the caller's decision and is never retried.
 * @module @sparkelf/dsh-web-search-mixed/provider
 */

import { WebError } from '@deepseek-ai/dsh-web'
import type { WebSearchProvider, WebSearchRequest, WebSearchResult } from '@deepseek-ai/dsh-web'

/** Stable provider id selected through `ctx.web`. */
export const MIXED_PROVIDER_ID = 'anysearch-deepseek'

/** The delegate registry ids one operation resolves. */
export interface MixedDelegateIds {
  /** Registry id of the search provider tried first. */
  readonly primaryId: string
  /** Registry id of the search provider used when the primary cannot serve the search. */
  readonly fallbackId: string
}

/**
 * A search provider that routes each search to the primary registered provider and falls
 * back to the fallback registered provider. Delegates are resolved by id through the seam's
 * lookup at call time, so mounting or disposing a delegate changes the next search without
 * re-registering this provider.
 */
export class MixedSearchProvider implements WebSearchProvider {
  readonly id = MIXED_PROVIDER_ID
  /** Picker description: what this provider suits and what it costs or cannot do. */
  readonly description: NonNullable<WebSearchProvider['description']> = {
    en: 'Tries the primary search provider first and falls back to the fallback provider when the primary is unregistered, unavailable, or fails. A cancelled search is never retried.',
    zh: '先尝试主搜索提供方，主提供方未注册、不可用或失败时回落到备用提供方。已取消的搜索不会重试。',
  }

  /**
   * @param lookup - the seam's search-provider lookup, resolving a registry id to the live provider.
   * @param resolveIds - the delegate ids for the NEXT operation, snapshotted once at each operation's
   *   entry so one search never mixes two config sections.
   * @param reportFallback - reports a primary search failure before the fallback attempt; the seam
   *   surfaces the fallback's own failure when it also fails.
   */
  constructor(
    private readonly lookup: (id: string) => WebSearchProvider | undefined,
    private readonly resolveIds: () => MixedDelegateIds,
    private readonly reportFallback: (error: unknown) => void,
  ) {}

  /** Usable when either delegate is registered and usable; a cheap local check. */
  available(): boolean {
    const { primaryId, fallbackId } = this.resolveIds()
    return this.lookup(primaryId)?.available() === true || this.lookup(fallbackId)?.available() === true
  }

  /**
   * Whether a search for a model request on this route has a credential through either delegate:
   * the primary when it is usable and ready, otherwise the fallback when it is usable.
   * @param llmProvider - the provider route id of the model request, when known.
   * @returns false only when no usable delegate can authenticate that request's searches.
   */
  async ready(llmProvider: string | undefined): Promise<boolean> {
    const { primaryId, fallbackId } = this.resolveIds()
    const primary = this.lookup(primaryId)
    if (primary !== undefined && primary.available() && (await primary.ready?.(llmProvider) ?? true)) return true
    const fallback = fallbackId === primaryId ? undefined : this.lookup(fallbackId)
    if (fallback === undefined || !fallback.available()) return false
    return (await fallback.ready?.(llmProvider)) ?? true
  }

  /**
   * Run one search through the primary delegate, falling back when it is unregistered,
   * unavailable, or fails. A cancellation propagates without a fallback attempt; when both
   * delegates fail, the fallback's error propagates.
   * @param request - the query and optional result limit, forwarded unchanged.
   * @param signal - optional cancellation signal forwarded to the delegate that runs.
   * @returns the serving delegate's result.
   */
  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    const { primaryId, fallbackId } = this.resolveIds()
    const primary = this.lookup(primaryId)
    let primaryFailure: unknown
    if (primary !== undefined && primary.available()) {
      try {
        return await primary.search(request, signal)
      } catch (error) {
        // Cancellation is the caller's decision, not a provider failure: never retry it.
        if (signal?.aborted === true) throw error
        if (error instanceof WebError && error.code === 'WEB_ABORTED') throw error
        primaryFailure = error
        this.reportFallback(error)
      }
    }
    // An identical fallback id names the provider that just failed; there is no second backend.
    const fallback = fallbackId === primaryId ? undefined : this.lookup(fallbackId)
    if (fallback === undefined || !fallback.available()) {
      throw new WebError(
        `web search cannot run: primary provider "${primaryId}" is unregistered, unavailable, or failed, and fallback provider "${fallbackId}" is not usable`,
        'WEB_PROVIDER_UNAVAILABLE',
        primaryFailure === undefined ? undefined : { cause: primaryFailure },
      )
    }
    return await fallback.search(request, signal)
  }
}
