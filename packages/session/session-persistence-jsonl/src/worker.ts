/** Worker entry for current-generation physical and logical verification. */

import { parentPort, workerData } from 'node:worker_threads'
import { verifyJsonlCurrentGeneration } from './generation.ts'
import { readAndDecodeJsonlCurrent } from './generation.ts'
import type { JsonlColdDecodeStage, JsonlExpectedPrefix } from './generation.ts'
import type { JsonlCompression } from './format.ts'

interface VerificationRequest {
  readonly path: string
  readonly compression: JsonlCompression
  readonly expectedId: string
  readonly expectedEventCount: number
  readonly expectedPrefix?: JsonlExpectedPrefix
}

function parseRequest(value: unknown): VerificationRequest {
  if (typeof value !== 'object' || value === null) throw new Error('migration verifier request must be an object')
  const request = value as Partial<VerificationRequest>
  if (typeof request.path !== 'string'
    || request.compression !== 'none' && request.compression !== 'zstd'
    || typeof request.expectedId !== 'string'
    || !Number.isSafeInteger(request.expectedEventCount)
    || (request.expectedEventCount as number) < 0
    || request.expectedPrefix !== undefined
      && (!Number.isSafeInteger(request.expectedPrefix.bytes)
        || request.expectedPrefix.bytes < 0
        || !/^[0-9a-f]{64}$/.test(request.expectedPrefix.digest))) {
    throw new Error('migration verifier request is malformed')
  }
  return request as VerificationRequest
}

if (parentPort === null) throw new Error('migration verifier requires a parent port')
const port = parentPort

interface DecodeRequest {
  readonly kind: 'decode'
  readonly path: string
  readonly compression: JsonlCompression
  readonly expectedId: string
}

function isDecodeRequest(value: unknown): value is DecodeRequest {
  if (typeof value !== 'object' || value === null) return false
  const request = value as Partial<DecodeRequest>
  return request.kind === 'decode'
    && typeof request.path === 'string'
    && (request.compression === 'none' || request.compression === 'zstd')
    && typeof request.expectedId === 'string'
}

async function decode(request: DecodeRequest): Promise<void> {
  try {
    const result = await readAndDecodeJsonlCurrent(request.path, request.compression, request.expectedId)
    port.postMessage({ ok: true, result })
  } catch (error: unknown) {
    const failure = error instanceof Error ? error : new Error(String(error))
    // The host rebuilds its exact refusal class from the failed phase, the
    // error name, and any filesystem errno; a missing marker fails closed as
    // parse damage.
    const stage = (failure as { jsonlColdDecodeStage?: JsonlColdDecodeStage }).jsonlColdDecodeStage
    const code = (failure as NodeJS.ErrnoException).code
    port.postMessage({
      ok: false,
      message: failure.message,
      stack: failure.stack,
      name: failure.name,
      stage: stage ?? 'parse',
      ...(typeof code === 'string' ? { code } : {}),
    })
  } finally {
    port.close()
  }
}

if (isDecodeRequest(workerData)) {
  void decode(workerData)
} else {
  const request = parseRequest(workerData)
  void verify(request)
}

async function verify(request: VerificationRequest): Promise<void> {
  try {
    const result = await verifyJsonlCurrentGeneration(
      request.path,
      request.compression,
      request.expectedId,
      request.expectedEventCount,
      request.expectedPrefix,
    )
    port.postMessage({ ok: true, result })
  } catch (error: unknown) {
    const failure = error instanceof Error ? error : new Error(String(error))
    port.postMessage({ ok: false, message: failure.message, stack: failure.stack })
  } finally {
    port.close()
  }
}
