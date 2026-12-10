import type { ApiClientState, ApiResponse } from '../types.ts'
import type { ApiExchangeFormat, ApiExportDocument } from '../import-export.ts'

export async function apiClientCall<T>(method: string, payload: Record<string, unknown> = {}): Promise<T> {
  // 按 document base 解析：门户把 DSH 挂在 per-tab 路径前缀 /dsh/t/<token>/ 下，
  // 路由令牌必须随每个工作区请求上送；根挂载时结果与原来一致。
  const base = new URL(document.baseURI)
  const prefix = base.pathname.endsWith('/') ? base.pathname : `${base.pathname}/`
  const response = await fetch(prefix + 'dsh-api-client/api/' + method, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
  const value = await response.json() as T | { error: string }
  if (!response.ok) throw new Error((value as { error: string }).error)
  return value as T
}
export function loadApiState(): Promise<ApiClientState> { return apiClientCall('state') }
export interface ExecuteResult { response: ApiResponse; state: ApiClientState }
export interface ImportResult { workspaceId: string; state: ApiClientState }
export type ExportResult = ApiExportDocument
export type { ApiExchangeFormat }
