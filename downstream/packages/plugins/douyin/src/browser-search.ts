/**
 * Optional browser-assisted search fallback: runs an operator-configured
 * command with a JSON request on stdin and reads the raw Douyin search JSON
 * envelope from stdout. The plugin ships `scripts/ego-search.mjs` as one such
 * command; operators can wire any logged-in browser driver.
 * @module @sparkelf/dsh-douyin/browser-search
 */
import { spawn } from 'node:child_process'

/** Maximum stdout bytes accepted from the fallback command (16 MiB). */
const MAX_STDOUT_BYTES = 16 * 1024 * 1024

/** Request passed to the fallback command on stdin. */
export interface BrowserSearchRequest {
  /** Search keyword. */
  keyword: string
  /** Rows per page (1-20). */
  count: number
  /** Result offset, starting at 0. */
  offset: number
  /** Sort order: general, most_liked, or latest. */
  sort: string
  /** Publish-time filter: all, day, week, or half_year. */
  publishTime: string
}

/**
 * Execute one fallback search command and return its stdout text.
 * The command receives `{ keyword, count, offset, sort, publishTime }` as JSON
 * on stdin and must print the raw Douyin `/aweme/v1/web/search/item/` JSON
 * envelope on stdout. It is killed after `timeoutMs`.
 * @param command - shell command line configured by the operator.
 * @param request - search request serialized to the command's stdin.
 * @param timeoutMs - wall-clock timeout for the command.
 * @returns the command's stdout text.
 */
export function runBrowserSearchCommand(command: string, request: BrowserSearchRequest, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { shell: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (error: Error | undefined, value?: string): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error !== undefined) reject(error)
      else resolve(value ?? '')
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* the process may already have exited */ }
      finish(new Error(`浏览器辅助搜索命令超时（${String(timeoutMs)}ms）。`))
    }, timeoutMs)
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      if (Buffer.byteLength(stdout) > MAX_STDOUT_BYTES) {
        try { child.kill('SIGKILL') } catch { /* the process may already have exited */ }
        finish(new Error('浏览器辅助搜索命令输出过大。'))
      }
    })
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      if (stderr.length > 8000) stderr = stderr.slice(-8000)
    })
    child.on('error', (error) => {
      finish(new Error(`无法启动浏览器辅助搜索命令：${error.message}`))
    })
    child.on('close', (code) => {
      if (settled) return
      if (code !== 0) {
        const detail = stderr.trim() === '' ? '' : `：${stderr.trim().slice(0, 300)}`
        finish(new Error(`浏览器辅助搜索命令失败（退出码 ${String(code)}）${detail}`))
        return
      }
      finish(undefined, stdout)
    })
    try {
      child.stdin?.end(JSON.stringify(request))
    } catch {
      // A command that exits before reading stdin still reports through `close`.
    }
  })
}
