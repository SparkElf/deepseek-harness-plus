/**
 * Creating a Session and delivering one text prompt to it, from plugin code.
 *
 * This is the same plumbing the workflow plaza's subscription uses, shared so the
 * plaza and the memory quick-config button cannot drift apart:
 *
 * - `sessions.create({})` resolves once the new Session is addressable;
 * - a just-created Session has no scope entry yet, so the prompt goes through
 *   `sessions.using(...)`, which retains (and awaits) the opening, then
 *   `reference.binding.session.prompt([{ type: 'text', text }], 'queue')`;
 * - `uiWorkspace.openSession(id)` is the UI navigation that switches the main area
 *   from a panel page to the Session's Conversation (`sessions.open` is the fallback
 *   for a profile without uiWorkspace).
 *
 * The services are read structurally through `ctx.get`, so a Host upgrade that
 * reshapes a class does not silently change what this file promises, and a test can
 * pass a plain object with a `get` method. The context itself is typed as that one
 * method, so a page holding the plugin context as `unknown` can pass it after a
 * single cast instead of importing the cordis class.
 *
 * @module @sparkelf/dsh-knowledge-base/client/sessionLauncher
 */

 /** The one context method this module reads services through. */
 export interface SessionLauncherContext {
   get?: (name: string) => unknown
 }

/** The narrow slice of the session-controller service this module needs. */
interface SessionsFace {
  create: (options?: { cwd?: string }) => Promise<string>
  /**
   * Retain one Session and run a callback against its reference. This is the only
   * documented way to reach a Session's prompt face from another plugin: `scope()`
   * returns the Agent context of an ALREADY OPENED session, and a just-created one
   * is not in that map yet.
   */
  using: <T>(
    id: string,
    options: { source: string },
    operation: (reference: {
      readonly ready: Promise<unknown>
      readonly binding: {
        readonly session: {
          prompt: (content: unknown[], mode: 'queue' | 'steer') => Promise<{ ok: boolean }>
        }
      }
      release: () => void
    }) => Promise<T>,
  ) => Promise<T>
  open?: (id: string) => void
}

/** The three operations a "new conversation with a first message" flow needs. */
export interface SessionLauncher {
  /** Create a Session in the current workspace; resolves its id. */
  readonly createSession: () => Promise<string>
  /** Send one text prompt into an existing Session; resolves false when refused. */
  readonly sendPrompt: (sessionId: string, text: string) => Promise<boolean>
  /** Focus a Session in the main area; absent when the Host offers no navigation. */
  readonly openSession?: (sessionId: string) => void
}

/**
 * Build the launcher from the client services this plugin can reach.
 *
 * A missing `sessions` service is not a load-time error: `createSession` throws a
 * named failure and `sendPrompt` answers false, so each caller reports the refusal
 * in its own surface instead of the whole plugin failing to mount.
 *
 * @param ctx - client context carrying `sessions` and `uiWorkspace`; undefined reads
 *   as "no services", which the operations report instead of throwing at load.
  * @returns the launcher; `openSession` is absent only when neither service offers it.
  */
 export function createSessionLauncher(ctx: SessionLauncherContext | undefined): SessionLauncher {
   const sessions = ctx?.get?.('sessions') as SessionsFace | undefined
   const uiWorkspace = ctx?.get?.('uiWorkspace') as
     | { openSession?: (sessionId: string) => void }
     | undefined
  return {
    createSession: async (): Promise<string> => {
      if (sessions === undefined) throw new Error('sessions service unavailable')
      return sessions.create({})
    },
    sendPrompt: async (sessionId: string, text: string): Promise<boolean> => {
      if (sessions === undefined) return false
      // `using` releases the reference even when the send throws.
      try {
        return await sessions.using(sessionId, { source: 'controllerOperation' }, async reference => {
          await reference.ready
          const result = await reference.binding.session.prompt([{ type: 'text', text }], 'queue')
          return result.ok === true
        })
      } catch {
        // A refused or unaddressable Session is a false answer, not a page error.
        return false
      }
    },
    // `sessions.open` is not a navigation API (it does not exist on the service);
    // `uiWorkspace.openSession` is the UI action that switches the main area from a
    // panel page to the Session's Conversation. Fall back only when uiWorkspace is
    // absent, so a profile without it still completes its flow.
    ...(uiWorkspace?.openSession === undefined
      ? (sessions?.open === undefined ? {} : { openSession: (id: string) => { sessions.open?.(id) } })
      : { openSession: (id: string) => { uiWorkspace.openSession?.(id) } }),
  }
}
