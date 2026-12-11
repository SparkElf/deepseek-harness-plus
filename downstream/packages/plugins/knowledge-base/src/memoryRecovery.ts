/**
 * Recovery of clean (zero-frontmatter) per-entry files whose SQLite authority
 * row is missing — the orphan state left behind when a write populated the file
 * but not `kb_memory_meta`, or when an index database lost its rows.
 *
 * The on-disk evidence is the body projection ({@link renderMemoryEntryBody})
 * plus the human-readable ## Sources section ({@link memorySourcesLines}). This
 * module is the inverse projection: it parses those two surfaces back into one
 * entry. Fields the clean layout never carried (tags, entities, sourceSession,
 * sourceSeqs, origin, …) are NOT invented: they stay unset unless an
 * authoritative snapshot hint supplies them, and unrecoverable lifecycle inputs
 * take a documented conservative system default (privacy `private`, factKind
 * `clarification`). Every default and unresolved pointer is reported in
 * `notes` so the caller can write an audit trail.
 *
 * Pure: no filesystem, no SQLite. The store resolves `supersedesDisplay`
 * against the full id/title universe and decides the incoming supersede chain.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-recovery
 */
import {
  MEMORY_SOURCES_MARKER,
  normalizeMemoryType,
  validateMemoryEntry,
  type AnyMemoryEntry,
} from './memoryTypes.ts'
import {
  MEMORY_SOURCES_COPY,
  renderMemoryEntryBody,
  type MemorySourcesLocale,
} from './memoryDisplay.ts'

/** Evidence the caller may supply on top of the file's own body + Sources. */
export interface MemoryEntryRecoveryHints {
  /** File creation time from git history (first-add commit, ISO); operator-derived. */
  createdAt?: string
  /**
   * An authoritative entry snapshot (e.g. `entry_json` from a backup index).
   * Used losslessly when its body render still matches the file; otherwise only
   * its metadata fields are merged over the content parsed from the current file.
   */
  entry?: AnyMemoryEntry
}

export interface CleanFileRecovery {
  /** The recovered entry; undefined when the file lacks the required content fields. */
  entry?: AnyMemoryEntry
  /** Unresolved `替代` display (short id or title); the store resolves it. */
  supersedesDisplay?: string
  /** Derivation audit lines: defaults applied, evidence sources, unresolved pointers. */
  notes: string[]
}

/** The three deduplicating per-entry types a clean file can hold. */
type RecoverableType = 'preference' | 'lesson' | 'fact'

/** Body projection key prefixes per type, in render order. */
const FIELD_PREFIXES: Record<RecoverableType, ReadonlyArray<readonly [string, string]>> = {
  preference: [['app: ', 'app'], ['topic: ', 'topic']],
  lesson: [
    ['error: ', 'errorSignature'], ['context: ', 'context'], ['solution: ', 'solution'],
    ['applies to: ', 'appliesTo'], ['aliases: ', 'aliases'],
  ],
  fact: [['scope: ', 'scope'], ['key: ', 'key'], ['statement: ', 'statement']],
}

/** The required content fields whose absence makes a file unrecoverable. */
const REQUIRED_FIELDS: Record<RecoverableType, readonly string[]> = {
  preference: ['topic', 'value'],
  lesson: ['errorSignature', 'context', 'solution'],
  fact: ['key', 'statement'],
}

/** The trailing free-text content field of each type's projection. */
const CONTENT_FIELD: Record<RecoverableType, string> = {
  preference: 'value',
  lesson: 'solution',
  fact: 'statement',
}

const SOURCES_LABEL = /^- (?:来源|Source)[：:]\s*(.*)$/u
const SOURCES_TIME = /^- (?:时间|Time)[：:]\s*(.*)$/u
const SOURCES_EVIDENCE_HEADER = /^- (?:证据|Evidence)[：:]?\s*$/u
const SOURCES_EVIDENCE_ITEM = /^ {2}- (.*)$/u
const SOURCES_SUPERSEDES = /^- (?:替代|Supersedes)[：:]\s*(.*)$/u

interface ParsedSources {
  sourceLabel?: string
  sourceTime?: string
  evidence: string[]
  supersedesDisplay?: string
}

