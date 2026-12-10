import type { SshManagerState } from '../types.ts'

export async function sshApi<T>(method: string, payload: Record<string, unknown> = {}): Promise<T> {
  // 按 document base 解析，携带门户 per-tab 路径前缀（/dsh/t/<token>/）。
  const base = new URL(document.baseURI)
  const prefix = base.pathname.endsWith('/') ? base.pathname : `${base.pathname}/`
  const response = await fetch(prefix + 'dsh-ssh-manager/api/' + method, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
  const value = await response.json() as T | { error: string }
  if (!response.ok) throw new Error((value as { error: string }).error)
  return value as T
}

export function loadSshState(): Promise<SshManagerState> { return sshApi('state') }
