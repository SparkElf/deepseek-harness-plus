// @vitest-environment jsdom
/**
 * The graph canvas runs in its own document and speaks to the panel over
 * `postMessage`. A document card in the topic detail panel is the second way into
 * a file (the Home table is the first), so a click there must produce a
 * `kg:open-document` message with the view-relative path.
 *
 * This is a regression test for a shadowed global: the canvas keeps a tree map in a
 * module-level `parent`, which made every `parent.postMessage(...)` in the same
 * script call `Map.postMessage` and throw inside a `try/catch`. The click looked
 * dead with no error anywhere. Keep the map named `parentOf`; this test executes
 * the real canvas script, not a copy of its wiring.
 */
import { describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'
import { GRAPH_CANVAS_HTML } from '../src/graphCanvas.ts'

const DOCUMENT_PATH = 'personal/知识图谱/工作轨迹/个人知识库/scope.md'

const graphPayload = {
  type: 'kg:set-graphs',
  graphs: [
    {
      id: 'personal/知识图谱/工作轨迹',
      name: '工作轨迹',
      scope: 'personal',
      path: 'personal/知识图谱/工作轨迹',
      group: '',
      topics: [
        {
          id: 'personal-kb',
          title: '个人知识库',
          status: '进行中',
          depth: 3,
          tags: [],
          summary: '只读闭环：tab、图谱树、画布、主题详情。',
          body: '只读闭环：tab、图谱树、画布、主题详情。写操作下一期。',
          folder: '个人知识库',
          path: 'personal/知识图谱/工作轨迹/个人知识库',
          documents: [
            {
              title: '作用域与权限',
              file: 'scope.md',
              path: DOCUMENT_PATH,
              date: '2026-10-31',
            },
          ],
        },
      ],
      links: [],
      counts: { topics: 1, links: 0, documents: 1 },
    },
  ],
  activeGraphId: 'personal/知识图谱/工作轨迹',
  selectedTopicId: null,
}

describe('graph canvas document cards', () => {
  it('posts kg:open-document with the view-relative path when a card is clicked', async () => {
    const dom = new JSDOM(GRAPH_CANVAS_HTML, {
      runScripts: 'dangerously',
      pretendToBeVisual: true,
      url: 'http://localhost/knowledge-base/api/graph.canvas',
    })
    const { window } = dom
    const messages: Array<{ type?: string; path?: string }> = []
    window.addEventListener('message', (event) => {
      const data = event.data as { type?: string; path?: string } | null
      if (data !== null && typeof data === 'object') messages.push(data)
    })

    // The script posts `kg:ready` from its own load handler; wait for the document
    // to finish, then hand it the same payload the host sends.
    await new Promise((resolve) => window.setTimeout(resolve, 0))
    window.postMessage(graphPayload, '*')
    await new Promise((resolve) => window.setTimeout(resolve, 50))

    const view = (window as unknown as { __KG_VIEW__?: { selectTopic: (id: string) => void } }).__KG_VIEW__
    expect(view).toBeTruthy()
    view?.selectTopic('personal-kb')

    const card = window.document.querySelector('.p-doc-item') as HTMLElement | null
    expect(card).not.toBeNull()
    expect(card?.getAttribute('data-doc-path')).toBe(DOCUMENT_PATH)
    card?.click()

    await new Promise((resolve) => window.setTimeout(resolve, 50))
    const opened = messages.find((message) => message.type === 'kg:open-document')
    expect(opened?.path).toBe(DOCUMENT_PATH)
    dom.window.close()
  })
})
describe('graph canvas overview', () => {
  it('draws the cross-graph edge dashed and navigates to the source graph on click', async () => {
    const overviewPayload = {
      type: 'kg:set-graphs',
      graphs: [
        {
          id: 'personal/.graphs/__overview__',
          name: '总图',
          scope: 'personal',
          path: 'personal/.graphs/__overview__',
          group: '',
          format: 'overview',
          computed: true,
          readOnly: true,
          topics: [
            {
              id: 'personal/.graphs/a:n1',
              title: '采购制度',
              status: 'approved',
              depth: 1,
              domain: 'policy',
              tags: ['采购制度图谱'],
              summary: '',
              body: '',
              folder: '采购制度图谱',
              path: 'personal/制度/采购制度.md',
              documents: [],
              sourceGraphId: 'personal/.graphs/a',
              sourceNodeId: 'n1',
              scope: 'personal',
              contributed: true,
              readOnly: true,
            },
            {
              id: 'personal/.graphs/a:n2',
              title: '审批流程',
              status: 'draft',
              depth: 1,
              domain: 'procedure',
              tags: ['采购制度图谱'],
              summary: '',
              body: '',
              folder: '采购制度图谱',
              path: 'personal/流程/审批流程.md',
              documents: [],
              sourceGraphId: 'personal/.graphs/a',
              sourceNodeId: 'n2',
              scope: 'personal',
            },
            {
              id: 'personal/.graphs/b:n3',
              title: '岗位',
              status: 'draft',
              depth: 1,
              domain: 'fact',
              tags: ['人力资源图谱'],
              summary: '',
              body: '',
              folder: '人力资源图谱',
              path: 'personal/人力/岗位.md',
              documents: [],
              sourceGraphId: 'personal/.graphs/b',
              sourceNodeId: 'n3',
              scope: 'personal',
            },
          ],
          links: [
            { a: 'personal/.graphs/a:n1', b: 'personal/.graphs/a:n2', label: 'depends_on', body: '' },
            { a: 'personal/.graphs/a:n2', b: 'personal/.graphs/b:n3', label: 'governs', body: '', crossGraph: true },
          ],
          counts: { topics: 3, links: 2, documents: 0 },
        },
      ],
      activeGraphId: 'personal/.graphs/__overview__',
      selectedTopicId: null,
    }
    const dom = new JSDOM(GRAPH_CANVAS_HTML, {
      runScripts: 'dangerously',
      pretendToBeVisual: true,
      url: 'http://localhost/knowledge-base/api/graph.canvas',
    })
    const { window } = dom
    const messages: Array<{ type?: string; graphId?: string; topicId?: string }> = []
    window.addEventListener('message', (event) => {
      const data = event.data as { type?: string; graphId?: string; topicId?: string } | null
      if (data !== null && typeof data === 'object') messages.push(data)
    })
    await new Promise((resolve) => window.setTimeout(resolve, 0))
    window.postMessage(overviewPayload, '*')
    await new Promise((resolve) => window.setTimeout(resolve, 80))

    // The cross-graph edge is dashed even though the ordinary cross toggle is off.
    expect(window.document.querySelectorAll('path.edge.cross').length).toBeGreaterThan(0)
    expect(window.document.getElementById('cross')?.classList.contains('on')).toBe(true)
    expect(window.document.querySelectorAll('.p-badge.contributed').length).toBeGreaterThan(0)

    // Clicking an aggregated card hands the source graph/node back to the host.
    const view = (window as unknown as { __KG_VIEW__?: { selectTopic: (id: string) => void } }).__KG_VIEW__
    view?.selectTopic('personal/.graphs/b:n3')
    await new Promise((resolve) => window.setTimeout(resolve, 20))
    const opened = messages.find((message) => message.type === 'kg:open-source')
    expect(opened?.graphId).toBe('personal/.graphs/b')
    expect(opened?.topicId).toBe('n3')
    // The overview must not open a detail panel for the computed copy.
    expect(window.document.getElementById('panel')?.classList.contains('open')).toBe(false)
    dom.window.close()
  })
})

describe('graph canvas empty overview', () => {
  it('shows the empty state instead of dereferencing an absent first topic', async () => {
    const dom = new JSDOM(GRAPH_CANVAS_HTML, {
      runScripts: 'dangerously',
      pretendToBeVisual: true,
      url: 'http://localhost/knowledge-base/api/graph.canvas',
    })
    const { window } = dom
    const errors: string[] = []
    window.addEventListener('error', (event) => { errors.push(String(event.message)) })
    await new Promise((resolve) => window.setTimeout(resolve, 0))
    window.postMessage({
      type: 'kg:set-graphs',
      graphs: [{
        id: 'global/.graphs/__overview__',
        name: '总图',
        scope: 'global',
        path: 'global/.graphs/__overview__',
        group: '',
        format: 'overview',
        computed: true,
        readOnly: true,
        topics: [],
        links: [],
        counts: { topics: 0, links: 0, documents: 0 },
      }],
      activeGraphId: 'global/.graphs/__overview__',
      selectedTopicId: null,
    }, '*')
    await new Promise((resolve) => window.setTimeout(resolve, 80))
    expect(errors).toEqual([])
    expect(window.document.getElementById('kg-empty')?.hidden).toBe(false)
    dom.window.close()
  })
})

/**
 * The personal-memory graph carries scene membership (`has_member`). The canvas
 * must render a scene as ONE container block nesting its member fragments, group
 * the unclaimed fragments by type directory, and express membership by nesting
 * rather than a cross-block line. These cases execute the real canvas script.
 */
function memTopic(id: string, folder: string, title: string, summary: string) {
  return {
    id,
    title,
    status: 'draft',
    depth: 1,
    domain: folder,
    tags: [],
    summary,
    body: '',
    folder,
    path: `personal/个人记忆图谱/${folder}/${id}.md`,
    documents: [{ title, file: `${id}.md`, path: `personal/个人记忆图谱/${folder}/${id}.md` }],
  }
}

function scenePayload() {
  const members = Array.from({ length: 7 }, (_, i) =>
    memTopic(`mem-${i + 1}`, 'fact', `片段${i + 1}`, `第${i + 1}条一句话摘要。`))
  const scene = {
    ...memTopic('scene-a', 'scenes', '场景：并行收口 等 7 片段', '场景线索'),
    domain: 'topic',
    tags: ['scene'],
  }
  const looseLesson = memTopic('mem-free-1', 'lesson', '无归属教训', '独立教训摘要。')
  const loosePref = memTopic('mem-free-2', 'preference', '无归属偏好', '独立偏好摘要。')
  const links = [
    ...members.map(m => ({ a: 'scene-a', b: m.id, label: 'has_member', body: '' })),
    { a: 'mem-free-1', b: 'mem-free-2', label: 'supersedes', body: '' },
    // Both ends inside the same scene container: nesting expresses it, no line.
    { a: 'mem-1', b: 'mem-2', label: 'related', body: '' },
  ]
  const topics = [scene, ...members, looseLesson, loosePref]
  return {
    type: 'kg:set-graphs',
    graphs: [{
      id: 'personal/.graphs/personal-memory',
      name: '个人记忆图谱',
      scope: 'personal',
      path: 'personal/.graphs/personal-memory',
      group: '',
      format: 'graph-json',
      topics,
      links,
      counts: { topics: topics.length, links: links.length, documents: topics.length },
    }],
    activeGraphId: 'personal/.graphs/personal-memory',
    selectedTopicId: null,
  }
}

async function mountCanvas(payload: unknown) {
  const dom = new JSDOM(GRAPH_CANVAS_HTML, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    url: 'http://localhost/knowledge-base/api/graph.canvas',
  })
  const { window } = dom
  await new Promise((resolve) => window.setTimeout(resolve, 0))
  window.postMessage(payload, '*')
  await new Promise((resolve) => window.setTimeout(resolve, 80))
  return { dom, window }
}

