/** MCP projection of the connection Agent's visible tools and settled executions. @module */
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import type { ContentBlock, UserMessage } from '@deepseek-ai/dsh-llm'
import { projectToolSchema, type ToolDefinition, type ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { ToolSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js'

/**
 * Project one visible registration onto an MCP tool through the same schema projection the
 * internal model face uses (`projectToolSchema`), so the external listing is the B' disclosure
 * projection of the Agent's scope — never a second disclosure logic.
 * @param definition - registration the Agent's scope resolves.
 * @returns the protocol tool; an unrepresentable schema fails the listing instead of the client.
 */
export function projectTool(definition: ToolDefinition): Tool {
  const schema = projectToolSchema(definition, false)
  return ToolSchema.parse({
    name: schema.name,
    description: schema.description,
    inputSchema: schema.parameters,
  })
}

/**
 * Project one settled execution onto an MCP call result: text keeps the model-facing rendering
 * (a failure's `Error: ` prefix is dropped because `isError` already marks it), images become
 * inline Base64 blocks read from the attachment store, and other block kinds are named so the
 * caller sees the omission.
 * @param result - settled DSH execution outcome.
 * @param deferred - deferred context messages the execution produced, in order.
 * @param attachments - store owning durable images; absent stores name image blocks as omitted.
 * @param signal - cancels pending image reads.
 * @returns the MCP result; `isError` mirrors the DSH outcome.
 */
export async function projectResult(
  result: ToolExecutionResult,
  deferred: readonly UserMessage[],
  attachments: Pick<AttachmentStore, 'readImage'> | undefined,
  signal: AbortSignal,
): Promise<CallToolResult> {
  const content: CallToolResult['content'] = []
  const failure = result.isError ? result.error.message : undefined
  const blocks: ContentBlock[] = [...result.content, ...deferred.flatMap(message => message.content)]
  for (const block of blocks) {
    switch (block.type) {
      case 'text':
        content.push({ type: 'text', text: failure !== undefined && block.text === `Error: ${failure}` ? failure : block.text })
        break
      case 'image': {
        if (attachments === undefined) {
          content.push({ type: 'text', text: '[image content omitted: no attachment store]' })
          break
        }
        const image = await attachments.readImage(block.attachment, signal)
        content.push({ type: 'image', data: Buffer.from(image.data).toString('base64'), mimeType: image.ref.mediaType })
        break
      }
      default:
        // Merge-extensible block kinds without an MCP rendering are named, not silently dropped.
        content.push({ type: 'text', text: `[${block.type} content omitted]` })
    }
  }
  return result.isError ? { content, isError: true } : { content }
}