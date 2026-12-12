/**
 * Classify a pull-request change set for the hosted CI skip filters.
 *
 * A bump-only pull request carries version/pin manifests, lockfiles, and Agent
 * Notes only — no source, build configuration, or documentation changes. The
 * `pr-scope` job in ci.yml, release.yml, and release-vendor.yml feeds this
 * classifier the pull request's changed-file list and labels and publishes two
 * outputs: `bump-only` gates the contract suite and the declarations contract,
 * and `pack-skippable` gates the release pack jobs. Dependency layout, issue
 * policy, and issue lifecycle run on every pull request regardless.
 *
 * Usage: node scripts/ci-pr-scope.mjs <changed-files.txt>
 * PR_LABELS carries the JSON array of pull-request label names. The script
 * prints GitHub Actions output lines (`bump-only=…`, `pack-skippable=…`).
 */

import { readFileSync } from 'node:fs'

/**
 * Manifest, pin, lockfile, and note paths a bump-only change set may touch.
 * The manifest entries are the bump surface of `scripts/release/bump-plus.mjs`
 * plus the downstream plugin manifests and the source-base pin a release bump
 * advances; everything else — source, tsconfig, docs, scripts, workflows,
 * vendor, patches — keeps the full CI.
 */
const BUMP_ONLY_PATHS = [
  /^packages\/bundle\/[^/]+\/package\.json$/u,
  /^packages\/plus\/[^/]+\/package\.json$/u,
  /^downstream\/packages\/plugins\/[^/]+\/package\.json$/u,
  /^downstream\/upstream\.lock\.json$/u,
  /^pnpm-lock\.yaml$/u,
  /^\.agents\/notes\//u,
]

/**
 * Whether the CI skip filters may treat a pull request as bump-only.
 *
 * The `base-upgrade` label always wins: an upgrade rebases the official layer,
 * so the declarations contract must measure the new upstream baseline. The
 * `bump-only` label is the explicit assertion by the pull-request author that
 * the change carries no source; without it every changed path must match the
 * bump surface. An empty change set classifies as not bump-only so a degenerate
 * diff runs the full CI.
 * @param files - repository-relative changed paths with `/` separators.
 * @param labels - pull-request label names.
 * @returns true when the gated jobs may skip.
 */
export function isBumpOnlyChangeSet(files, labels) {
  if (labels.includes('base-upgrade')) return false
  if (labels.includes('bump-only')) return true
  return files.length > 0 && files.every(file => BUMP_ONLY_PATHS.some(pattern => pattern.test(file)))
}

/**
 * Whether the release pack jobs may skip: the mechanical whitelist without the
 * `bump-only` label. The release families pack `@deepseek-ai` and vendor
 * sources, so any path outside the bump surface keeps pack verification even
 * when the author asserted the label; a `base-upgrade` pull request always
 * packs because it moves the official layer.
 * @param files - repository-relative changed paths with `/` separators.
 * @param labels - pull-request label names.
 * @returns true when both pack jobs may skip.
 */
export function isPackSkippableChangeSet(files, labels) {
  return !labels.includes('base-upgrade') && isBumpOnlyChangeSet(files, [])
}

function main() {
  const listPath = process.argv[2]
  if (listPath === undefined) throw new Error('usage: ci-pr-scope.mjs <changed-files.txt> (PR_LABELS env carries the JSON label array)')
  const files = readFileSync(listPath, 'utf8').split('\n').map(line => line.trim()).filter(line => line !== '')
  const labels = JSON.parse(process.env.PR_LABELS ?? '[]')
  if (!Array.isArray(labels)) throw new Error('ci-pr-scope: PR_LABELS must be a JSON array of label names')
  process.stdout.write(`bump-only=${isBumpOnlyChangeSet(files, labels)}\n`)
  process.stdout.write(`pack-skippable=${isPackSkippableChangeSet(files, labels)}\n`)
}

if (process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  main()
}
