/**
 * The user's HTML data-report preference, persisted for the Host.
 *
 * One boolean: whether data-analysis answers attach a single-file HTML visual
 * report by default (`data-dashboard` skill) or only offer it as a closing
 * question. The Settings section writes it through the Host route; the prompt
 * section reads it, so the file is the single authority both halves share.
 *
 * A small file under `$DSH_HOME` mirrors the knowledge-base storage settings:
 * no credentials, no document content, one preference the Settings page owns.
 *
 * @module @sparkelf/dsh-officecli/report-settings
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** The preference fields the Settings section may change. */
export interface ReportSettings {
  /** Attach an HTML data report by default instead of asking first. */
  htmlDashboardReport: boolean
}

/** The shipped default: ask first, never attach unasked. */
export const DEFAULT_REPORT_SETTINGS: ReportSettings = { htmlDashboardReport: false }

/**
 * Path of the profile-local preference file.
 * @param home - user home directory, injectable for tests.
 * @param dshHome - `$DSH_HOME` override, injectable for tests.
 * @returns the absolute file path the store reads and writes.
 */
export function reportSettingsPath(home = homedir(), dshHome = process.env.DSH_HOME): string {
  const base = dshHome?.trim() !== '' && dshHome !== undefined ? dshHome : join(home, '.dsh')
  return join(base, 'officecli-settings.json')
}

/**
 * Read the preference file synchronously, tolerating absence and corruption.
 *
 * The prompt section is registered during `apply`, before any await settles, so
 * the initial read is synchronous; the file is a few bytes and read once.
 * @param path - file to read, defaults to {@link reportSettingsPath}.
 * @returns the stored preference, or the default when nothing usable exists.
 */
export function readReportSettingsSync(path = reportSettingsPath()): ReportSettings {
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch {
    // Absent file: the shipped default applies.
    return { ...DEFAULT_REPORT_SETTINGS }
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null
    if (parsed === null || typeof parsed !== 'object') return { ...DEFAULT_REPORT_SETTINGS }
    return { htmlDashboardReport: parsed.htmlDashboardReport === true }
  } catch {
    // Corrupt JSON: fall back to the default rather than failing the plugin.
    return { ...DEFAULT_REPORT_SETTINGS }
  }
}

/**
 * Store the preference atomically (temporary file + rename).
 * @param next - the preference to persist; only the boolean field is kept.
 * @param path - file to write, defaults to {@link reportSettingsPath}.
 * @returns the normalised value actually written.
 */
export function writeReportSettingsSync(next: ReportSettings, path = reportSettingsPath()): ReportSettings {
  const normalized: ReportSettings = { htmlDashboardReport: next.htmlDashboardReport === true }
  mkdirSync(dirname(path), { recursive: true })
  const temporary = path + '.tmp'
  writeFileSync(temporary, JSON.stringify(normalized), 'utf8')
  renameSync(temporary, path)
  return normalized
}
