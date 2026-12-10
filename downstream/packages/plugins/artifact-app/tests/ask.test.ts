/**
 * Cockpit copilot ask endpoint focused tests.
 *
 * Pins the artifact-level scoping contract (sources rebuilt from the HTML's own
 * declarations, seed SQL must hit a declared caliber, cross-source refusal), the
 * SQL guard, the ephemeral conversation store, the rate limiter and the AG-UI
 * streaming answer against a fake DataOps gateway and a scripted llm face.
 */

import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { ArtifactApi } from '../src/api.ts'
import {
  AskConversations,
  AskHttpError,
  AskRateLimiter,
  cockpitCopilotEnabled,
  extractCaliberDeclarations,
  guardAskSql,
  normalizeSql,
  resolveAskContext,
  runAsk,
  type AskLlmFace,
  type AskModelFace,
  type AskProvenance,
} from '../src/ask.ts'

const SEED_SQL = 'SELECT month, SUM(amount) AS amount FROM sales GROUP BY month'
const PROVENANCE: AskProvenance = {
  kind: 'sql',
  resourceRef: 'urn:dataops:resource:123',
  sql: SEED_SQL,
  aggKey: 'amount',
  asOf: '2026-12-08T05:00:00Z',
  label: '月度销售额',
}

const htmlWith = (provenanceJson: string, meta = '<meta name="artifact-app-ai-copilot" content="true">'): string =>
  '<!doctype html><html><head><meta name="artifact-app" content="cockpit">' + meta + '</head><body>'
  + '<div data-slot="charts" data-provenance=\'' + provenanceJson + '\'></div>'
  + '<script>window.artifactApp={ready:function(){}};artifactApp.ready();</script></body></html>'

const HTML = htmlWith(JSON.stringify(PROVENANCE))

describe('meta switch and declarations', () => {
  it('reads the aiCopilot meta in either attribute order and refuses off/absent', () => {
    expect(cockpitCopilotEnabled(HTML)).toBe(true)
    expect(cockpitCopilotEnabled('<meta content="true" name="artifact-app-ai-copilot">')).toBe(true)
    expect(cockpitCopilotEnabled('<meta name="artifact-app-ai-copilot" content="false">')).toBe(false)
    expect(cockpitCopilotEnabled('<meta name="artifact-app" content="cockpit">')).toBe(false)
  })

  it('extracts declarations, decodes entities and skips invalid JSON', () => {
    const html = htmlWith('{&quot;resourceRef&quot;:&quot;urn:x&quot;,&quot;sql&quot;:&quot;SELECT 1 FROM t&quot;}')
      + '<div data-provenance=\'not json\'></div><div data-provenance=\'{"sql":"SELECT 2"}\'></div>'
    const declarations = extractCaliberDeclarations(html)
    expect(declarations).toHaveLength(1)
    expect(declarations[0]).toMatchObject({ resourceRef: 'urn:x', sql: 'SELECT 1 FROM t' })
  })

  it('normalizes SQL case, whitespace and trailing semicolons', () => {
    expect(normalizeSql('  SELECT   month FROM sales;  ')).toBe('select month from sales')
  })
})

