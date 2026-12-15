import type { UiFlowSession } from '../../tools/agent-test-kit/core/types.ts'
import { navigateGlobalPanel, waitUntil } from './_shared.ts'

export interface KnowledgePanelState {
  readonly panelPresent: boolean
  readonly visibleTextSample: string
  readonly itemCount: number
  readonly hasHeading: boolean
}

const KNOWLEDGE_PANEL_LABELS = ['知识库', 'Knowledge Base', 'Knowledge'] as const

/** Navigate to the Knowledge Base panel via the global sidebar navigation. */
export async function navKnowledge(ui: UiFlowSession): Promise<void> {
  const navRow = ui.byTestId('sidebar-panel-knowledge')
  if ((await navRow.count()) > 0) {
    await navRow.first().click()
  } else {
    await navigateGlobalPanel(ui, KNOWLEDGE_PANEL_LABELS, 'knowledge')
  }
  await waitUntil('knowledge base panel settled', async () => {
    if ((await ui.byTestId('knowledge-panel').count()) === 0) return false
    return ui.evaluate(() => {
      const text = (document.body.innerText ?? '').trim()
      return (/知识库|Knowledge/u.test(text))
    })
  })
}

/** Read Knowledge Base heading visibility, rendered items count, and body text snippet. */
export async function readKnowledgeState(ui: UiFlowSession): Promise<KnowledgePanelState> {
  return ui.evaluate(() => {
    const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/gu, ' ').trim()
    const root = document.querySelector('[data-testid="knowledge-panel"], [data-kb-panel], [data-knowledge-base]') ?? document.querySelector('main') ?? document.body
    const heading = [...root.querySelectorAll('h1, h2, h3')].find((el) => /知识库|Knowledge/iu.test(el.textContent ?? ''))
    const items = root.querySelectorAll('[data-kb-item], [role="listitem"], li, tr').length
    return {
      panelPresent: /知识库|Knowledge/iu.test(root.textContent ?? ''),
      visibleTextSample: clean(root.textContent).slice(0, 240),
      itemCount: items,
      hasHeading: Boolean(heading),
    }
  })
}