describe('graph canvas scene grouping', () => {
  it('nests scene members in one container and groups unclaimed fragments by type', async () => {
    const { dom, window } = await mountCanvas(scenePayload())
    const doc = window.document
    const sceneCards = doc.querySelectorAll('.group-card.scene-card')
    expect(sceneCards.length).toBe(1)
    const sceneCard = sceneCards[0] as HTMLElement
    expect(sceneCard.querySelector('.group-head h3')?.textContent).toContain('场景：并行收口')
    expect(sceneCard.querySelector('.group-count')?.textContent).toBe('7 成员')
    // All 7 members are nested blocks inside the scene container.
    expect(sceneCard.querySelectorAll('.member-block').length).toBe(7)
    // Default: first 5 expanded, the remaining 2 collapsed behind the more toggle.
    expect(sceneCard.querySelectorAll('.member-block.member-hidden').length).toBe(2)
    expect(sceneCard.querySelector('.group-more')?.textContent).toBe('展开其余 2 条')
    // No member is a top-level flat card; every card is a group container.
    const cards = [...doc.querySelectorAll('#world article.card')]
    expect(cards.length).toBeGreaterThan(0)
    expect(cards.every(el => el.classList.contains('group-card'))).toBe(true)
    // Unclaimed fragments group by type directory (lesson + preference).
    const typeCards = [...doc.querySelectorAll('.group-card[data-group-kind="type"]')]
    const typeLabels = typeCards.map(el => el.querySelector('.group-head h3')?.textContent)
    expect(typeLabels).toContain('教训')
    expect(typeLabels).toContain('偏好')
    // Each member block shows its own title + one-line summary.
    const first = sceneCard.querySelector('.member-block[data-id="mem-1"]') as HTMLElement
    expect(first.querySelector('.member-title')?.textContent).toContain('片段1')
    expect(first.querySelector('.member-summary')?.textContent).toBe('第1条一句话摘要。')
    dom.window.close()
  })

  it('expresses has_member by nesting and keeps other relations as container edges', async () => {
    const { dom, window } = await mountCanvas(scenePayload())
    const doc = window.document
    const pillLabels = [...doc.querySelectorAll('.pill text')].map(el => el.textContent)
    // has_member never draws a line/pill; the same-container related link neither.
    expect(pillLabels).not.toContain('has_member')
    expect(pillLabels).not.toContain('related')
    // The cross-container supersedes relation survives as one edge + pill.
    expect(pillLabels).toContain('supersedes')
    expect(doc.querySelectorAll('path.edge').length).toBe(1)
    dom.window.close()
  })

  it('expands and collapses the remaining members on demand', async () => {
    const { dom, window } = await mountCanvas(scenePayload())
    const doc = window.document
    const sceneCard = doc.querySelector('.group-card.scene-card') as HTMLElement
    const more = sceneCard.querySelector('.group-more') as HTMLButtonElement
    more.click()
    await new Promise((resolve) => window.setTimeout(resolve, 20))
    expect(sceneCard.querySelectorAll('.member-block.member-hidden').length).toBe(0)
    expect(more.textContent).toBe('收起')
    more.click()
    await new Promise((resolve) => window.setTimeout(resolve, 20))
    expect(sceneCard.querySelectorAll('.member-block.member-hidden').length).toBe(2)
    dom.window.close()
  })

  it('collapses the whole container from its header', async () => {
    const { dom, window } = await mountCanvas(scenePayload())
    const doc = window.document
    const sceneCard = doc.querySelector('.group-card.scene-card') as HTMLElement
    const head = sceneCard.querySelector('.group-head') as HTMLElement
    head.click()
    await new Promise((resolve) => window.setTimeout(resolve, 20))
    expect(sceneCard.classList.contains('collapsed')).toBe(true)
    expect(head.getAttribute('aria-expanded')).toBe('false')
    head.click()
    await new Promise((resolve) => window.setTimeout(resolve, 20))
    expect(sceneCard.classList.contains('collapsed')).toBe(false)
    dom.window.close()
  })

  it('selecting a hidden member reveals it and opens the detail panel', async () => {
    const { dom, window } = await mountCanvas(scenePayload())
    const doc = window.document
    const view = (window as unknown as { __KG_VIEW__?: { selectTopic: (id: string) => void } }).__KG_VIEW__
    // mem-6 is beyond the first 5, so it starts hidden.
    expect(doc.querySelector('.member-block[data-id="mem-6"]')?.classList.contains('member-hidden')).toBe(true)
    view?.selectTopic('mem-6')
    await new Promise((resolve) => window.setTimeout(resolve, 30))
    const block = doc.querySelector('.member-block[data-id="mem-6"]') as HTMLElement
    expect(block.classList.contains('member-hidden')).toBe(false)
    expect(block.classList.contains('active')).toBe(true)
    expect(doc.getElementById('panel')?.classList.contains('open')).toBe(true)
    expect(doc.getElementById('p-title')?.textContent).toBe('片段6')
    dom.window.close()
  })
})
