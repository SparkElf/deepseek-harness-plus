/** Keyed `render_chart` tool row with the chart as its primary completed content. */

import { IconInspectOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
import { ChartCanvas } from './ChartCanvas.tsx'
import { chartMetaFromContent, chartMetaFromUnknown } from './meta.ts'
import css from './ChartRow.module.css'

export type ChartRowProps = PropsRuntime<'tool.call.toolview'> & PropsLocale<'chart'>

/** Render pending, failed, or durable interactive chart state for one tool call. */
export function ChartRow({ block, inspect, t }: ChartRowProps) {
  const result = 'kind' in block && block.kind === 'tool-result' ? block : null
  const meta = result === null
    ? undefined
    : chartMetaFromUnknown(result.meta) ?? chartMetaFromContent(result.content)
  const title = meta?.title ?? t('row.title')

  if (result === null) {
    return <div className={css.status} data-tool="render_chart">{t('state.rendering')}</div>
  }

  if (result.isError || meta === undefined) {
    return (
      <div className={css.statusCard} data-tool="render_chart" data-state="error">
        <span>{result.isError ? t('state.failed') : t('state.unavailable')}</span>
        {inspect !== undefined && (
          <button type="button" className={css.inspect} onClick={inspect} aria-label={t('action.inspect')}>
            <IconInspectOutlineMedium />
          </button>
        )}
      </div>
    )
  }

  return (
    <section className={css.card} data-tool="render_chart" data-state="ready">
      <header className={css.header}>
        <h3 className={css.title}>{title}</h3>
        {inspect !== undefined && (
          <button type="button" className={css.inspect} onClick={inspect} aria-label={t('action.inspect')}>
            <IconInspectOutlineMedium />
          </button>
        )}
      </header>
      <ChartCanvas
        option={meta.option}
        ariaLabel={meta.title ?? t('chart.aria')}
        errorLabel={t('state.failed')}
      />
    </section>
  )
}