describe('resolveAskContext scoping', () => {
  it('resolves sources from the declaration, deriving the alias from the seed FROM', () => {
    const context = resolveAskContext(HTML, PROVENANCE)
    expect(context.sources).toEqual([{ resourceRef: 'urn:dataops:resource:123', alias: 'sales' }])
    expect(context.aliases).toEqual(['sales'])
  })

  it('refuses a foreign resourceRef with 403', () => {
    expect(() => resolveAskContext(HTML, { ...PROVENANCE, resourceRef: 'urn:dataops:resource:999' } as AskProvenance))
      .toThrowError(expect.objectContaining({ status: 403 }))
  })

  it('refuses a seed SQL that hits no declared caliber with 403', () => {
    expect(() => resolveAskContext(HTML, { ...PROVENANCE, sql: 'SELECT * FROM sales' } as AskProvenance))
      .toThrowError(expect.objectContaining({ status: 403 }))
  })

  it('refuses when the copilot meta is off with 409', () => {
    const off = htmlWith(JSON.stringify(PROVENANCE), '')
    expect(() => resolveAskContext(off, PROVENANCE)).toThrowError(expect.objectContaining({ status: 409 }))
  })

  it('refuses the pivot variant with 501 until the bridge lands', () => {
    expect(() => resolveAskContext(HTML, { kind: 'pivot', dashboardId: 'd1', datasetId: 'ds1' }))
      .toThrowError(expect.objectContaining({ status: 501 }))
  })

  it('uses declared sources for multi-table calibers and refuses uncovered tables', () => {
    const multiSql = 'SELECT sales.month, SUM(sales.amount) FROM sales JOIN regions ON regions.id = sales.region GROUP BY sales.month'
    const multi = htmlWith(JSON.stringify({
      resourceRef: 'urn:dataops:resource:123',
      sql: multiSql,
      sources: [{ resourceRef: 'urn:dataops:resource:123', alias: 'sales' }, { resourceRef: 'urn:dataops:resource:456', alias: 'regions' }],
    }))
    const context = resolveAskContext(multi, { kind: 'sql', resourceRef: 'urn:dataops:resource:123', sql: multiSql })
    expect(context.aliases).toEqual(['sales', 'regions'])
    const single = htmlWith(JSON.stringify({ resourceRef: 'urn:dataops:resource:123', sql: multiSql }))
    expect(() => resolveAskContext(single, { kind: 'sql', resourceRef: 'urn:dataops:resource:123', sql: multiSql }))
      .toThrowError(expect.objectContaining({ status: 400 }))
  })
})

describe('guardAskSql', () => {
  it('appends the LIMIT ceiling when missing and rewrites an over-limit LIMIT', () => {
    expect(guardAskSql('SELECT month FROM sales', ['sales'])).toEqual({ ok: true, sql: 'SELECT month FROM sales LIMIT 200' })
    expect(guardAskSql('SELECT month FROM sales LIMIT 500', ['sales'])).toEqual({ ok: true, sql: 'SELECT month FROM sales LIMIT 200' })
    expect(guardAskSql('SELECT month FROM sales LIMIT 5', ['sales'])).toEqual({ ok: true, sql: 'SELECT month FROM sales LIMIT 5' })
  })

  it('refuses writes, DDL, multi-statements, non-SELECT and foreign aliases', () => {
    expect(guardAskSql('DELETE FROM sales', ['sales']).ok).toBe(false)
    expect(guardAskSql('SELECT 1; DROP TABLE sales', ['sales']).ok).toBe(false)
    expect(guardAskSql('UPDATE sales SET amount=0', ['sales']).ok).toBe(false)
    expect(guardAskSql('SELECT * INTO OUTFILE \'/tmp/x\' FROM sales', ['sales']).ok).toBe(false)
    expect(guardAskSql('SELECT month FROM other_table', ['sales']).ok).toBe(false)
    expect(guardAskSql('SHOW TABLES', ['sales']).ok).toBe(false)
    expect(guardAskSql('WITH x AS (SELECT 1) SELECT * FROM x', ['sales']).ok).toBe(false)
    expect(guardAskSql('WITH x AS (SELECT 1) SELECT * FROM x', ['x'])).toEqual({ ok: true, sql: 'WITH x AS (SELECT 1) SELECT * FROM x LIMIT 200' })
  })
})

describe('AskRateLimiter', () => {
  it('spends the window budget then refuses', () => {
    const rate = new AskRateLimiter(2)
    expect(rate.take('k')).toBe(true)
    expect(rate.take('k')).toBe(true)
    expect(rate.take('k')).toBe(false)
    expect(rate.take('other')).toBe(true)
  })
})

