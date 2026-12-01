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

type VerificationResponse =
  | { readonly ok: true; readonly result: JsonlVerifiedGeneration }
  | { readonly ok: false; readonly message: string; readonly stack?: string }

/** Process-wide memory bound for full-generation worker isolates (verification and cold decode). */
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

function workerSpawn(request: VerificationRequest | DecodeRequest): { readonly entry: string | URL; readonly options: WorkerOptions } {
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
  return verificationScheduler.run(() => runVerificationWorker(
    path,
    compression,
    expectedId,
    expectedEventCount,
    expectedPrefix,
    signal,
  ), signal)
}

function runVerificationWorker(
  path: string,
  compression: JsonlCompression,
  expectedId: string,
  expectedEventCount: number,
  expectedPrefix?: JsonlExpectedPrefix,
  signal?: AbortSignal,
): Promise<JsonlVerifiedGeneration> {
  signal?.throwIfAborted()
  const request: VerificationRequest = {
    path, compression, expectedId, expectedEventCount,
    ...(expectedPrefix === undefined ? {} : { expectedPrefix }),
  }
  const { entry, options } = workerSpawn(request)
  const worker = new Worker(entry, options)
  return new Promise((resolve, reject) => {
    let settled = false
    let success: Extract<VerificationResponse, { ok: true }> | undefined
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
        (cleanup: unknown) => {
          reject(new AggregateError([error, cleanup], 'migration verifier termination failed'))
        },
      )
    }
    worker.once('message', (value: unknown) => {
      /* v8 ignore next -- a duplicate message races only after another terminal callback settled. */
      if (settled) return
      if (typeof value !== 'object' || value === null || typeof (value as { ok?: unknown }).ok !== 'boolean') {
        fail(new Error('migration verifier returned an invalid response'))
        return
      }
      const response = value as VerificationResponse
      if (!response.ok) {
        const error = new Error(response.message)
        if (response.stack !== undefined) error.stack = response.stack
        fail(error)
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
        reject(new Error(`migration verifier exited before reporting a result (code ${code})`))
      } else if (code !== 0) {
        reject(new Error(`migration verifier exited after reporting a result (code ${code})`))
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
  return verificationScheduler.run(() => runDecodeWorker(path, compression, expectedId, signal), signal)
}

function runDecodeWorker(
  path: string,
  compression: JsonlCompression,
  expectedId: string,
  signal?: AbortSignal,
): Promise<DecodedJsonlCurrent> {
  signal?.throwIfAborted()
  const request: DecodeRequest = { kind: 'decode', path, compression, expectedId }
  const { entry, options } = workerSpawn(request)
  const worker = new Worker(entry, options)
  return new Promise((resolve, reject) => {
    let settled = false
    let success: { ok: true; result: DecodedJsonlCurrent } | undefined
    const cleanup = (): void => { signal?.removeEventListener('abort', abort) }
    const fail = (error: Error): void => {
      /* v8 ignore next -- a late error/exit races only after another terminal callback settled. */
      if (settled) return
      settled = true
      cleanup()
      void worker.terminate().then(
        () => { reject(error) },
        (cleanupError: unknown) => { reject(new AggregateError([error, cleanupError], 'decode worker termination failed')) },
      )
    }
    worker.once('message', (value: unknown) => {
      /* v8 ignore next -- a duplicate message races only after another terminal callback settled. */
      if (settled) return
      if (typeof value !== 'object' || value === null || typeof (value as { ok?: unknown }).ok !== 'boolean') {
        fail(new Error('decode worker returned an invalid response'))
        return
      }
      const response = value as
        | { ok: true; result: DecodedJsonlCurrent }
        | { ok: false; message: string; stack?: string; name?: string; code?: string; stage?: JsonlColdDecodeStage }
      if (!response.ok) {
        fail(reviveDecodeFailure(response, path, expectedId))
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
        reject(new Error(`decode worker exited before reporting a result (code ${code})`))
      } else if (code !== 0) {
        reject(new Error(`decode worker exited after reporting a result (code ${code})`))
      } else {
        resolve(success.result)
      }
    })
    const abort = (): void => { fail(verifierAbortError(signal)) }
    signal?.addEventListener('abort', abort, { once: true })
  })
}

/**
 * Rebuild the exact host refusal for a worker-reported cold-decode failure.
 * The worker tags each failure with its phase, error name, and any filesystem
 * errno; the host's small-file path classifies those same phases identically,
 * so a large-file refusal keeps the seam's stable error vocabulary.
 * @param response - the worker's failure report.
 * @param path - current-generation artifact path the worker read.
 * @param expectedId - Session id the read requested.
 * @returns the refusal the host's in-process path would have thrown.
 */
function reviveDecodeFailure(
  response: { message: string; stack?: string; name?: string; code?: string; stage?: JsonlColdDecodeStage },
  path: string,
  expectedId: string,
): Error {
  const plain = new Error(response.message)
  if (response.stack !== undefined) plain.stack = response.stack
  if (response.stage === 'read') {
    // Filesystem failures keep their errno so absence handling upstream works.
    const errno: NodeJS.ErrnoException = plain
    if (response.code !== undefined) errno.code = response.code
    return errno
  }
  if (response.stage === 'validate') {
    // Validation refusals already name the raw artifact and propagate unchanged.
    if (response.name === 'SessionFormatUnsupportedError') {
      return new SessionFormatUnsupportedError(response.message, { kind: 'jsonl', path })
    }
    if (response.name === 'SessionPersistenceCorruptionError') {
      return new SessionPersistenceCorruptionError(response.message, {})
    }
    return plain
  }
  if (response.stage === 'identity') return plain
  // Parse stage (the fail-closed default): reproduce decodeStoredLog's
  // parse-time classification exactly.
  if (response.name === 'SessionFormatUnsupportedError') {
    return new SessionFormatUnsupportedError(`${response.message} (raw log: ${path})`, { kind: 'jsonl', path })
  }
  return new SessionPersistenceCorruptionError(
    `session "${expectedId}": stored log is corrupt: ${String(plain)} (raw log: ${path})`,
    { cause: plain },
  )
}
