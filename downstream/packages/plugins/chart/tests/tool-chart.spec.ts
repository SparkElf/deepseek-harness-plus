import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as Chart from '../src/index.ts'

function text(result: { content: readonly { type: string; text?: string }[] }): string {
  return result.content.filter(block => block.type === 'text').map(block => block.text ?? '').join('')
}

async function setup() {
  const ctx = new Context()
  await ctx.plugin(PersistedSessionDataService).await()
  await ctx.plugin(SessionProjectionRegistry).await()
  await ctx.plugin(SystemPrompt).await()
  await ctx.plugin(ToolRuntime).await()
  await ctx.plugin(NativeToolRegistry).await()
  await ctx.plugin(Chart).await()
  return ctx
}

describe('render_chart', () => {
  it('keeps the canonical result compact and persists the complete option in presentation metadata', async () => {
    const ctx = await setup()

    const option = {
      tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: ['Jan', 'Feb'] },
      yAxis: { type: 'value' },
      series: [{ type: 'line', data: [12, 18] }],
    }
    const batch = await ctx.tools.execute({
      signal: new AbortController().signal,
      calls: [{
        type: 'tool-call',
        id: 'chart-1' as never,
        name: 'render_chart',
        arguments: JSON.stringify({
          sourceResultRef: '  qr1_example  ',
          title: '  Monthly cases  ',
          option,
        }),
      }],
    })
    const result = batch.results[0]!.result

    expect(result.isError).toBe(false)
    expect(result.value).toEqual({ rendered: true, sourceResultRef: 'qr1_example', title: 'Monthly cases' })
    expect(result.meta).toEqual({
      version: 1,
      sourceResultRef: 'qr1_example',
      title: 'Monthly cases',
      option,
    })
    expect(text(result)).toContain('Monthly cases')
    expect(text(result)).not.toContain(JSON.stringify(option))

    await ctx.fiber.dispose()
  })

  it('rejects a blank provenance reference instead of recording an ambiguous chart', async () => {
    const ctx = await setup()
    const batch = await ctx.tools.execute({
      signal: new AbortController().signal,
      calls: [{
        type: 'tool-call',
        id: 'chart-blank-ref' as never,
        name: 'render_chart',
        arguments: JSON.stringify({ sourceResultRef: '   ', option: { series: [] } }),
      }],
    })
    const result = batch.results[0]!.result
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('sourceResultRef must be a non-empty string')
    await ctx.fiber.dispose()
  })
})
