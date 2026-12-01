/** Immutable application of the image occurrences recorded by image/offload. */

import type { ContentBlock, Message } from '@deepseek-ai/dsh-llm'
import { deepFreeze } from '@deepseek-ai/dsh-util-values'

/**
 * Project selected image occurrences to immutable offloaded blocks.
 *
 * Occurrence indexes are recorded against the message the deciding request saw,
 * which is the *projected* message. Two things make a durable message's image
 * list differ from that one:
 *
 * - `image/hoist` moves tool-result images onto an earlier user carrier, so a
 *   reader that does not mount that projection sees the images at their original
 *   positions; the recorded indexes then resolve to different images or to none.
 * - The same projection may run again and move images further.
 *
 * `positionsAreAuthoritative` therefore separates the two situations. A log with
 * no hoist decision is folded identically everywhere, and a selection that does
 * not resolve there is a writer bug that must fail loudly. A log that does carry
 * hoist decisions has projection-dependent positions, and refusing to replay it
 * would make the session permanently unreadable to every host that does not mount
 * the plugin that wrote those rows — strictly worse than leaving an image
 * unsuppressed, and the reason those rows are recorded as `ignorable`.
 * @param message - message projected before this decision.
 * @param indexes - nonempty, strictly increasing depth-first image indexes.
 * @param positionsAreAuthoritative - whether every recorded index must resolve.
 * @returns an immutable message with the same identity and every resolvable selected image marked.
 * @throws when positions are authoritative and a selected occurrence is missing or already offloaded.
 */
export function offloadMessageImages(
  message: Message,
  indexes: readonly number[],
  positionsAreAuthoritative = true,
): Message {
  const selected = new Set(indexes)
  let imageIndex = 0
  let applied = 0
  const visit = (blocks: readonly ContentBlock[]): ContentBlock[] => {
    let next: ContentBlock[] | undefined
    for (const [index, block] of blocks.entries()) {
      let projected = block
      if (block.type === 'image') {
        if (selected.has(imageIndex)) {
          if (block.offloaded === true) {
            if (positionsAreAuthoritative) {
              throw new Error(`image/offload: image index ${imageIndex} is already offloaded`)
            }
          } else {
            projected = { ...block, offloaded: true }
          }
          applied += 1
        }
        imageIndex += 1
      }
      if (projected !== block) next ??= blocks.slice(0, index)
      next?.push(projected)
    }
    return next ?? blocks as ContentBlock[]
  }
  const content = visit(message.content)
  if (positionsAreAuthoritative && applied !== indexes.length) {
    throw new Error(`image/offload: image index ${indexes[applied]} does not exist`)
  }
  if (applied === 0) return message
  return deepFreeze({ ...message, content })
}
