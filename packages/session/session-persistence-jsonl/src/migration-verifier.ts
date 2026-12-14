/** Isolated worker operations for JSONL generations: verification and large cold-read decoding. */

import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import type { WorkerOptions } from 'node:worker_threads'
import { SessionFormatUnsupportedError, SessionPersistenceCorruptionError } from '@deepseek-ai/dsh-session-persistence'
import type { JsonlCompression } from './format.ts'
import type { DecodedJsonlCurrent, JsonlColdDecodeStage, JsonlExpectedPrefix, JsonlVerifiedGeneration } from './generation.ts'

interface VerificationRequest {
  readonly path: string
  readonly compression: JsonlCompression
  readonly expectedId: string
  readonly expectedEventCount: number
  readonly expectedPrefix?: JsonlExpectedPrefix
}

interface DecodeRequest {
  readonly kind: 'decode'
  readonly path: string
  readonly compression: JsonlCompression
  readonly expectedId: string
}

type WorkerRequest = VerificationRequest | DecodeRequest

type WorkerFailure = {
  readonly ok: false
  readonly message: string
  readonly stack?: string
  readonly name?: string
  readonly code?: string
  readonly stage?: JsonlColdDecodeStage
}

type WorkerResponse<T> =
  | { readonly ok: true; readonly result: T }
  | WorkerFailure

/** Process-wide memory bound for full-generation verification isolates. */
const MAX_CONCURRENT_VERIFIERS = 2

class VerificationScheduler {
  private active = 0
  private readonly waiting: Array<{ grant(): void }> = []

  async run<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const permit = this.acquire(signal)
    if (permit !== undefined) await permit
    try {
      signal?.throwIfAborted()
      return await operation()
    } finally {
      this.release()
    }
  }

  private acquire(signal?: AbortSignal): Promise<void> | undefined {
    signal?.throwIfAborted()
    if (this.active < MAX_CONCURRENT_VERIFIERS) {
      this.active += 1
      return
    }
    return new Promise<void>((resolve, reject) => {
      const waiter = {
        grant: (): void => {
          signal?.removeEventListener('abort', abort)
          resolve()
        },
      }
      const abort = (): void => {
        const index = this.waiting.indexOf(waiter)
        this.waiting.splice(index, 1)
        reject(verifierAbortError(signal))
      }
      this.waiting.push(waiter)
      signal?.addEventListener('abort', abort, { once: true })
    })
  }

  private release(): void {
    const next = this.waiting.shift()
    if (next === undefined) {
      this.active -= 1
      return
    }
    next.grant()
  }
}

const verificationScheduler = new VerificationScheduler()

function workerSpawn(request: WorkerRequest): { readonly entry: string | URL; readonly options: WorkerOptions } {
  // The single-file runtime resolves string Worker entries through its embedded filesystem.
  /* v8 ignore next 3 -- built-worker coverage owns the bundled path. */
  if (!import.meta.url.endsWith('.ts')) {
    return {
      entry: fileURLToPath(new URL('./worker.cjs', import.meta.url)),
      options: { workerData: request, execArgv: [] },
    }
  }
  const workerEntry = new URL('./worker.ts', import.meta.url)
  const bootstrap = [
    `import { register as registerEsm } from ${JSON.stringify(import.meta.resolve('tsx/esm/api'))}`,
    `import { register as registerCjs } from ${JSON.stringify(import.meta.resolve('tsx/cjs/api'))}`,
    'registerCjs()',
    'registerEsm()',
    `await import(${JSON.stringify(workerEntry.href)})`,
  ].join('\n')
  return {
    entry: new URL(`data:text/javascript,${encodeURIComponent(bootstrap)}`),
    options: {
      workerData: request,
      execArgv: [],
    },
  }
}

function reviveVerificationFailure(response: WorkerFailure): Error {
  const error = new Error(response.message)
  if (response.stack !== undefined) error.stack = response.stack
  return error
}

/**
 * Verify one current generation in a fresh Worker Thread.
 * @param path - staged or competing current-generation path.
 * @param compression - configured physical encoding.
 * @param expectedId - Session id expected in the decoded header.
 * @param expectedEventCount - exact logical event count expected after decoding.
 * @param expectedPrefix - verified physical prefix; an append tail may be present and is not validated.
 * @param signal - optional cancellation for scheduler wait and Worker execution.
 * @returns the worker's physical identity and digest after its natural zero exit.
 */
export function verifyCurrentGenerationInWorker(
  path: string,
  compression: JsonlCompression,
  expectedId: string,
  expectedEventCount: number,
  expectedPrefix?: JsonlExpectedPrefix,
  signal?: AbortSignal,
): Promise<JsonlVerifiedGeneration> {
  const request: VerificationRequest = {
    path, compression, expectedId, expectedEventCount,
    ...(expectedPrefix === undefined ? {} : { expectedPrefix }),
  }
  return verificationScheduler.run(
    () => runWorkerTask<JsonlVerifiedGeneration>(request, 'migration verifier', reviveVerificationFailure, signal),
    signal,
  )
}

