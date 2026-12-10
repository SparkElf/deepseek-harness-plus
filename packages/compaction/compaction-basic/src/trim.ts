/**
 * Context-trim ladder selection and durable drop rounds: the hard-floor region
 * the ladder may rewrite, and the model-free replacement of the oldest
 * balanced conversation span with one `context-trim` marker.
 *
 * @module @deepseek-ai/dsh-compaction-basic/trim
 */

import { boundContextSummary, createUserMessage } from '@deepseek-ai/dsh-llm'
import { toolPairingBalancedAfter, toolPairingBalancedBefore } from '@deepseek-ai/dsh-compaction'
import { isSurfaceEvent, SessionSeq } from '@deepseek-ai/dsh-session'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { TokenMeasurement } from '@deepseek-ai/dsh-token-meter'
import { systemHead } from './region.ts'

/** One `turn/start` boundary in log order. */
export interface TurnStart {
  readonly seq: SessionSeq
  readonly turn: number
}

/**
 * Positional surface window the ladder may rewrite. `startIdx` skips the
 * protected system head and inherited fork seed; `endIdx` is the first
 * protected position (the last `minRetainTurns` turns, walked back to a
 * tool-pairing balanced cut). Equal indices mean nothing is droppable.
 */
export interface TrimRegion {
  readonly startIdx: number
  readonly endIdx: number
  /** First seq of the retained recent turns; `SessionSeq(0)` when no turn boundary exists. */
  readonly protectedFromSeq: SessionSeq
}

/** Cumulative facts of one ladder run, updated after each committed drop round. */
export interface TrimRunState {
  droppedTurns: number
  droppedTokens: number
  firstDroppedSeq: SessionSeq | undefined
}

/** One committed drop round. */
export interface DropRound {
  readonly droppedTurns: number
  readonly shadowedSeqs: readonly SessionSeq[]
  readonly shadowedTokenCount: number
  readonly replacementSeq: SessionSeq
}

/** Presentation inputs for the drop marker. */
export interface DropNoticeOptions {
  /** Present the marker as an in-session notice row. */
  readonly notice: boolean
  /** Provider/model label of the window being fitted. */
  readonly targetLabel: string
}

/**
 * Collect every `turn/start` boundary in log order for turn attribution and
 * the retained-turn boundary. One backward log scan per ladder run; the log is
 * append-only, so the result stays valid across the run's surface replacements.
 * @param session - session whose log is scanned.
 * @returns turn boundaries in ascending seq order.
 */
export function collectTurnStarts(session: Session): TurnStart[] {
  const starts: TurnStart[] = []
  for (let seq = session.seq - 1; seq >= 0; seq -= 1) {
    // Existing Session history read; migration deferred.
    // oxlint-disable-next-line typescript/no-non-null-assertion, typescript/no-deprecated
    const event = session.eventAt(SessionSeq(seq))!
    if (event.type === 'turn/start') starts.push({ seq: event.seq, turn: event.data.turn })
  }
  return starts.reverse()
}

/**
 * Select the surface window the trim ladder may rewrite. The hard floor keeps
 * the initial system message, the fork-inherited seed prefix, the last
 * `minRetainTurns` turns, and every open tool-call pair: both window edges sit
 * on tool-pairing balanced cuts, and a replacement marker whose shadowed
 * content reaches into protected history blocks the window. Fewer than
 * `minRetainTurns` started turns leave nothing droppable.
 * @param session - session supplying authoritative current surface positions.
 * @param measurement - unified surface measurement aligned with the current surface.
 * @param minRetainTurns - recent turns that are never dropped.
 * @param turnStarts - turn boundaries from {@link collectTurnStarts}.
 * @returns the droppable positional window; equal indices when nothing is droppable.
 */