/** Parse the human-readable Sources bullets back into the fields they project. */
function parseSources(section: string): ParsedSources {
  const parsed: ParsedSources = { evidence: [] }
  let inEvidence = false
  for (const line of section.split('\n')) {
    const label = SOURCES_LABEL.exec(line)
    if (label !== null) {
      inEvidence = false
      const value = label[1]!.trim()
      // The neutral fallback label means the original sourceLabel was empty (or
      // literally the fallback); the two are indistinguishable, so leave it unset.
      if (value !== '' && value !== MEMORY_SOURCES_COPY.zh.fallback && value !== MEMORY_SOURCES_COPY.en.fallback) {
        parsed.sourceLabel = value
      }
      continue
    }
    const time = SOURCES_TIME.exec(line)
    if (time !== null) {
      inEvidence = false
      const value = time[1]!.trim()
      if (value !== '') parsed.sourceTime = value
      continue
    }
    if (SOURCES_EVIDENCE_HEADER.test(line)) {
      inEvidence = true
      continue
    }
    const item = SOURCES_EVIDENCE_ITEM.exec(line)
    if (item !== null && inEvidence) {
      const value = item[1]!.trim()
      if (value !== '') parsed.evidence.push(value)
      continue
    }
    const supersedes = SOURCES_SUPERSEDES.exec(line)
    if (supersedes !== null) {
      inEvidence = false
      const value = supersedes[1]!.trim()
      if (value !== '') parsed.supersedesDisplay = value
      continue
    }
    if (line.trim() !== '') inEvidence = false
  }
  return parsed
}

/**
 * Split the projection into structured fields and the optional free body.
 *
 * A key line starts a field; other lines continue it. A blank line ends the
 * structured region only when no known key follows — otherwise it is internal
 * to a multi-line field. The trailing block after the separating blank is the
 * free body (`renderMemoryEntryBody` appends it after one blank line).
 */
function parseProjection(type: RecoverableType, projection: string): { fields: Map<string, string>; body: string } {
  const prefixes = FIELD_PREFIXES[type]
  const lines = projection.split('\n')
  const keyAt = (index: number): string | undefined => {
    const line = lines[index] ?? ''
    return prefixes.find(([prefix]) => line.startsWith(prefix))?.[1]
  }
  const fields = new Map<string, string>()
  const bodyLines: string[] = []
  let current: string | undefined
  let inBody = false
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!
    if (inBody) {
      bodyLines.push(line)
      continue
    }
    const key = keyAt(index)
    if (key !== undefined) {
      current = key
      fields.set(key, line.slice(prefixes.find(([, field]) => field === key)![0].length))
      continue
    }
    if (current === undefined) continue
    // preference renders `value` as the raw block after the single-line `topic:`
    // key — continuation lines belong to the implicit value field, not topic.
    if (type === 'preference' && current === 'topic') {
      current = 'value'
      fields.set('value', line)
      continue
    }
    if (line.trim() === '') {
      // Blank: internal to a multi-line field when another key follows, else the
      // free-body separator.
      let laterKey = false
      for (let ahead = index + 1; ahead < lines.length; ahead += 1) {
        if (keyAt(ahead) !== undefined) { laterKey = true; break }
      }
      if (laterKey) {
        fields.set(current, `${fields.get(current) ?? ''}\n${line}`)
      } else {
        inBody = true
      }
      continue
    }
    fields.set(current, `${fields.get(current) ?? ''}\n${line}`)
  }
  for (const [key, value] of fields) fields.set(key, value.replace(/\s+$/u, ''))
  return { fields, body: bodyLines.join('\n').trim() }
}

/** Metadata fields an authoritative snapshot may restore; content never comes from it on divergence. */
const SNAPSHOT_METADATA_FIELDS = [
  'privacy', 'origin', 'tags', 'entities', 'sourceSession', 'sourceSeqs', 'scenario', 'taskType',
  'credentialRef', 'updatedAt', 'supersededBy',
] as const

/**
 * Recover one clean per-entry file into an entry, from body + Sources evidence
 * plus optional caller hints. Never invents content: see the module comment.
 */