describe('AskConversations', () => {
  it('keeps turns bounded and evicts expired conversations', () => {
    const conversations = new AskConversations(1000, 2, 2)
    const first = conversations.create('app-1', PROVENANCE as never)
    conversations.appendTurn(first.id, { question: 'q1', sql: 'SELECT 1', answer: 'a1' })
    conversations.appendTurn(first.id, { question: 'q2', sql: 'SELECT 2', answer: 'a2' })
    conversations.appendTurn(first.id, { question: 'q3', sql: 'SELECT 3', answer: 'a3' })
    expect(conversations.get(first.id)?.turns.map((turn) => turn.question)).toEqual(['q2', 'q3'])
    const second = conversations.create('app-1', PROVENANCE as never)
    conversations.create('app-1', PROVENANCE as never)
    expect(conversations.get(first.id)).toBeUndefined()
    expect(conversations.get(second.id)).toBeDefined()
  })

  it('expires conversations after the TTL', () => {
    vi.useFakeTimers()
    try {
      const conversations = new AskConversations(1000)
      const entry = conversations.create('app-1', PROVENANCE as never)
      vi.advanceTimersByTime(1001)
      expect(conversations.get(entry.id)).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })
})

/** Scripted llm face: modify returns a guarded SQL, explain streams text, lists return JSON arrays. */
const scriptedLlm = (modifySql: string): AskLlmFace & { prompts: string[] } => {
  const prompts: string[] = []
  return {
    prompts,
    async *stream(options) {
      prompts.push((options.system ?? '') + '\n' + options.messages.map((message) => message.content.map((part) => part.text).join('')).join('\n'))
      const system = options.system ?? ''
      const text = system.includes('只输出一个 JSON 对象')
        ? JSON.stringify({ sql: modifySql })
        : system.includes('JSON 字符串数组')
          ? '["按区域下钻看构成？","同比去年如何？"]'
          : '11 月销售额为 100，口径为 SUM(amount)。'
      yield { type: 'block-start', index: 0 }
      for (const piece of text.match(/.{1,7}/gu) ?? []) {
        yield { type: 'text-delta', index: 0, text: piece }
      }
      yield { type: 'finish', index: 0 }
    },
  }
}

const fakeModel: AskModelFace = { currentSelection: () => ({ provider: 'test', model: 'test-model' }) }

/** Fake request/response pair capturing the SSE stream. */
const fakeHttp = () => {
  const request = Object.assign(new EventEmitter(), {
    method: 'POST',
    url: '/dsh-artifact-app/ask',
    headers: {},
    async *[Symbol.asyncIterator]() { /* no body read in runAsk */ },
  })
  const record = { status: 0, headers: {} as Record<string, string>, body: '' }
  const response = {
    headersSent: false,
    writeHead: (status: number, headers?: Record<string, string>) => {
      record.status = status
      Object.assign(record.headers, headers ?? {})
      ;(response as { headersSent: boolean }).headersSent = true
    },
    write: (chunk: string) => { record.body += chunk },
    end: (body?: string) => { record.body += body ?? '' },
  }
  return { request, response, record }
}

/** Parse captured SSE frames into [event, data] pairs. */
const frames = (body: string): Array<[string, Record<string, unknown>]> =>
  body.split('\n\n').filter((frame) => frame.includes('data:')).map((frame) => {
    const event = /event: (.+)/u.exec(frame)?.[1] ?? 'message'
    const data = JSON.parse(/data: (.+)/u.exec(frame)?.[1] ?? '{}') as Record<string, unknown>
    return [event, data]
  })

describe('runAsk streaming', () => {
  const apiWith = (queryReply: { status: number; body: string }) => {
    const api = new ArtifactApi('http://dataops.test', { resolve: async () => 'ws-jwt' }, 5000)
    vi.stubGlobal('fetch', vi.fn(async () => ({
      status: queryReply.status,
      ok: queryReply.status === 200,
      text: async () => queryReply.body,
      headers: { get: () => 'application/json; charset=utf-8' },
    })))
    return api
  }

  it('streams modify → truth table → explanation → follow-ups and keeps the conversation', async () => {
    const api = apiWith({ status: 200, body: JSON.stringify({ status: 'completed', columns: ['month', 'amount'], rows: [['2026-11', 100]], rowCount: 1 }) })
    const llm = scriptedLlm("SELECT month, SUM(amount) AS amount FROM sales WHERE month = '2026-11' GROUP BY month LIMIT 10")
    const conversations = new AskConversations()
    const { request, response, record } = fakeHttp()
    await runAsk({ api, conversations, llm: () => llm, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: request as never,
      response: response as never,
      html: HTML,
      authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: PROVENANCE, mode: 'ask', question: '11 月销售额多少？' },
    })
    expect(record.status).toBe(200)
    expect(record.headers['content-type']).toContain('text/event-stream')
    const events = frames(record.body)
    const sequence = events.map(([event]) => event).filter((event, index, all) => event !== 'TEXT_MESSAGE_CONTENT' || all[index - 1] !== 'TEXT_MESSAGE_CONTENT')
    expect(sequence).toEqual([
      'RUN_STARTED', 'TOOL_CALL_START', 'TOOL_CALL_ARGS', 'TOOL_CALL_END',
      'CUSTOM', 'TEXT_MESSAGE_START', 'TEXT_MESSAGE_CONTENT', 'TEXT_MESSAGE_END', 'CUSTOM', 'RUN_FINISHED',
    ])
    const truth = events.find(([event, data]) => event === 'CUSTOM' && data.name === 'truth-table')?.[1]
    expect(truth?.value).toMatchObject({ columns: ['month', 'amount'], rows: [['2026-11', 100]], rowCount: 1 })
    const answer = events.filter(([event]) => event === 'TEXT_MESSAGE_CONTENT').map(([, data]) => data.delta).join('')
    expect(answer).toContain('11 月销售额为 100')
    const follow = events.find(([event, data]) => event === 'CUSTOM' && data.name === 'follow-ups')?.[1]
    const conversationId = (follow?.value as { conversationId?: string }).conversationId
    expect(conversationId).toBeDefined()
    expect(conversations.get(conversationId!)?.turns).toHaveLength(1)

    // Follow-up in the same conversation carries the prior turn into the modify prompt.
    const second = fakeHttp()
    await runAsk({ api, conversations, llm: () => llm, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: second.request as never,
      response: second.response as never,
      html: HTML,
      authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: PROVENANCE, mode: 'ask', question: '那 10 月呢？', conversationId },
    })
    expect(llm.prompts.some((prompt) => prompt.includes('11 月销售额多少？') && prompt.includes('那 10 月呢？'))).toBe(true)
    vi.unstubAllGlobals()
  })

  it('suggest mode emits recommendations as the first CUSTOM frame', async () => {
    const api = apiWith({ status: 200, body: '{}' })
    const llm = scriptedLlm(SEED_SQL)
    const { request, response, record } = fakeHttp()
    await runAsk({ api, conversations: new AskConversations(), llm: () => llm, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: request as never,
      response: response as never,
      html: HTML,
      authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: PROVENANCE, mode: 'suggest', question: '' },
    })
    const events = frames(record.body)
    expect(events[0]![0]).toBe('RUN_STARTED')
    expect(events[1]![0]).toBe('CUSTOM')
    expect(events[1]![1]).toMatchObject({ name: 'suggestions', value: { questions: ['按区域下钻看构成？', '同比去年如何？'] } })
    vi.unstubAllGlobals()
  })

  it('emits RUN_ERROR when the gateway refuses the modified SQL', async () => {
    const api = apiWith({ status: 400, body: JSON.stringify({ message: 'SQL 使用的资源与 sources 声明不一致。' }) })
    const llm = scriptedLlm('SELECT month FROM sales LIMIT 10')
    const { request, response, record } = fakeHttp()
    await runAsk({ api, conversations: new AskConversations(), llm: () => llm, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: request as never,
      response: response as never,
      html: HTML,
      authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: PROVENANCE, mode: 'ask', question: '环比？' },
    })
    const events = frames(record.body)
    const error = events.find(([event]) => event === 'RUN_ERROR')
    expect(error?.[1].message).toContain('sources 声明不一致')
    vi.unstubAllGlobals()
  })

  it('refuses cross-source and missing llm before any SSE byte', async () => {
    const api = apiWith({ status: 200, body: '{}' })
    const llm = scriptedLlm(SEED_SQL)
    const cross = fakeHttp()
    await expect(runAsk({ api, conversations: new AskConversations(), llm: () => llm, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: cross.request as never,
      response: cross.response as never,
      html: HTML,
      authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: { ...PROVENANCE, resourceRef: 'urn:foreign' } as AskProvenance, mode: 'ask', question: 'x' },
    })).rejects.toThrowError(expect.objectContaining({ status: 403 }))
    expect(cross.record.status).toBe(0)
    const noLlm = fakeHttp()
    await expect(runAsk({ api, conversations: new AskConversations(), llm: () => undefined, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: noLlm.request as never,
      response: noLlm.response as never,
      html: HTML,
      authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: PROVENANCE, mode: 'ask', question: 'x' },
    })).rejects.toThrowError(expect.objectContaining({ status: 503 }))
    vi.unstubAllGlobals()
  })
})