export function selectTrimRegion(
  session: Session,
  measurement: TokenMeasurement,
  minRetainTurns: number,
  turnStarts: readonly TurnStart[],
): TrimRegion {
  const nodes = session.surface.nodes
  if (nodes.length !== measurement.nodes.length
    || nodes.some((seq, index) => seq !== measurement.nodes[index]?.seq)) {
    throw new Error('compaction trim: token-meter surface does not match the current session surface')
  }
  if (nodes.length === 0) return { startIdx: 0, endIdx: 0, protectedFromSeq: SessionSeq(0) }

  let startIdx = systemHead(session, nodes[0]!) === undefined ? 0 : 1
  // The fork-inherited prefix is hard-floor history; skip its append-origin nodes.
  while (startIdx < nodes.length && !session.isOwnSeq(nodes[startIdx]!)) startIdx += 1

  const boundary = turnStarts.length >= minRetainTurns
    ? turnStarts[turnStarts.length - minRetainTurns]!.seq
    : undefined
  if (boundary === undefined) return { startIdx, endIdx: startIdx, protectedFromSeq: SessionSeq(0) }

  // The retained tail starts at the first append-origin node of the last K
  // turns; replacement markers before it represent older content. When the
  // retained turns hold no original messages (an empty open turn), the whole
  // tail after the seed is droppable up to its balanced trailing cut.
  let endIdx = nodes.length
  for (let index = startIdx; index < nodes.length; index += 1) {
    // Existing Session history read; migration deferred.
    // oxlint-disable-next-line typescript/no-deprecated
    const event = session.eventAt(nodes[index]!)!
    if (event.surfaceOp === 'append' && nodes[index]! >= boundary) {
      endIdx = index
      break
    }
  }

  while (endIdx > startIdx) {
    if (cutBalanced(session, endIdx)) break
    endIdx -= 1
  }
  while (startIdx < endIdx && !toolPairingBalancedBefore(session, nodes[startIdx]!)) startIdx += 1

  if (startIdx < endIdx) {
    // Existing Session history read; migration deferred.
    // oxlint-disable-next-line typescript/no-deprecated
    const head = session.eventAt(nodes[startIdx]!)!
    if (head.surfaceOp !== 'append' && coversProtectedHistory(session, head, boundary)) {
      return { startIdx, endIdx: startIdx, protectedFromSeq: boundary }
    }
  }
  return { startIdx, endIdx, protectedFromSeq: boundary }
}

/**
 * Drop the oldest balanced conversation span inside one trim region: replace
 * it with a single `context-trim` marker user message, preceded by its
 * `compaction/prune` shadow-price event. The span reaches from the region
 * start to the next human prompt (or the region end), never splitting a
 * tool-call/result pair and never absorbing a marker that covers protected
 * history. The marker carries this round's turn delta for whole-log counters
 * and the run's cumulative facts for the model and the notice row.
 * @param session - session whose surface is rewritten.
 * @param measurement - current surface measurement aligned with the surface.
 * @param region - droppable window from {@link selectTrimRegion}.
 * @param turnStarts - turn boundaries from {@link collectTurnStarts}.
 * @param run - cumulative run state, updated after the replacement commits.
 * @param opts - notice presentation and the fitted window's route label.
 * @returns the committed round, or `null` when no balanced span is droppable.
 */
export function dropOldestTurnPair(
  session: Session,
  measurement: TokenMeasurement,
  region: TrimRegion,
  turnStarts: readonly TurnStart[],
  run: TrimRunState,
  opts: DropNoticeOptions,
): DropRound | null {
  const { startIdx, protectedFromSeq } = region
  if (region.endIdx <= startIdx) return null
  const nodes = session.surface.nodes

  // Existing Session history read; migration deferred.
  // oxlint-disable-next-line typescript/no-deprecated
  const head = session.eventAt(nodes[startIdx]!)!
  const headIsPrompt = head.type === 'user/message' && head.surfaceOp === 'append' && head.data.source.kind === 'user'
  let end = region.endIdx
  let seenPrompt = headIsPrompt
  for (let index = startIdx + 1; index < region.endIdx; index += 1) {
    // Existing Session history read; migration deferred.
    // oxlint-disable-next-line typescript/no-deprecated
    const event = session.eventAt(nodes[index]!)!
    if (event.type === 'user/message' && event.surfaceOp === 'append' && event.data.source.kind === 'user') {
      if (seenPrompt) {
        end = index
        break
      }
      // A checkpoint or context head absorbs the first prompt: the oldest
      // remaining exchange includes it, bounded by the following prompt.
      seenPrompt = true
      continue
    }
    if (event.surfaceOp !== 'append' && coversProtectedHistory(session, event, protectedFromSeq)) {
      end = index
      break
    }
  }
  while (end > startIdx && !cutBalanced(session, end)) end -= 1
  if (end === startIdx) return null

  const shadowedSeqs = nodes.slice(startIdx, end)
  // A span of only replacement markers carries no original conversation;
  // replacing it would rewrite the notice without freeing history.
  let hasOriginal = false
  for (const seq of shadowedSeqs) {
    // Existing Session history read; migration deferred.
    // oxlint-disable-next-line typescript/no-deprecated
    if (session.eventAt(seq)!.surfaceOp === 'append') {
      hasOriginal = true
      break
    }
  }
  if (!hasOriginal) return null
  const shadowedTokenCount = measurement.nodes
    .slice(startIdx, end)
    .reduce((total, node) => total + node.heuristicTokens, 0)
  const droppedTurns = countDroppedTurns(session, shadowedSeqs, turnStarts)
  const totalTurns = run.droppedTurns + droppedTurns
  const totalTokens = run.droppedTokens + shadowedTokenCount
  const firstSeq = run.firstDroppedSeq ?? shadowedSeqs[0]!
  const lastSeq = shadowedSeqs[shadowedSeqs.length - 1]!

  const message = createUserMessage({
    content: [{
      type: 'text',
      text: `[context trim: ${totalTurns} earlier conversation ${totalTurns === 1 ? 'turn was' : 'turns were'} `
        + `dropped to fit the ${opts.targetLabel} context window. Continue from the remaining history.]`,
    }],
    source: opts.notice
      ? {
        kind: 'context-trim',
        droppedTurns,
        form: 'notice',
        summary: boundContextSummary(
          `dropped ${totalTurns} turns (seqs ${firstSeq}-${lastSeq}, ~${totalTokens} tokens) to fit ${opts.targetLabel}`,
        ),
      }
      : { kind: 'context-trim', droppedTurns },
  })
  // Shadow-price protocol: the metering event and its replacement are appended
  // synchronously adjacent, so pure consumers subtract the shadowed heuristic
  // price without per-node state.
  session.append('compaction/prune', {
    shadowedRange: { start: shadowedSeqs[0]!, end: lastSeq },
    shadowedSeqs: [...shadowedSeqs],
    shadowedTokenCount,
  })
  const replacement = session.append('user/message', message, {
    surfaceOp: { op: 'replace', startSeq: shadowedSeqs[0]!, endSeq: lastSeq },
    sourceEventSeqs: [...shadowedSeqs],
  })
  run.droppedTurns = totalTurns
  run.droppedTokens = totalTokens
  run.firstDroppedSeq = firstSeq
  return { droppedTurns, shadowedSeqs, shadowedTokenCount, replacementSeq: replacement.seq }
}

