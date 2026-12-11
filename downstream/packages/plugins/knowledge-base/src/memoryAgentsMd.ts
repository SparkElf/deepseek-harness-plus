/**
 * Guardian curation of the user's AGENTS.md (the general-must instruction channel).
 *
 * `rule` is no longer a sibling memory category: a general/scene-independent
 * obligation lives in AGENTS.md, curated by the memory guardian. This module
 * owns ONLY the write protocol; the generality judgment (strictly general, or
 * governance counts above threshold + fairly general) is made by the guardian
 * LLM per the memory skill. An explicit user global hard directive bypasses the
 * evidence gate and is written directly.
 *
 * Write protocol (review absorption #2):
 * - comment fences `<!-- dsh:auto:start/end -->` isolate the guardian section;
 *   everything outside the fences is user-locked and never touched;
 * - hard cap of {@link AGENTS_MD_AUTO_MAX_LINES} lines inside the fences;
 * - snapshot freeze for Prompt Cache: DSH reads AGENTS.md at session start /
 *   compaction, so the guardian writes only between rounds (dream/idle), never
 *   mid-session — a running session keeps its frozen snapshot;
 * - dedupe/merge/prune is the guardian's job (read first, then write the full
 *   desired section); identical lines are deduped deterministically here;
 * - every changed write leaves a git commit trail when the file sits in a repo.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-agents-md
 */
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { promisify } from 'node:util'
import { writeFileAtomic } from './memoryBindings.ts'

const execFileAsync = promisify(execFile)

/** Fence that opens the guardian-owned auto section. */
export const AGENTS_MD_AUTO_START = '<!-- dsh:auto:start -->'
/** Fence that closes the guardian-owned auto section. */
export const AGENTS_MD_AUTO_END = '<!-- dsh:auto:end -->'
/** Hard cap of lines inside the fences (guardian must merge/prune beyond it). */
export const AGENTS_MD_AUTO_MAX_LINES = 150

/** One curated rule line. `sourceRef` is the evidence gate (memory entry / governance rule id). */
export interface AgentsMdRule {
  text: string
  sourceRef?: string
}

/** Parsed AGENTS.md: user-locked areas plus the fenced auto section. */
export interface AgentsMdDocument {
  userBefore: string
  autoLines: string[]
  userAfter: string
  hasFence: boolean
}

export class AgentsMdError extends Error {
  readonly code: 'invalid-fence' | 'overflow' | 'missing-evidence' | 'invalid-rule'
  constructor(code: AgentsMdError['code'], message: string) {
    super(message)
    this.name = 'AgentsMdError'
    this.code = code
  }
}

const isErrnoCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === code

/** Split one AGENTS.md text into user-locked areas and the fenced auto lines. */
export function parseAgentsMd(text: string): AgentsMdDocument {
  const lines = text.split('\n')
  const start = lines.findIndex(line => line.trim() === AGENTS_MD_AUTO_START)
  const end = lines.findIndex(line => line.trim() === AGENTS_MD_AUTO_END)
  if (start < 0 && end < 0) return { userBefore: text, autoLines: [], userAfter: '', hasFence: false }
  if (start < 0 || end < 0 || end <= start) {
    throw new AgentsMdError('invalid-fence', 'AGENTS.md has a broken dsh:auto fence pair; refusing to write (repair the fences manually first)')
  }
  return {
    userBefore: lines.slice(0, start).join('\n'),
    autoLines: lines.slice(start + 1, end),
    userAfter: lines.slice(end + 1).join('\n'),
    hasFence: true,
  }
}

/** Reassemble the document; user areas keep their exact bytes. */
export function renderAgentsMd(doc: AgentsMdDocument): string {
  if (!doc.hasFence && doc.autoLines.length === 0) return doc.userBefore
  const sections = [doc.userBefore, AGENTS_MD_AUTO_START, ...doc.autoLines, AGENTS_MD_AUTO_END]
  if (doc.userAfter !== '') sections.push(doc.userAfter)
  const text = sections.filter(section => section !== '').join('\n')
  // A document with nothing after the closing fence keeps the POSIX trailing
  // newline; user bytes before/after the fences are never altered.
  return doc.userAfter === '' ? `${text}\n` : text
}

/** One rule → one bullet line; the source ref stays visible for audit. */
function ruleLine(rule: AgentsMdRule): string {
  const text = rule.text.replace(/\s+/gu, ' ').trim()
  const ref = rule.sourceRef?.replace(/\s+/gu, ' ').trim()
  return ref === undefined || ref === '' ? `- ${text}` : `- ${text}（source: ${ref}）`
}