describe('AskHttpError', () => {
  it('carries the HTTP status', () => {
    const error = new AskHttpError(403, '越源拒绝')
    expect(error.status).toBe(403)
    expect(error.message).toBe('越源拒绝')
  })
})

describe('runAsk schema injection for time/dimension follow-ups', () => {
  it('injects the resource schema into the SQL-modification prompt (grand-total seed + 环比 follow-up)', async () => {
    const grandTotalSql = 'SELECT COUNT(*) AS order_cnt, ROUND(SUM(order_amount_wan), 2) AS amount_wan FROM equipment_order'
    const prov: AskProvenance = { kind: 'sql', resourceRef: 'urn:dataops:resource:6', sql: grandTotalSql, aggKey: 'order_amount_wan_sum', label: '订单总额' }
    const html = htmlWith(JSON.stringify(prov))
    // resource.metadata returns columns including order_date (absent from the grand-total seed);
    // data.query returns the truth table. Before the fix the modify prompt carried no schema.
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => {
      const op = (JSON.parse(init.body) as { operationRef: string }).operationRef
      const body = op === 'resource.metadata'
        ? JSON.stringify({ resources: [{ resourceRef: 'urn:dataops:resource:6', columns: [{ name: 'order_date', dataType: 'DATE' }, { name: 'order_amount_wan', dataType: 'DECIMAL' }, { name: 'on_time_flag', dataType: 'INT' }] }] })
        : JSON.stringify({ status: 'completed', columns: ['ym', 'amount'], rows: [['2026-11', 100]], rowCount: 1 })
      return { status: 200, ok: true, text: async () => body, headers: { get: () => 'application/json; charset=utf-8' } }
    }))
    const api = new ArtifactApi('http://dataops.test', { resolve: async () => 'ws-jwt' }, 5000)
    const llm = scriptedLlm('SELECT YEAR(order_date)*100+MONTH(order_date) AS ym, ROUND(SUM(order_amount_wan),2) AS amount FROM equipment_order GROUP BY YEAR(order_date)*100+MONTH(order_date) ORDER BY ym LIMIT 200')
    const { request, response, record } = fakeHttp()
    await runAsk({ api, conversations: new AskConversations(), llm: () => llm, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: request as never,
      response: response as never,
      html,
      authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: prov, mode: 'ask', question: '上一周期金额环比变化多少？' },
    })
    expect(record.status).toBe(200)
    const modifyPrompt = llm.prompts.find((prompt) => prompt.includes('只输出一个 JSON 对象'))
    expect(modifyPrompt).toBeDefined()
    expect(modifyPrompt).toContain('表结构')
    expect(modifyPrompt).toContain('order_date')
    vi.unstubAllGlobals()
  })
})