/**
 * Whether the cut at one surface position is tool-pairing balanced; the
 * position after the tail reads the tail's trailing cut.
 */
function cutBalanced(session: Session, index: number): boolean {
  const nodes = session.surface.nodes
  return index === nodes.length
    ? toolPairingBalancedAfter(session, nodes[index - 1]!)
    : toolPairingBalancedBefore(session, nodes[index]!)
}

/**
 * Whether a replacement marker's shadowed content reaches into hard-floor
 * history: the fork-inherited prefix or the retained recent turns. Log-only
 * citations (compaction lock and summary records) are not content and do not
 * constrain the marker's position.
 */
function coversProtectedHistory(session: Session, replacement: SessionEvent, protectedFromSeq: SessionSeq): boolean {
  // Replacement sources (a pruned tool result, an earlier marker) carry recent
  // seqs but represent older content; resolve them to their append-origin
  // sources before judging the era. Source seqs strictly decrease, so the
  // walk terminates.
  const pending = [...replacement.sourceEventSeqs ?? []]
  while (pending.length > 0) {
    // oxlint-disable-next-line typescript/no-non-null-assertion
    const seq = pending.pop()!
    // Existing Session history read; migration deferred.
    // oxlint-disable-next-line typescript/no-deprecated
    const source = session.eventAt(seq)
    if (source === undefined || !isSurfaceEvent(source)) continue
    if (source.surfaceOp !== 'append') {
      pending.push(...source.sourceEventSeqs ?? [])
      continue
    }
    if (!session.isOwnSeq(seq) || seq >= protectedFromSeq) return true
  }
  return false
}

/**
 * Count distinct turns inside one dropped span. Append-origin message events
 * carry their turn; user prompts attribute through the enclosing `turn/start`.
 * Replacement markers represent already-condensed history and add no turn.
 * The caller guarantees at least one append-origin node in the span.
 */
function countDroppedTurns(session: Session, shadowedSeqs: readonly SessionSeq[], turnStarts: readonly TurnStart[]): number {
  const turns = new Set<number>()
  for (const seq of shadowedSeqs) {
    // Existing Session history read; migration deferred.
    // oxlint-disable-next-line typescript/no-deprecated
    const event = session.eventAt(seq)!
    if (event.surfaceOp !== 'append') continue
    switch (event.type) {
      case 'assistant/message':
      case 'tool/result':
      case 'system/message':
      case 'developer/message':
        turns.add(event.data.turn)
        break
      case 'user/message': {
        // Every live user prompt follows its turn/start; the seed prefix is protected.
        // oxlint-disable-next-line typescript/no-non-null-assertion
        const marker = turnStarts.findLast(start => start.seq <= seq)!
        turns.add(marker.turn)
        break
      }
      default:
        break
    }
  }
  return turns.size
}
