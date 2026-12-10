/**
 * Cordis-compliant service seam for fake Host contexts.
 *
 * `apply` resolves optional services through `ctx.get(name)` (workspaceRegistry,
 * sessionPersistence, schedule, subagents) and publishes its own through
 * `ctx.provide(name, value)`. A fake context without those two methods throws
 * `ctx.get is not a function` before any route is registered, so every harness
 * that drives `apply` needs this seam.
 *
 * The contract mirrors cordis: `get` answers the current value or undefined for
 * an unknown/unavailable service; `provide` installs a value and returns a
 * disposer that removes it again. Tests that need a service present can seed it
 * through `initial` or call `ctx.provide` themselves.
 */

/** One fake context's service registry, shaped like the cordis reflect seam. */
export interface FakeContextServices {
  get(name: string): unknown
  provide(name: string, value?: unknown): () => void
}

/** Build a get/provide pair backed by an in-memory service map. */
export function fakeContextServices(initial: Readonly<Record<string, unknown>> = {}): FakeContextServices {
  const services = new Map<string, unknown>(Object.entries(initial))
  return {
    get(name: string): unknown {
      return services.get(name)
    },
    provide(name: string, value?: unknown): () => void {
      services.set(name, value)
      return () => {
        services.delete(name)
      }
    },
  }
}