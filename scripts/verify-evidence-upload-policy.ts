/** Reject regressions of the local-first, private-only evidence upload policy in the shared verify kit. */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')

/** One policy violation: a required guard missing from a kit or policy source. */
export interface PolicyViolation {
  /** Repository-relative path with forward slashes. */
  file: string
  /** Which required guard is absent. */
  rule: string
}

/** Required guard patterns per repository-relative source. */
const REQUIRED: Record<string, { rule: string; pattern: RegExp }[]> = {
  'scripts/deploy/verify-kit/shot.mjs': [
    { rule: 'local-archive-default', pattern: /export function archiveShots\(/u },
    { rule: 'upload-opt-in', pattern: /if \(!publicOk\) throw/u },
    { rule: 'upload-private-only', pattern: /assertRepoPrivate\(repo\)/u },
  ],
  'scripts/deploy/verify-kit/run-ego.mjs': [
    { rule: 'collect-archives-locally', pattern: /archiveShots\(files,/u },
    { rule: 'upload-requires-public-ok', pattern: /args\['public-ok'\]/u },
    { rule: 'upload-passes-public-ok', pattern: /publicOk: true/u },
  ],
  'scripts/deploy/dsh-upload-screenshot': [
    { rule: 'uploader-opt-in', pattern: /--public-ok/u },
    { rule: 'uploader-private-only', pattern: /refusing to upload internal screenshots to non-private/u },
  ],
  'AGENTS.md': [
    { rule: 'agents-hard-rule', pattern: /internal screenshots/u },
    { rule: 'agents-public-ok', pattern: /--public-ok/u },
  ],
}

/**
 * Find missing policy guards across the kit and policy sources.
 * @param sources - map of repository-relative path to source text.
 * @returns violations in declared order; empty when every guard is present.
 */
export function findPolicyViolations(sources: Record<string, string>): PolicyViolation[] {
  const violations: PolicyViolation[] = []
  for (const [file, guards] of Object.entries(REQUIRED)) {
    const text = sources[file]
    if (text === undefined) {
      violations.push({ file, rule: 'missing-source' })
      continue
    }
    for (const { rule, pattern } of guards) if (!pattern.test(text)) violations.push({ file, rule })
  }
  return violations
}

/**
 * Read the kit and policy sources from the repository and verify the upload policy.
 * @returns violations; empty when the local-first, private-only guards are present.
 */
export function verifyEvidenceUploadPolicy(): PolicyViolation[] {
  const sources: Record<string, string> = {}
  for (const file of Object.keys(REQUIRED)) sources[file] = readFileSync(resolve(root, file), 'utf8')
  return findPolicyViolations(sources)
}

const violations = verifyEvidenceUploadPolicy()
if (violations.length > 0) {
  console.error('verify-evidence-upload-policy failed:')
  for (const violation of violations) console.error(`  ${violation.file}: missing ${violation.rule}`)
  process.exit(1)
}
console.log('verify-evidence-upload-policy: local-first, private-only evidence upload guards present.')