/**
 * Pure curation: replace the auto section with the desired rules (deduped,
 * single-line, capped). The user-locked areas are carried through untouched.
 * `explicitUserDirective` bypasses the per-rule evidence gate.
 */
export function curateAgentsMdText(
  existing: string,
  rules: readonly AgentsMdRule[],
  options: { explicitUserDirective?: boolean } = {},
): { text: string; autoLines: string[]; changed: boolean } {
  const doc = parseAgentsMd(existing)
  const seen = new Set<string>()
  const autoLines: string[] = []
  for (const rule of rules) {
    if (typeof rule.text !== 'string' || rule.text.trim() === '') {
      throw new AgentsMdError('invalid-rule', 'every curated rule needs a non-empty text')
    }
    if (options.explicitUserDirective !== true && (rule.sourceRef === undefined || rule.sourceRef.trim() === '')) {
      throw new AgentsMdError(
        'missing-evidence',
        'a curated rule needs a sourceRef (memory entry / governance rule id); only an explicit user global directive may bypass the gate',
      )
    }
    const line = ruleLine(rule)
    const key = line.replace(/\s+/gu, ' ').trim().toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    autoLines.push(line)
  }
  if (autoLines.length > AGENTS_MD_AUTO_MAX_LINES) {
    throw new AgentsMdError(
      'overflow',
      `the dsh:auto section is capped at ${String(AGENTS_MD_AUTO_MAX_LINES)} lines; got ${String(autoLines.length)} — merge/prune before writing`,
    )
  }
  const next: AgentsMdDocument = { ...doc, autoLines, hasFence: doc.hasFence || autoLines.length > 0 }
  const text = renderAgentsMd(next)
  return { text, autoLines, changed: text !== existing }
}

/** Read the current auto section and the user-area size (for guardian read/merge). */
export async function readAgentsMdAutoSection(path: string): Promise<{
  exists: boolean
  autoLines: string[]
  userLineCount: number
  cap: number
}> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if (isErrnoCode(error, 'ENOENT')) return { exists: false, autoLines: [], userLineCount: 0, cap: AGENTS_MD_AUTO_MAX_LINES }
    throw error
  }
  const doc = parseAgentsMd(text)
  const userLines = `${doc.userBefore}\n${doc.userAfter}`.split('\n').filter(line => line.trim() !== '').length
  return { exists: true, autoLines: doc.autoLines, userLineCount: userLines, cap: AGENTS_MD_AUTO_MAX_LINES }
}

/**
 * Curate one AGENTS.md file: fenced replace + hard cap + atomic write + git
 * commit trail. A missing file is created (user area empty). Git failures are
 * reported, never thrown — the file write is the authority, the commit is the
 * audit trail.
 */
export async function curateAgentsMdFile(options: {
  path: string
  rules: readonly AgentsMdRule[]
  explicitUserDirective?: boolean
  now?: string
}): Promise<{ changed: boolean; lineCount: number; commit?: string; gitNote?: string }> {
  let existing = ''
  try {
    existing = await readFile(options.path, 'utf8')
  } catch (error) {
    if (!isErrnoCode(error, 'ENOENT')) throw error
  }
  const { text, autoLines, changed } = curateAgentsMdText(existing, options.rules, {
    ...(options.explicitUserDirective === undefined ? {} : { explicitUserDirective: options.explicitUserDirective }),
  })
  if (!changed) return { changed: false, lineCount: autoLines.length }
  await writeFileAtomic(options.path, text)
  const stamp = options.now ?? new Date().toISOString()
  const message = `memory-guardian: curate AGENTS.md auto section (${String(autoLines.length)} rules, ${stamp})`
  try {
    const dir = dirname(options.path)
    const inside = await execFileAsync('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'])
    if (inside.stdout.trim() !== 'true') return { changed: true, lineCount: autoLines.length, gitNote: 'not a git work tree; commit trail skipped' }
    await execFileAsync('git', ['-C', dir, 'add', '--', options.path])
    await execFileAsync('git', ['-C', dir, 'commit', '-m', message, '--', options.path])
    const head = await execFileAsync('git', ['-C', dir, 'rev-parse', 'HEAD'])
    return { changed: true, lineCount: autoLines.length, commit: head.stdout.trim() }
  } catch (error) {
    return {
      changed: true,
      lineCount: autoLines.length,
      gitNote: `git commit trail failed: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}
