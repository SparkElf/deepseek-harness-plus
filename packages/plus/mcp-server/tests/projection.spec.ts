/** Result and tool projection: text passes through, images become inline Base64, failures keep isError without the DSH prefix. */
import { describe, expect, it, vi } from 'vitest'
import type { AttachmentStore, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { defineTool, type ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { projectResult, projectTool } from '../src/projection.ts'

const attachment: ImageAttachmentRef = {
  attachmentId: brandString<ImageAttachmentRef['attachmentId']>(`sha256:${'a'.repeat(64)}`),
  mediaType: 'image/png', bytes: 3, width: 400, height: 200,
}

function store() {
  const readImage = vi.fn<AttachmentStore['readImage']>(async () => ({ ref: attachment, data: new Uint8Array([1, 2, 3]) }))
  return { attachments: { readImage } as Pick<AttachmentStore, 'readImage'>, readImage }
}

const success: ToolExecutionResult = { isError: false, value: 'ok', content: [{ type: 'text', text: 'entry-ran' }] }

describe('projectResult', () => {
  it('passes text through and delivers deferred image blocks from the attachment store', async () => {
    const { attachments, readImage } = store()
    const deferred = [createUserMessage({ source: { kind: 'ptc-mode' }, content: [{ type: 'image', attachment }] })]
    const result = await projectResult(success, deferred, attachments, new AbortController().signal)
    expect(result).toEqual({ content: [
      { type: 'text', text: 'entry-ran' },
      { type: 'image', data: Buffer.from([1, 2, 3]).toString('base64'), mimeType: 'image/png' },
    ] })
    expect(readImage).toHaveBeenCalledWith(attachment, expect.anything())
  })

  it('names image blocks omitted when no attachment store is mounted', async () => {
    const deferred = [createUserMessage({ source: { kind: 'ptc-mode' }, content: [{ type: 'image', attachment }] })]
    const result = await projectResult(success, deferred, undefined, new AbortController().signal)
    expect(result.content).toEqual([
      { type: 'text', text: 'entry-ran' },
      { type: 'text', text: '[image content omitted: no attachment store]' },
    ])
  })

  it('names merge-extensible block kinds without an MCP rendering', async () => {
    const withOther = { isError: false, value: 'ok', content: [{ type: 'resource', resource: { uri: 'file:///x', text: 'x' } }] } as unknown as ToolExecutionResult
    const result = await projectResult(withOther, [], undefined, new AbortController().signal)
    expect(result.content).toEqual([{ type: 'text', text: '[resource content omitted]' }])
  })

  it('marks failures isError and drops the DSH Error prefix from the matching text', async () => {
    const failure: ToolExecutionResult = {
      isError: true,
      error: { message: 'boom', code: 'UNKNOWN' },
      content: [{ type: 'text', text: 'Error: boom' }, { type: 'text', text: 'detail' }],
    } as unknown as ToolExecutionResult
    const result = await projectResult(failure, [], undefined, new AbortController().signal)
    expect(result.isError).toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: 'boom' }, { type: 'text', text: 'detail' }])
  })
})

describe('projectTool', () => {
  it('projects the registration through the internal schema projection', () => {
    const definition = defineTool({
      name: 'fixture_entry',
      description: 'Fixture entry tool.',
      parameters: { query: { type: 'string', required: true } },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: () => Promise.resolve('ok'),
    })
    const tool = projectTool(definition)
    expect(tool.name).toBe('fixture_entry')
    expect(tool.description).toBe('Fixture entry tool.')
    expect(tool.inputSchema).toMatchObject({ type: 'object', required: ['query'] })
  })

  it('fails the listing for a registration the protocol cannot represent', () => {
    const definition = defineTool({
      name: 'fixture_bad',
      description: 'Fixture with a non-object parameter schema.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: () => Promise.resolve('ok'),
    })
    const broken = { ...definition, parameters: { type: 'string' } } as unknown as typeof definition
    expect(() => projectTool(broken)).toThrow()
  })
})