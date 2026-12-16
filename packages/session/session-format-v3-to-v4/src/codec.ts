/** V4 framing with native tool-role admission and released physical rows. */

import { SessionFormatError, isSessionFormatJsonObject } from '@deepseek-ai/dsh-session-format'
import type { SessionFormatCodec, SessionFormatCurrentEncoder, SessionFormatHeader, SessionFormatEvent } from '@deepseek-ai/dsh-session-format'
import { releasedV2SessionFormatCodec } from '@deepseek-ai/dsh-session-format-v2-to-v3'
import { assertV4SourceRowAdmission } from './message-sources.ts'
import { assertV4RetiredSyntax } from './retired-syntax.ts'
import { assertV4SystemMessageFields } from './system-message.ts'
import { assertV4DeveloperData } from './developer.ts'
import { assertV4ForkResult } from './fork-result.ts'
import { assertV4ToolResultMessage } from './tool-role.ts'
import { assertReleasedV4Header } from './validation.ts'

/** The origins V4 admits beyond the frozen V2 header codec's `subagent`. */
type V4Origin = 'side' | 'rewind'

/** V4 header fields the frozen V2 header codec does not admit. */
interface V4HeaderExtras {
  readonly origin?: V4Origin
  readonly agentId?: string
}

/**
 * Split the V4-only `side`/`rewind` origins and the `agentId` binding from a header, because the frozen
 * V2 header codec admits only `subagent` origins and no `agentId`.
 * @param header - V4 header object.
 * @returns the header for the V2 codec and the V4 fields to restore on its result.
 */
function splitV4Extras(
  header: Readonly<Record<string, unknown>>,
): readonly [Readonly<Record<string, unknown>>, V4HeaderExtras] {
  const { origin, agentId, ...rest } = header
  const extras: { -readonly [K in keyof V4HeaderExtras]: V4HeaderExtras[K] } = {}
  if (origin === 'side' || origin === 'rewind') extras.origin = origin
  if (typeof agentId === 'string') extras.agentId = agentId
  if (Object.keys(extras).length === 0) return [header, {}]
  const base: Record<string, unknown> = { ...rest }
  if (origin !== undefined && extras.origin === undefined) base['origin'] = origin
  return [base, extras]
}

function physicalV2(value: unknown): readonly [SessionFormatHeader, V4HeaderExtras] {
  if (!isSessionFormatJsonObject(value) || value['version'] !== 4) throw new SessionFormatError('expected format v4 physical header')
  const [header, extras] = splitV4Extras(value)
  return [{ ...header, version: 2 } as SessionFormatHeader, extras]
}

/**
 * V4 physical encoder and decoder retain the released row framing while
 * validating the native tool-role message directly.
 */
export const releasedV4SessionFormatCodec = Object.freeze({
  version: 4,
  decodeHeader(value: unknown) {
    const [header, extras] = physicalV2(value)
    return { ...releasedV2SessionFormatCodec.decodeHeader(header), ...extras, version: 4 }
  },
  createDecoder(value, recovery) {
    const [header, extras] = physicalV2(value)
    const decoder = releasedV2SessionFormatCodec.createDecoder(header, recovery)
    return {
      ...decoder,
      header: { ...decoder.header, ...extras, version: 4 },
      decodeRow(row, context) {
        assertV4RowAdmission(row)
        decoder.decodeRow(row, {
          emitRun: context.emitRun.bind(context),
          emitEvent: context.emitEvent.bind(context),
        })
      },
    }
  },
  encodeHeader(header, inheritedEventCount) {
    assertReleasedV4Header(header)
    const [v2, extras] = splitV4Extras(header)
    const physical = releasedV2SessionFormatCodec.encodeHeader({ ...v2, version: 2 } as SessionFormatHeader, inheritedEventCount)
    return { ...physical, ...extras, version: 4 }
  },
  encodeEvent(event: SessionFormatEvent) {
    if (event.type === 'developer/message' && event['ignorable'] === true) {
      assertV4DeveloperData(event)
      assertV4RetiredSyntax(event)
    }
    assertV4RowAdmission(event)
    return releasedV2SessionFormatCodec.encodeEvent(event)
  },
} satisfies SessionFormatCodec & SessionFormatCurrentEncoder)

/**
 * Apply native V4 admission before a scanner discards a recoverable suffix.
 * Ignorable developer payloads require reader vocabulary; physical decoding defers them.
 * @param row - parsed physical row before framing and source-event range decoding.
 * @param knownEventTypes - installed event types, supplied by native readers before tail recovery.
 */
export function assertV4RowAdmission(row: unknown, knownEventTypes?: ReadonlySet<string>): void {
  if (isSessionFormatJsonObject(row)) {
    if (row['type'] === 'developer/message' && row['ignorable'] === true
      && knownEventTypes?.has('developer/message') !== true) return
    assertV4DeveloperData(row as unknown as SessionFormatEvent)
  }
  assertV4SourceRowAdmission(row)
  assertV4RetiredSyntax(row)
  assertV4SystemMessageFields(row)
  if (!isSessionFormatJsonObject(row) || row['type'] !== 'tool/result') return
  const event = row as unknown as SessionFormatEvent
  assertV4ToolResultMessage(event)
  assertV4ForkResult(event)
}