describe('runAsk JSON-contract retry on prose response', () => {
  /** llm face that returns prose on the first JSON request and valid JSON on the retry. */
  const proseThenJson = (json: string, kind: 'object' | 'array') => {
    const state = { calls: 0, prompts: [] as string[] }
    const llm: AskLlmFace = {
      async *stream(options) {
        const system = options.system ?? ''
        state.prompts.push(system)
        let text: string
        if (system.includes('只输出一个 JSON 对象') || system.includes('只输出一个 JSON 字符串数组')) {
          state.calls += 1
          text = state.calls === 1 ? '抱歉，我需要更多信息才能回答。' : json
        } else {
          text = '答案为 100。'
        }
        yield { type: 'block-start', index: 0 }
        for (const piece of text.match(/.{1,7}/gu) ?? []) yield { type: 'text-delta', index: 0, text: piece }
        yield { type: 'finish', index: 0 }
      },
    }
    return { llm, state, kind }
  }

  it('retries the SQL modification once when the model first returns prose', async () => {
    const api = new ArtifactApi('http://dataops.test', { resolve: async () => 'ws-jwt' }, 5000)
    vi.stubGlobal('fetch', vi.fn(async () => ({
      status: 200, ok: true,
      text: async () => JSON.stringify({ status: 'completed', columns: ['month', 'amount'], rows: [['2026-11', 100]], rowCount: 1 }),
      headers: { get: () => 'application/json; charset=utf-8' },
    })))
    const { llm, state } = proseThenJson(JSON.stringify({ sql: "SELECT month, SUM(amount) AS amount FROM sales WHERE month = '2026-11' GROUP BY month LIMIT 10" }), 'object')
    const { request, response, record } = fakeHttp()
    await runAsk({ api, conversations: new AskConversations(), llm: () => llm, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: request as never, response: response as never, html: HTML, authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: PROVENANCE, mode: 'ask', question: '11 月销售额多少？' },
    })
    expect(record.status).toBe(200)
    expect(state.calls).toBe(2)
    expect(record.body).toContain('truth-table')
    expect(record.body).not.toContain('RUN_ERROR')
    vi.unstubAllGlobals()
  })

  it('retries suggestion generation once when the model first returns prose', async () => {
    const api = new ArtifactApi('http://dataops.test', { resolve: async () => 'ws-jwt' }, 5000)
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, text: async () => '{}', headers: { get: () => 'application/json; charset=utf-8' } })))
    const { llm, state } = proseThenJson('["环比上一周期？","口径是什么？"]', 'array')
    const { request, response, record } = fakeHttp()
    await runAsk({ api, conversations: new AskConversations(), llm: () => llm, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: request as never, response: response as never, html: HTML, authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: PROVENANCE, mode: 'suggest', question: '' },
    })
    expect(record.status).toBe(200)
    expect(state.calls).toBe(2)
    expect(record.body).toContain('suggestions')
    expect(record.body).not.toContain('RUN_ERROR')
    vi.unstubAllGlobals()
  })
})
describe('runAsk prose salvage (model answers non-JSON)', () => {
  const proseLlm = (modifyText: string, suggestText: string): AskLlmFace => ({
    async *stream(options) {
      const system = options.system ?? ''
      const text = system.includes('只输出一个 JSON 对象') ? modifyText : system.includes('只输出一个 JSON 字符串数组') ? suggestText : '答案为 100。'
      yield { type: 'block-start', index: 0 }
      for (const piece of text.match(/.{1,7}/gu) ?? []) yield { type: 'text-delta', index: 0, text: piece }
      yield { type: 'finish', index: 0 }
    },
  })
  const apiOk = () => {
    const api = new ArtifactApi('http://dataops.test', { resolve: async () => 'ws-jwt' }, 5000)
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, text: async () => JSON.stringify({ status: 'completed', columns: ['month', 'amount'], rows: [['2026-11', 100]], rowCount: 1 }), headers: { get: () => 'application/json; charset=utf-8' } })))
    return api
  }

  it('salvages SQL from a prose code fence when JSON is absent', async () => {
    const api = apiOk()
    const llm = proseLlm("好的，我来改参。\n```sql\nSELECT month, SUM(amount) AS amount FROM sales WHERE month = '2026-11' GROUP BY month LIMIT 10\n```\n以上为查询。", '["环比？"]')
    const { request, response, record } = fakeHttp()
    await runAsk({ api, conversations: new AskConversations(), llm: () => llm, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: request as never, response: response as never, html: HTML, authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: PROVENANCE, mode: 'ask', question: '11 月销售额多少？' },
    })
    expect(record.status).toBe(200)
    expect(record.body).toContain('truth-table')
    expect(record.body).not.toContain('RUN_ERROR')
    vi.unstubAllGlobals()
  })

  it('salvages suggestion questions from prose lines when JSON is absent', async () => {
    const api = apiOk()
    const llm = proseLlm('{"sql":"SELECT 1"}', '推荐问题：\n1. 环比上一周期变化多少？\n2. 统计口径是什么？\n3. 按区域下钻构成如何？')
    const { request, response, record } = fakeHttp()
    await runAsk({ api, conversations: new AskConversations(), llm: () => llm, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: request as never, response: response as never, html: HTML, authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: PROVENANCE, mode: 'suggest', question: '' },
    })
    expect(record.status).toBe(200)
    expect(record.body).toContain('suggestions')
    expect(record.body).toContain('环比上一周期变化多少？')
    expect(record.body).not.toContain('RUN_ERROR')
    vi.unstubAllGlobals()
  })
})

