import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findPolicyViolations, verifyEvidenceUploadPolicy } from './verify-evidence-upload-policy.ts'

const root = resolve(import.meta.dirname, '..')
const FILES = [
  'scripts/deploy/verify-kit/shot.mjs',
  'scripts/deploy/verify-kit/run-ego.mjs',
  'scripts/deploy/dsh-upload-screenshot',
  'AGENTS.md',
]

function currentSources(): Record<string, string> {
  const sources: Record<string, string> = {}
  for (const file of FILES) sources[file] = readFileSync(resolve(root, file), 'utf8')
  return sources
}

describe('evidence upload policy', () => {
  it('current kit and policy sources satisfy the policy', () => {
    expect(verifyEvidenceUploadPolicy()).toEqual([])
  })

  it.each([
    ['scripts/deploy/verify-kit/shot.mjs', 'local-archive-default', /export function archiveShots\(/u],
    ['scripts/deploy/verify-kit/shot.mjs', 'upload-opt-in', /if \(!publicOk\) throw/u],
    ['scripts/deploy/verify-kit/shot.mjs', 'upload-private-only', /assertRepoPrivate\(repo\)/u],
    ['scripts/deploy/verify-kit/run-ego.mjs', 'collect-archives-locally', /archiveShots\(files,/u],
    ['scripts/deploy/verify-kit/run-ego.mjs', 'upload-requires-public-ok', /args\['public-ok'\]/u],
    ['scripts/deploy/verify-kit/run-ego.mjs', 'upload-passes-public-ok', /publicOk: true/u],
    ['scripts/deploy/dsh-upload-screenshot', 'uploader-opt-in', /--public-ok/u],
    ['scripts/deploy/dsh-upload-screenshot', 'uploader-private-only', /refusing to upload internal screenshots to non-private/u],
    ['AGENTS.md', 'agents-hard-rule', /internal screenshots/u],
    ['AGENTS.md', 'agents-public-ok', /--public-ok/u],
  ])('rejects when %s loses %s', (file, rule, pattern) => {
    const sources = currentSources()
    const text = sources[file]
    if (text === undefined) throw new Error(`missing fixture source: ${file}`)
    sources[file] = text.replace(new RegExp(pattern.source, 'gu'), '')
    const violations = findPolicyViolations(sources)
    expect(violations.some(v => v.file === file && v.rule === rule)).toBe(true)
  })

  it('flags a missing policy source', () => {
    const sources = currentSources()
    delete sources['AGENTS.md']
    expect(findPolicyViolations(sources).some(v => v.rule === 'missing-source')).toBe(true)
  })
})