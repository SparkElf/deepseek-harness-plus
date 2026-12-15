/**
 * Classify a pull-request change set for the hosted CI skip filters.
 *
 * A bump-only pull request carries version/pin manifests, lockfiles, and Agent
 * Notes only — no source, build configuration, or documentation changes. The
 * `pr-scope` job in `ci.yml` feeds this classifier the pull request's
 * changed-file list and labels and publishes `bump-only` (and `pack-skippable`
 * for callers that inspect the mechanical bump surface) so pure bump/note PRs
 * skip `checks`. A docs-only pull request carries documentation, website, Agent
 * Note, root Markdown, and spec/test files only; it publishes `docs-only` so the
 * `checks` job skips its dependency-policy and typecheck steps while governance
 * still runs.
 *
 * An install-chain pull request touches any path the team image's install chain
 * consumes; it publishes `install-chain` so the `pr-scope` job posts the
 * `Install-chain rehearsal` commit status as pending until the local serial-heavy
 * image rehearsal (scripts/deploy/rehearse-team-image.mjs) reports the verdict for
 * the same head sha. Non-install-chain pull requests get that status as success.
 *
 * Usage: node scripts/ci-pr-scope.mjs <changed-files.txt>
 * PR_LABELS carries the JSON array of pull-request label names. The script
 * prints GitHub Actions output lines (`bump-only=…`, `docs-only=…`,
 * `pack-skippable=…`, `install-chain=…`).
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
 * Documentation, note, root-Markdown, and spec/test paths a docs-only change
 * set may touch. A docs-only set changes no manifest, so the dependency policy
 * is unchanged, and needs no compiler.
 */
const DOCS_ONLY_PATHS = [
  /^docs\//u,
  /^website\//u,
  /^\.agents\/notes\//u,
  /^[^/]+\.md$/u,
  /\.(spec|test)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u,
]

/**
 * Prefixes whose spec/test files keep the full checks: vendored sources ride the
 * vendor sync procedure and downstream plugins ride the plus-line release.
 */
const DOCS_ONLY_EXCLUDED_PREFIXES = [/^vendor\//u, /^downstream\//u]

/**
 * Paths the team image's install chain consumes, from governance proposal B
 * (process-governance-audit). Any one of them in the change set requires the
 * pre-merge image rehearsal: apply and the profile install graph it merges
 * (`apply.ts`, `profile.ts`), the single-source pnpmfile template
 * (`profile-pnpmfile.ts`, #974), the install-merge spec that pins them, the
 * shipped-lockfile generator and its spec, the personal-release builder and the
 * build-script spec, the image's apply entry, the plus-cli-src Dockerfile whose
 * lockfile layers select frozen versus online install, and the shipped
 * per-edition profile lockfiles.
 */
const INSTALL_CHAIN_PATHS = [
  /^packages\/bundle\/plus\/src\/apply\.ts$/u,
  /^packages\/bundle\/plus\/src\/profile\.ts$/u,
  /^packages\/bundle\/plus\/src\/profile-pnpmfile\.ts$/u,
  /^packages\/bundle\/plus\/tests\/install-merge\.spec\.ts$/u,
  /^packages\/bundle\/plus\/profile-lockfile\//u,
  /^scripts\/release\/generate-profile-lockfile\.mjs$/u,
  /^scripts\/release\/generate-profile-lockfile\.spec\.ts$/u,
  /^scripts\/deploy\/build-personal-release\.sh$/u,
  /^scripts\/deploy\/build-release-scripts\.spec\.ts$/u,
  /^images\/workspace\/context\/apply-plus\.sh$/u,
  /^images\/workspace\/context\/Dockerfile\.plus-cli-src$/u,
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
 * Whether the CI skip filters may treat a pull request as docs-only.
 *
 * Mechanical whitelist only: no label asserts it, because a label cannot prove
 * the diff carries no source. The `base-upgrade` label always wins. An empty
 * change set classifies as not docs-only so a degenerate diff runs the full checks.
 * @param files - repository-relative changed paths with `/` separators.
 * @param labels - pull-request label names.
 * @returns true when the docs-only gated steps may skip.
 */
export function isDocsOnlyChangeSet(files, labels) {
  if (labels.includes('base-upgrade')) return false
  return files.length > 0 && files.every(file =>
    DOCS_ONLY_PATHS.some(pattern => pattern.test(file))
    && !DOCS_ONLY_EXCLUDED_PREFIXES.some(pattern => pattern.test(file)))
}

/**
 * Whether the change set requires the pre-merge team-image install-chain rehearsal.
 *
 * Any-match, not all-match: one install-chain path beside unrelated files still
 * changes what the image installs. The `base-upgrade` label always wins because a
 * source-base advance re-runs the image's whole source install; the explicit
 * `install-chain` label lets an author assert an install surface outside the
 * mechanical list. No label can hide a listed path: `bump-only` does not exempt it.
 * An empty change set classifies as not install-chain.
 * @param files - repository-relative changed paths with `/` separators.
 * @param labels - pull-request label names.
 * @returns true when the image rehearsal gate applies.
 */
export function isInstallChainChangeSet(files, labels) {
  if (labels.includes('base-upgrade')) return true
  if (labels.includes('install-chain')) return true
  return files.some(file => INSTALL_CHAIN_PATHS.some(pattern => pattern.test(file)))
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
  process.stdout.write(`docs-only=${isDocsOnlyChangeSet(files, labels)}\n`)
  process.stdout.write(`pack-skippable=${isPackSkippableChangeSet(files, labels)}\n`)
  process.stdout.write(`install-chain=${isInstallChainChangeSet(files, labels)}\n`)
}

if (process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  main()
}
