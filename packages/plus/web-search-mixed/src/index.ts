/**
 * Register the mixed fallback search provider in `ctx.web`. Each search resolves the
 * configured primary and fallback registry ids through the seam's provider lookup at call
 * time: the primary serves when it is registered and usable, and the fallback serves when
 * the primary is unregistered, unavailable, or fails. The Plus profile pins this provider
 * as `searchProvider`, with AnySearch primary and the DeepSeek Search API fallback.
 * @module @sparkelf/dsh-web-search-mixed
 */

import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-web'
import { MixedSearchProvider } from './provider.ts'

export { MixedSearchProvider, MIXED_PROVIDER_ID } from './provider.ts'
export type { MixedDelegateIds } from './provider.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'web-search-mixed'

/** The web seam whose registered providers this plugin routes between. */
export const inject = ['web']

/** Plugin config: the delegate registry ids, read fresh for each operation. */
export interface Config {
  /** Registry id of the search provider tried first. Defaults to `anysearch`. */
  primaryId: Volatile<string>
  /** Registry id used when the primary is unregistered, unavailable, or fails. Defaults to `deepseek-search-api`. */
  fallbackId: Volatile<string>
}

export const Config = z.object({
  primaryId: z.string().default('anysearch').volatile(),
  fallbackId: z.string().default('deepseek-search-api').volatile(),
})

/**
 * Register the fallback search provider with `ctx.web` for the lifetime of this plugin.
 * @param ctx - plugin context injecting the web seam.
 * @param config - the delegate ids the next operation resolves.
 */
export function apply(ctx: Context, config: Config): void {
  const provider = new MixedSearchProvider(
    id => ctx.web.getSearchProvider(id),
    () => ({ primaryId: config.primaryId.get(), fallbackId: config.fallbackId.get() }),
    (error) => {
      ctx.logger.warn('web-search-mixed: the primary search provider failed; falling back')
      ctx.logger.warn(error)
    },
  )
  ctx.web.registerSearchProvider(provider)
}
