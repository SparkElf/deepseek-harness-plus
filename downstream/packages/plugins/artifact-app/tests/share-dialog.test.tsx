/**
 * Share dialog smoke test: the initial render exposes the create form and the
 * read-only hint without a DOM. Behaviour against the host API is covered by the
 * route tests; this pins the client surface (hooks render, controls are labelled).
 */

import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CockpitShareDialog } from '../src/client/CockpitShareDialog.tsx'

describe('CockpitShareDialog', () => {
  it('renders the create form with expiry, use-count and label controls', () => {
    const html = renderToStaticMarkup(
      <CockpitShareDialog cockpit={{ id: 'app-1', name: '销售驾驶舱' }} onClose={() => undefined} />,
    )
    expect(html).toContain('分享「销售驾驶舱」')
    expect(html).toContain('data-share-create')
    expect(html).toContain('data-share-expiry')
    expect(html).toContain('data-share-max-uses')
    expect(html).toContain('data-share-label')
    expect(html).toContain('打开外链需登录万相账号')
    expect(html).toContain('data-share-dialog')
  })
})
