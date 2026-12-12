# Agent Note: CI bump-only skip filters

Status: implemented

English | [中文](2026-12-12-ci-bump-only-skip-filters.zh.md)

## Problem

After the [KEEP17 rebuild](2026-12-11-ci-rebuild-keep17-contracts.md) and the [orphan-mode retirement](2026-12-12-ci-orphan-modes-and-doc-graphs-retirement.md), every pull request still ran the contract suite (~3–4 min), the declarations before/after/verdict chain (~4 min), and both release pack jobs (~4 min) on hosted runners. Release-bump pull requests carry only version/pin manifests, lockfiles, and Agent Notes; the source-oriented suites re-verify unchanged source on every bump. The user's discretion: 「CI 太冗余能删就删」 — delete what is redundant.

## Decision

A `pr-scope` job in `ci.yml`, `release.yml`, and `release-vendor.yml` runs [scripts/ci-pr-scope.mjs](../../../../scripts/ci-pr-scope.mjs) over the pull request's changed-file list (`git diff --name-only --no-renames` between base and head; `--no-renames` keeps both sides of a rename so a source file renamed into a note path cannot pass). The job checks out the merge ref, not the head: `pull_request` workflows come from the merge commit, and a head branch cut before the filters landed carries no classifier script in its own tree, so the merge tree supplies it from the base while the head sha is fetched only for the diff. Job outputs cannot cross workflows, so each workflow carries its own copy; the release copies run only on `pull_request` events. Every gated job's condition names the classifier result explicitly (`needs.pr-scope.result != 'success'`): GitHub skips a job transitively when any needed ancestor fails unless the job's own `if` carries a status function, so a failed or skipped scope job leaves every gated job running the full CI.

The bump whitelist is the observed bump surface: `packages/bundle/*/package.json` (the profile pins live inside this manifest), `packages/plus/*/package.json` (the [bump-plus](../../../../scripts/release/bump-plus.mjs) member glob), `downstream/packages/plugins/*/package.json`, `downstream/upstream.lock.json`, `pnpm-lock.yaml`, and `.agents/notes/**`. Docs, scripts, workflows, source, tsconfig, vendor, and patches are not whitelisted: a change touching them runs the full CI. The `bump-only` label is the author's explicit assertion and skips the contract suite and declarations even when the diff exceeds the whitelist; the `base-upgrade` label always wins because the declarations before side must measure the new upstream baseline. The default `pull_request` event types apply: a label takes effect on the next opened/synchronize/reopened run, not on the labeling event itself.

The contract suite skips as one job on bump-only. KEEP17 is a single `ci-contracts` mode; its manifest-reading gates (product-use, plugin-packages, package-paths, repository-references) do not run hosted on a bump-only pull request. Local coverage carries those records instead: the pre-commit pairing, archived-note, whitespace, and vendor-manifest hooks, the spec/governance runs each release bump performs before pushing, and Dependency layout, which stays on every pull request and verifies the manifest/lockfile install truth (`verify-package-dependencies`, `verify-npm-install-layout`). The declarations chain skips through `declarations-base`, and the matrix and verdict each carry the explicit classifier clause in needs and condition: a condition without a status function is skipped transitively when a needed ancestor fails, which would leave the verdict comparing missing artifacts.

Both pack jobs skip on the mechanical whitelist without the label (`pack-skippable`), so a source change keeps pack verification even under a `bump-only` label, and a `base-upgrade` pull request always packs. The two jobs are distinct release sequences, not duplicates: `release.yml` packs the `@deepseek-ai` dsh family (plus vendor and Landlock tarballs for its own packed-install verification) and `release-vendor.yml` packs the nine vendored Cordis packages. The dsh family's scope filter excludes the `@sparkelf` plus members, and [verify-packed-install](../../../../scripts/release/verify-packed-install.ts) installs only the tarballs under `--from` and drives `@deepseek-ai/dsh`; no plus bundle tarball enters either verification, so a plus bump changes nothing the pack jobs prove. Dependency layout, issue policy, issue lifecycle, and the upstream-only Cloudflare preview are unchanged.

## Alternatives considered

**Split KEEP17 into source-gates and doc-gates jobs by paths.** Rejected: a new `run-gates` mode plus per-gate classification of seventeen gates, with misclassification risk, to keep doc gates that a bump-only change never exercises.

**A paths-filter action or workflow-level `paths` filter.** Rejected: an external action against the repository's self-contained CI, and a workflow-level skip creates no check runs at all; job-level skips stay visible and leave the required checks (`Required PR evidence`, `Diff and composition metadata`) untouched.

**Skip pack only when `packages/bundle/` is untouched.** The initial conservative rule, superseded by the lead's approval after the scope verification above: plus bumps do not change dsh/vendor tarball sources, so keeping pack for bundle-manifest bumps re-verified unchanged families.

**The GitHub API files list for three-dot semantics.** Rejected: pagination and token surface for a marginal gain; the two-dot tree diff lets base-side drift only add unrelated paths, which keeps the classification conservative.

**Checkout the head for the classifier.** Rejected: the merge-ref workflow schedules the job even when the head branch predates the filters, and a head-only checkout has no classifier script to run; the merge ref carries the script from the base.

## Consequences

A bump-only pull request skips the contract suite, the declarations chain, and both pack jobs (~11 min of hosted time); Dependency layout and the issue workflows still run. A source-changing pull request runs every job exactly as before — the introducing pull request is itself the hosted negative control, a notes-only scratch pull request demonstrated the skips before closing, and a pre-filter scratch pull request (head cut before the filters, non-whitelisted diff) demonstrated the classifier running from the merge ref with the full CI. [scripts/ci-pr-scope.spec.ts](../../../../scripts/ci-pr-scope.spec.ts) pins the whitelist positives/negatives, the label precedence, the merge-ref checkout, the fail-open clause on every gated job, and the workflow wiring. The `bump-only` label is new in this repository; `base-upgrade` keeps its declarations meaning. The KEEP17 rebuild note remains the authority for the retained suite itself.