export function recoverMemoryEntryFromCleanFile(
  type: RecoverableType,
  id: string,
  text: string,
  options: { hints?: MemoryEntryRecoveryHints; fallbackCreatedAt: string; locale?: MemorySourcesLocale },
): CleanFileRecovery {
  const notes: string[] = []
  const hints = options.hints
  const markerAt = text.indexOf(MEMORY_SOURCES_MARKER)
  const bodyPart = (markerAt < 0 ? text : text.slice(0, markerAt)).replace(/\n+$/u, '')
  const sourcesPart = markerAt < 0 ? '' : text.slice(markerAt + MEMORY_SOURCES_MARKER.length)
  const sources = parseSources(sourcesPart)

  // The first line is the rendered display title; the projection follows the blank.
  const bodyLines = bodyPart.split('\n')
  let displayTitle: string | undefined
  let projection = bodyPart
  if (bodyLines[0]?.startsWith('# ')) {
    displayTitle = bodyLines[0].slice(2).trim()
    const blank = bodyLines.findIndex((line, index) => index > 0 && line.trim() === '')
    projection = blank < 0 ? '' : bodyLines.slice(blank + 1).join('\n')
  }

  const snapshot = hints?.entry
  const snapshotUsable = snapshot !== undefined && snapshot.id === id && normalizeMemoryType(snapshot.type) === type
  // Lossless path: the snapshot's body render still equals the file's projection.
  if (snapshotUsable && renderMemoryEntryBody(snapshot).replace(/\n+$/u, '') === projection.replace(/\n+$/u, '')) {
    notes.push('source=hint-entry(lossless body match)')
    return { entry: { ...snapshot, type } as AnyMemoryEntry, notes }
  }

  const { fields, body } = parseProjection(type, projection)
  const missing = REQUIRED_FIELDS[type].filter(field => (fields.get(field) ?? '').trim() === '')
  if (missing.length > 0) {
    notes.push(`unrecoverable: missing ${missing.join(', ')}`)
    return { notes }
  }

  const listOf = (field: string): string[] | undefined => {
    const raw = fields.get(field)
    if (raw === undefined || raw.trim() === '') return undefined
    const items = raw.split(',').map(item => item.trim()).filter(item => item !== '')
    return items.length > 0 ? items : undefined
  }

  const entry: Record<string, unknown> = {
    id,
    type,
    privacy: 'private',
    status: 'active',
  }
  if (type === 'preference') {
    entry.topic = fields.get('topic')
    entry.value = fields.get(CONTENT_FIELD[type])
    const app = fields.get('app')
    if (app !== undefined && app.trim() !== '') entry.app = app.trim()
  } else if (type === 'lesson') {
    entry.errorSignature = fields.get('errorSignature')
    entry.context = fields.get('context')
    entry.solution = fields.get(CONTENT_FIELD[type])
    const appliesTo = listOf('appliesTo')
    if (appliesTo !== undefined) entry.appliesTo = appliesTo
    const aliases = listOf('aliases')
    if (aliases !== undefined) entry.aliases = aliases
  } else {
    entry.factKind = 'clarification'
    entry.key = fields.get('key')
    entry.statement = fields.get(CONTENT_FIELD[type])
    const scope = fields.get('scope')
    if (scope !== undefined && scope.trim() !== '') entry.scope = scope.trim()
  }
  if (body !== '') {
    entry.body = body
    notes.push('free-body separated at first blank after structured fields')
  }
  if (displayTitle !== undefined && displayTitle !== '') entry.displayTitle = displayTitle
  if (sources.sourceLabel !== undefined) entry.sourceLabel = sources.sourceLabel
  if (sources.sourceTime !== undefined) entry.sourceTime = sources.sourceTime
  if (sources.evidence.length > 0) entry.evidence = sources.evidence

  // createdAt: git hint > Sources time > caller fallback (file mtime). All evidence.
  if (hints?.createdAt !== undefined && hints.createdAt.trim() !== '') {
    entry.createdAt = hints.createdAt
    notes.push('createdAt=git-hint')
  } else if (sources.sourceTime !== undefined) {
    entry.createdAt = sources.sourceTime
    notes.push('createdAt=sources-time')
  } else {
    entry.createdAt = options.fallbackCreatedAt
    notes.push('createdAt=file-mtime')
  }
  notes.push('privacy=private(default)')
  if (type === 'fact') notes.push('factKind=clarification(default)')

  // Divergent snapshot: restore only metadata; the current file owns the content.
  if (snapshotUsable) {
    for (const field of SNAPSHOT_METADATA_FIELDS) {
      const value = (snapshot as unknown as Record<string, unknown>)[field]
      if (value !== undefined) entry[field] = value
    }
    if (snapshot.createdAt !== undefined && snapshot.createdAt.trim() !== '') {
      entry.createdAt = snapshot.createdAt
      notes.push('createdAt=hint-entry')
    }
    if (snapshot.sourceLabel !== undefined && snapshot.sourceLabel.trim() !== '') entry.sourceLabel = snapshot.sourceLabel
    if (snapshot.sourceTime !== undefined && snapshot.sourceTime.trim() !== '') entry.sourceTime = snapshot.sourceTime
    if (snapshot.displayTitle !== undefined && snapshot.displayTitle.trim() !== '') entry.displayTitle = snapshot.displayTitle
    if (snapshot.supersedes !== undefined && snapshot.supersedes.trim() !== '') entry.supersedes = snapshot.supersedes
    if (snapshot.status !== undefined) entry.status = snapshot.status
    if (snapshot.type === 'fact' && snapshot.factKind !== undefined) entry.factKind = snapshot.factKind
    if (snapshot.type === 'preference' && snapshot.app !== undefined && entry.app === undefined) entry.app = snapshot.app
    notes.push('metadata=hint-entry(body diverged; content from current file)')
    // The snapshot supplied the real values; drop the default notes it replaces.
    if (snapshot.privacy !== undefined) notes.splice(notes.indexOf('privacy=private(default)'), 1)
    if (snapshot.type === 'fact' && snapshot.factKind !== undefined) notes.splice(notes.indexOf('factKind=clarification(default)'), 1)
  }

  const issues = validateMemoryEntry(entry)
  if (issues.length > 0) {
    notes.push(...issues.map(issue => `invalid: ${issue.message}`))
    return { notes }
  }
  return {
    entry: entry as unknown as AnyMemoryEntry,
    ...(sources.supersedesDisplay === undefined ? {} : { supersedesDisplay: sources.supersedesDisplay }),
    notes,
  }
}
