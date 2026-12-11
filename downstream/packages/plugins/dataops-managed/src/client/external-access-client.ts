/** Same-origin External Access panel calls: unified MCP URLs and the caller's own MCP API keys. */

import { tabUrl } from './tab-url.ts'

/** Route the plugin's Host half serves for the unified MCP entry URLs. */
export const MCP_ACCESS_PATH = 'integrations/dataops/mcp-access'
/** Route the plugin's Host half serves for MCP API key management. */
export const MCP_KEYS_PATH = 'integrations/dataops/mcp-keys'

/** The three unified MCP entry URLs an external client configures. */
export interface McpEndpoints {
  knowledge: string
  dataQuery: string
  agentTools: string
}

/** One API key row as the panel lists it; the plaintext never returns after issuance. */
export interface McpApiKeyRow {
  id: string
  name: string
  keyPrefix: string
  expiresAt: string | null
  revokedAt: string | null
  lastUsedAt: string | null
  createdAt: string
}

/** The issuance answer: the only place the plaintext key appears. */
export interface IssuedMcpApiKey extends McpApiKeyRow {
  key: string
}

/** External client shapes the panel generates configuration snippets for. */
export type McpClientKind = 'claude-desktop' | 'cursor' | 'generic'

function asEndpoints(value: unknown): McpEndpoints | null {
  if (typeof value !== 'object' || value === null) return null
  const record = (value as { endpoints?: unknown }).endpoints
  if (typeof record !== 'object' || record === null) return null
  const { knowledge, dataQuery, agentTools } = record as Record<string, unknown>
  if (typeof knowledge !== 'string' || typeof dataQuery !== 'string' || typeof agentTools !== 'string') return null
  return { knowledge, dataQuery, agentTools }
}

function asKeyRow(value: unknown): McpApiKeyRow | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.name !== 'string' || typeof record.keyPrefix !== 'string') return null
  const nullableString = (field: unknown): string | null => (typeof field === 'string' ? field : null)
  return {
    id: record.id,
    name: record.name,
    keyPrefix: record.keyPrefix,
    expiresAt: nullableString(record.expiresAt),
    revokedAt: nullableString(record.revokedAt),
    lastUsedAt: nullableString(record.lastUsedAt),
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : '',
  }
}

/** Read the unified MCP entry URLs; null when the answer is not the expected shape. */
export async function fetchMcpAccess(): Promise<McpEndpoints | null> {
  const response = await fetch(tabUrl(MCP_ACCESS_PATH))
  if (!response.ok) return null
  return asEndpoints(await response.json())
}

/** List the caller's own keys; null when the answer is not the expected shape. */
export async function fetchMcpKeys(): Promise<McpApiKeyRow[] | null> {
  const response = await fetch(tabUrl(MCP_KEYS_PATH))
  if (!response.ok) return null
  const body: unknown = await response.json()
  if (!Array.isArray(body)) return null
  const rows: McpApiKeyRow[] = []
  for (const entry of body) {
    const row = asKeyRow(entry)
    if (row === null) return null
    rows.push(row)
  }
  return rows
}

/** Issue one key; the answer carries the one-time plaintext, or null on failure. */
export async function issueMcpKey(name: string, expiresAt: string | null): Promise<IssuedMcpApiKey | null> {
  const response = await fetch(tabUrl(MCP_KEYS_PATH), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, ...(expiresAt === null ? {} : { expiresAt }) }),
  })
  if (!response.ok) return null
  const body: unknown = await response.json()
  const row = asKeyRow(body)
  if (row === null || typeof (body as { key?: unknown }).key !== 'string') return null
  return { ...row, key: (body as { key: string }).key }
}

/** Revoke one of the caller's own keys; true when the portal accepted it. */
export async function revokeMcpKey(id: string): Promise<boolean> {
  const response = await fetch(tabUrl(`${MCP_KEYS_PATH}/${encodeURIComponent(id)}`), { method: 'DELETE' })
  return response.ok
}

/**
 * Build one client configuration snippet for the three unified endpoints. The credential
 * placeholder stays a placeholder: the panel never embeds a real token into copied text.
 * @param kind - client shape to generate.
 * @param endpoints - unified MCP entry URLs of this deployment.
 * @returns the JSON configuration text the user copies into their client.
 */
export function buildMcpSnippet(kind: McpClientKind, endpoints: McpEndpoints): string {
  const entries: [string, string][] = [
    ['wanxiang-knowledge', endpoints.knowledge],
    ['wanxiang-data-query', endpoints.dataQuery],
    ['wanxiang-agent', endpoints.agentTools],
  ]
  if (kind === 'claude-desktop') {
    const servers = Object.fromEntries(entries.map(([name, url]) => [name, {
      command: 'npx',
      args: ['-y', 'mcp-remote', url, '--header', 'Authorization: Bearer <credential>'],
    }]))
    return JSON.stringify({ mcpServers: servers }, null, 2)
  }
  const servers = Object.fromEntries(entries.map(([name, url]) => [name, {
    url,
    headers: { Authorization: 'Bearer <credential>' },
  }]))
  return JSON.stringify({ mcpServers: servers }, null, 2)
}
