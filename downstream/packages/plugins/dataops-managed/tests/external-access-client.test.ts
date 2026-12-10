/** The External Access client helpers: snippet shapes and same-origin key management calls. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildMcpSnippet,
  fetchMcpAccess,
  fetchMcpKeys,
  issueMcpKey,
  revokeMcpKey,
  type McpEndpoints,
} from '../src/client/external-access-client.ts'

const ENDPOINTS: McpEndpoints = {
  knowledge: 'https://wanxiang.example.com/api/ai/knowledge-mcp',
  dataQuery: 'https://wanxiang.example.com/api/ai/data-query/mcp',
  agentTools: 'https://wanxiang.example.com/api/ai/agent-tools-mcp',
}

afterEach(() => { vi.unstubAllGlobals() })

describe('buildMcpSnippet', () => {
  it('generates the Cursor/generic remote-server shape with a credential placeholder', () => {
    for (const kind of ['cursor', 'generic'] as const) {
      const parsed = JSON.parse(buildMcpSnippet(kind, ENDPOINTS)) as { mcpServers: Record<string, { url: string; headers: Record<string, string> }> }
      expect(Object.keys(parsed.mcpServers)).toEqual(['wanxiang-knowledge', 'wanxiang-data-query', 'wanxiang-agent'])
      expect(parsed.mcpServers['wanxiang-agent']!.url).toBe(ENDPOINTS.agentTools)
      expect(parsed.mcpServers['wanxiang-knowledge']!.headers.Authorization).toBe('Bearer <credential>')
    }
  })

  it('generates the Claude Desktop mcp-remote bridge shape', () => {
    const parsed = JSON.parse(buildMcpSnippet('claude-desktop', ENDPOINTS)) as { mcpServers: Record<string, { command: string; args: string[] }> }
    const entry = parsed.mcpServers['wanxiang-agent']!
    expect(entry.command).toBe('npx')
    expect(entry.args).toEqual(['-y', 'mcp-remote', ENDPOINTS.agentTools, '--header', 'Authorization: Bearer <credential>'])
  })
})

describe('external access fetch helpers', () => {
  it('narrows the access answer and rejects malformed bodies', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ endpoints: ENDPOINTS }) })))
    expect(await fetchMcpAccess()).toEqual(ENDPOINTS)
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ endpoints: { knowledge: 1 } }) })))
    expect(await fetchMcpAccess()).toBeNull()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503 })))
    expect(await fetchMcpAccess()).toBeNull()
  })

  it('lists masked key rows and rejects a malformed list', async () => {
    const row = { id: 'k1', name: 'n', keyPrefix: 'wxmcp_abcdef', expiresAt: null, revokedAt: null, lastUsedAt: null, createdAt: '2026-12-11T00:00:00Z' }
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [row] })))
    expect(await fetchMcpKeys()).toEqual([row])
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [{ id: 1 }] })))
    expect(await fetchMcpKeys()).toBeNull()
  })

  it('issues with name and optional expiry, returning the one-time plaintext', async () => {
    const calls: { body?: string }[] = []
    vi.stubGlobal('fetch', vi.fn(async (_input: unknown, init?: RequestInit) => {
      calls.push({ body: typeof init?.body === 'string' ? init.body : undefined })
      return { ok: true, json: async () => ({ id: 'k2', name: 'n', key: 'wxmcp_secret', keyPrefix: 'wxmcp_sec', expiresAt: null, revokedAt: null, lastUsedAt: null, createdAt: '2026-12-11T00:00:00Z' }) }
    }))
    const issued = await issueMcpKey('Claude Desktop', null)
    expect(issued?.key).toBe('wxmcp_secret')
    expect(JSON.parse(calls[0]!.body!)).toEqual({ name: 'Claude Desktop' })
    await issueMcpKey('k', '2027-01-01T00:00:00.000Z')
    expect(JSON.parse(calls[1]!.body!)).toEqual({ name: 'k', expiresAt: '2027-01-01T00:00:00.000Z' })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 403 })))
    expect(await issueMcpKey('k', null)).toBeNull()
  })

  it('revokes through DELETE and reports refusal', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
      urls.push(String(input))
      expect(init?.method).toBe('DELETE')
      return { ok: true }
    }))
    expect(await revokeMcpKey('k 1')).toBe(true)
    expect(urls[0]).toBe('/integrations/dataops/mcp-keys/k%201')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })))
    expect(await revokeMcpKey('k1')).toBe(false)
  })
})