/**
 * Best-effort operation audit over an append-only JSONL file. Recording is
 * synchronous to schedule and asynchronous to write, ordered per logger, and
 * never throws into a connector operation: a missing/unwritable file reports
 * through `onError` and subsequent operations continue unaffected.
 * @module @sparkelf/dsh-wechat/audit
 */
import { appendFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { QuoteTarget } from './protocol.ts'

/** One audited connector operation kind. */
export type AuditAction =
  | 'send'
  | 'send_image'
  | 'send_file'
  | 'revoke'
  | 'whitelist.add'
  | 'whitelist.remove'
  | 'whitelist.enable'
  | 'whitelist.disable'
  | 'whitelist.reset'
  | 'whitelist.setAgent'
  | 'config.update'
  | 'inbound'

/** One audit entry before the logger stamps its ISO timestamp. */
export interface AuditEntry {
  action: AuditAction
  roomId?: string
  agentId?: string
  text?: string
  atWxids?: string[]
  quote?: QuoteTarget
  fields?: string[]
  ok: boolean
  error?: string
  msgId?: string
}

/** One JSONL record as written to disk. */
export interface AuditRecord extends AuditEntry {
  /** ISO-8601 timestamp when the operation was recorded. */
  time: string
}

/** Longest message text kept in one audit record, in characters. */
export const AUDIT_TEXT_LIMIT = 200

/** Truncate audited message text to the fixed character budget. */
export function truncateAuditText(text: string): string {
  return text.length > AUDIT_TEXT_LIMIT ? text.slice(0, AUDIT_TEXT_LIMIT) : text
}

/**
 * Resolve the audit log path: an explicit configured path wins; otherwise use
 * `$DSH_HOME/wechat-audit.jsonl` (falling back to `~/.dsh`).
 * @param configured value of the `auditLogPath` config field; empty uses the default.
 * @param env environment supplying `DSH_HOME`; defaults to the process environment.
 * @param home home directory used when `DSH_HOME` is unset; defaults to the OS home.
 * @returns absolute path of the JSONL audit file.
 */
export function resolveAuditLogPath(configured: string, env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  const trimmed = configured.trim()
  if (trimmed !== '') return resolve(trimmed)
  const dshHome = env.DSH_HOME?.trim() ?? ''
  return join(dshHome !== '' ? dshHome : join(home, '.dsh'), 'wechat-audit.jsonl')
}

/** Append one newline-terminated JSON line, creating the parent directory. */
export async function appendAuditLine(path: string, line: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await appendFile(path, line, 'utf8')
}

/** Injectable appender used by tests to observe writes or simulate failures. */
export type AuditAppend = (path: string, line: string) => Promise<void>

/** Construction inputs of an {@link AuditLogger}. */
export interface AuditLoggerOptions {
  /** Whether audit recording is currently enabled; read per record. */
  enabled: () => boolean
  /** The configured path value; read per record so config edits apply live. */
  path: () => string
  /** Appender override; defaults to {@link appendAuditLine}. */
  append?: AuditAppend
  /** Clock override; defaults to the system clock. */
  now?: () => Date
  /** Called with a write/format failure without propagating to callers. */
  onError?: (error: unknown) => void
}

/** Ordered, best-effort JSONL audit writer. */
export class AuditLogger {
  private queue: Promise<void> = Promise.resolve()

  /**
   * @param options live enable/path readers and optional appender/clock hooks.
   */
  constructor(private readonly options: AuditLoggerOptions) {}

  /**
   * Schedule one audit record; no-op while disabled. Never throws.
   * @param entry audited operation facts; text is truncated to {@link AUDIT_TEXT_LIMIT}.
   */
  record(entry: AuditEntry): void {
    if (!this.options.enabled()) return
    try {
      const normalized: AuditRecord = {
        time: (this.options.now?.() ?? new Date()).toISOString(),
        ...entry,
        ...entry.text === undefined ? {} : { text: truncateAuditText(entry.text) },
      }
      const line = `${JSON.stringify(normalized)}\n`
      const path = resolveAuditLogPath(this.options.path())
      const append = this.options.append ?? appendAuditLine
      this.queue = this.queue
        .then(() => append(path, line))
        .catch((error: unknown) => { this.reportError(error) })
    } catch (error) {
      this.reportError(error)
    }
  }

  /** Wait for every record scheduled so far to finish writing (successfully or not). */
  flush(): Promise<void> {
    return this.queue
  }

  private reportError(error: unknown): void {
    try {
      this.options.onError?.(error)
    } catch {
      // A failing error reporter must not reject the audit queue or the operation.
    }
  }
}