describe('runAsk JSON-mode response format', () => {
  /** Scripted llm face recording each call's system prompt and responseFormat. */
  const capturingLlm = (): AskLlmFace & { calls: Array<{ system: string; responseFormat?: 'text' | 'json_object' }> } => {
    const calls: Array<{ system: string; responseFormat?: 'text' | 'json_object' }> = []
    return {
      calls,
      async *stream(options) {
        const system = options.system ?? ''
        calls.push({ system, responseFormat: options.responseFormat })
        const text = system.includes('只输出一个 JSON 对象')
          ? JSON.stringify({ sql: 'SELECT month, SUM(amount) AS amount FROM sales LIMIT 10' })
          : system.includes('JSON 字符串数组')
            ? '["按区域下钻看构成？"]'
            : '11 月销售额为 100。'
        yield { type: 'text-delta', index: 0, text }
        yield { type: 'finish', index: 0 }
      },
    }
  }
  const apiOk = () => {
    const api = new ArtifactApi('http://dataops.test', { resolve: async () => 'ws-jwt' }, 5000)
    vi.stubGlobal('fetch', vi.fn(async () => ({
      status: 200,
      ok: true,
      text: async () => JSON.stringify({ status: 'completed', columns: ['month', 'amount'], rows: [['2026-11', 100]], rowCount: 1 }),
      headers: { get: () => 'application/json; charset=utf-8' },
    })))
    return api
  }
  const run = (llm: AskLlmFace, mode: 'ask' | 'suggest') => {
    const { request, response, record } = fakeHttp()
    return runAsk({ api: apiOk(), conversations: new AskConversations(), llm: () => llm, model: () => fakeModel, logger: { warn: () => undefined } }, {
      request: request as never, response: response as never, html: HTML, authorization: 'Bearer ws-jwt',
      ask: { artifactId: 'app-1', provenance: PROVENANCE, mode, question: mode === 'ask' ? '11 月销售额多少？' : '' },
    }).then(() => record)
  }

  it('suggest 与 modify 传 json_object，解释与追问保持 prose', async () => {
    const llm = capturingLlm()
    const record = await run(llm, 'ask')
    expect(record.body).not.toContain('RUN_ERROR')
    const modify = llm.calls.filter(call => call.system.includes('只输出一个 JSON 对象'))
    const explain = llm.calls.filter(call => call.system.includes('基于真值表'))
    const follow = llm.calls.filter(call => call.system.includes('值得继续追问'))
    expect(modify.length).toBeGreaterThan(0)
    expect(explain.length).toBeGreaterThan(0)
    expect(follow.length).toBeGreaterThan(0)
    for (const call of modify) expect(call.responseFormat).toBe('json_object')
    for (const call of [...explain, ...follow]) expect(call.responseFormat).toBeUndefined()
    vi.unstubAllGlobals()
  })

  it('suggest 模式每次调用都传 json_object', async () => {
    const llm = capturingLlm()
    const record = await run(llm, 'suggest')
    expect(record.body).toContain('suggestions')
    expect(llm.calls.length).toBeGreaterThan(0)
    for (const call of llm.calls) expect(call.responseFormat).toBe('json_object')
    vi.unstubAllGlobals()
  })
})