/**
 * Read and decode one current generation in a fresh Worker Thread so the host event
 * loop never blocks on a large frame's JSONL parse.
 * @param path - current-generation artifact path.
 * @param compression - configured physical encoding.
 * @param expectedId - Session id expected in the decoded header.
 * @param signal - optional cancellation for scheduler wait and Worker execution.
 * @returns the decoded logical log (plain, unfrozen events) and its stable stat identity.
 */
export function decodeCurrentInWorker(
  path: string,
  compression: JsonlCompression,
  expectedId: string,
  signal?: AbortSignal,
): Promise<DecodedJsonlCurrent> {
  const request: DecodeRequest = { kind: 'decode', path, compression, expectedId }
  return verificationScheduler.run(
    () => runWorkerTask<DecodedJsonlCurrent>(
      request,
      'decode worker',
      response => reviveDecodeFailure(response, path, expectedId),
      signal,
    ),
    signal,
  )
}

function runWorkerTask<TResult>(
  request: WorkerRequest,
  label: string,
  reviveFailure: (response: WorkerFailure) => Error,
  signal?: AbortSignal,
): Promise<TResult> {
  signal?.throwIfAborted()
  const { entry, options } = workerSpawn(request)
  const worker = new Worker(entry, options)
  return new Promise((resolve, reject) => {
    let settled = false
    let success: { readonly ok: true; readonly result: TResult } | undefined
    const cleanup = (): void => {
      signal?.removeEventListener('abort', abort)
    }
    const fail = (error: Error): void => {
      /* v8 ignore next -- a late error/exit races only after another terminal callback settled. */
      if (settled) return
      settled = true
      cleanup()
      void worker.terminate().then(
        () => { reject(error) },
        (cleanupError: unknown) => {
          reject(new AggregateError([error, cleanupError], `${label} termination failed`))
        },
      )
    }
    worker.once('message', (value: unknown) => {
      /* v8 ignore next -- a duplicate message races only after another terminal callback settled. */
      if (settled) return
      if (typeof value !== 'object' || value === null || typeof (value as { ok?: unknown }).ok !== 'boolean') {
        fail(new Error(`${label} returned an invalid response`))
        return
      }
      const response = value as WorkerResponse<TResult>
      if (!response.ok) {
        fail(reviveFailure(response))
        return
      }
      success = response
    })
    worker.once('error', fail)
    worker.once('exit', (code) => {
      if (settled) return
      settled = true
      cleanup()
      if (success === undefined) {
        reject(new Error(`${label} exited before reporting a result (code ${code})`))
      } else if (code !== 0) {
        reject(new Error(`${label} exited after reporting a result (code ${code})`))
      } else {
        resolve(success.result)
      }
    })
    const abort = (): void => { fail(verifierAbortError(signal)) }
    signal?.addEventListener('abort', abort, { once: true })
  })
}

function verifierAbortError(signal?: AbortSignal): Error {
  const reason: unknown = signal?.reason
  return reason instanceof Error
    ? reason
    : new Error('migration verifier aborted', { cause: reason })
}

/**
 * Rebuild the exact host refusal for a worker-reported cold-decode failure.
 * The worker tags each failure with its phase, error name, and any filesystem
 * errno; the host's small-file path classifies those same phases identically,
 * so a large-file refusal keeps the seam's stable error vocabulary.
 */
function reviveDecodeFailure(
  response: WorkerFailure,
  path: string,
  expectedId: string,
): Error {
  const plain = new Error(response.message)
  if (response.stack !== undefined) plain.stack = response.stack
  if (response.stage === 'read') {
    const errno: NodeJS.ErrnoException = plain
    if (response.code !== undefined) errno.code = response.code
    return errno
  }
  if (response.stage === 'validate') {
    if (response.name === 'SessionFormatUnsupportedError') {
      return new SessionFormatUnsupportedError(response.message, { kind: 'jsonl', path })
    }
    if (response.name === 'SessionPersistenceCorruptionError') {
      return new SessionPersistenceCorruptionError(response.message, {})
    }
    return plain
  }
  if (response.stage === 'identity') return plain
  if (response.name === 'SessionFormatUnsupportedError') {
    return new SessionFormatUnsupportedError(`${response.message} (raw log: ${path})`, { kind: 'jsonl', path })
  }
  return new SessionPersistenceCorruptionError(
    `session "${expectedId}": stored log is corrupt: ${String(plain)} (raw log: ${path})`,
    { cause: plain },
  )
}
