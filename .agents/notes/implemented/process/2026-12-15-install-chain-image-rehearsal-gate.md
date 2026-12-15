# Agent Note: Install-chain changes rehearse the team image before merge

Status: implemented

English | [中文](2026-12-15-install-chain-image-rehearsal-gate.zh.md)

## Problem

Since #931 no full team-image build ran before merging an install-chain change, so every install defect surfaced in the production image batch as one serial fix-build-retry round: the #974–#1004 wave (pnpmfile checksum fork, tsbuildinfo skip-emit, unmaterialized third-party patches, fetch before patch materialization, hoisted-fetch ENOENT, carrier left in `.ignored`) each cost a full image build to discover. Hosted CI is deliberately fast (two jobs, 15-minute cap), so a per-PR hosted image build is not a supported remedy.

## Decision

Governance proposal B (user-approved 2026-12-15) adds a pre-merge local rehearsal gate with three parts.

`scripts/ci-pr-scope.mjs` publishes `install-chain`: any-match over the pinned path list (`apply.ts`, `profile.ts`, `profile-pnpmfile.ts`, `install-merge.spec.ts`, `profile-lockfile/**`, `generate-profile-lockfile.mjs` and its spec, `build-personal-release.sh`, `build-release-scripts.spec.ts`, `apply-plus.sh`, `Dockerfile.plus-cli-src`). The `base-upgrade` label forces it because a source-base advance re-runs the image's whole source install; the explicit `install-chain` label lets an author assert an off-list install surface; `bump-only` cannot hide a listed path. `scripts/ci-pr-scope.spec.ts` pins every admitted path and the rejected neighbors.

`scripts/deploy/rehearse-team-image.mjs` runs the whole chain under `serial-heavy --heavy` (no new concurrency lock): preflight (clean tracked tree so evidence binds to HEAD, docker reachable, base image present, sourceBase/upstream-lock agreement) → single-source carrier pack (`publish-plus.mjs --dry-run --pack-out`, exercising the lockfile generator and the pnpmfile template; `--tarball` reuses a packed candidate) → `prepare-inputs.sh --public` with a `file://` source repository → the base image aliased into the rehearsal namespace and `SKIP_BASE=1 build-workspace-final.sh` (source phase, profile phase frozen apply with carrier restore, in-build stage gates, runtime layer) → verify subset (`verify-runtime-paths.sh` plus `verify-workspace-image.mjs` with its in-image boot probe) → evidence JSON under `$DSH_HOME/evidence/gov-b-image-gate/` binding head sha, carrier sha256, and base/plus/final image ids. A failed or blocked phase exits non-zero: red means do not merge.

The ci.yml `pr-scope` job posts the `Install-chain rehearsal` commit status: success for non-install-chain PRs, pending for install-chain PRs until `rehearse-team-image.mjs --post-status` reports the verdict for the same head sha (success when green, failure when red; a gh posting failure turns a green run red). No heavy hosted job is added. The master ruleset's third required check is a proposal only (`/root/.dsh/evidence/gov-b-image-gate/ruleset-proposal.diff` appends the context to ruleset 20839256, everything else byte-preserved); the PUT requires user approval through the lead. Until then the context is reported but not required.

Division of labor with proposal A's gate: B rehearses the image face before merge (source tarball + carrier + image apply chain); A rehearses the registry face before publish (tarball frozen-apply plus boot evidence bound to the publication). B's carrier pack reuses the same single-source publisher A's conductor consumes; neither replaces the other.

## Alternatives considered

**Per-PR hosted image build.** Rejected: breaks the deliberate fast-CI budget; the image build is heavy and host-specific (Docker Desktop VM, locked pnpm cache mounts).

**A workflow_dispatch CI rehearsal job as the required check.** Deferred: the local serial-heavy gate is the minimal supported change; a dispatch job remains an optional follow-up and would still need an evidence publisher.

**lefthook pre-push reminder injection** (proposal B's third bullet). Deferred to a follow-up batch: the host wrapper is shared tooling, and this batch's approved deliverable list names the entry, classifier, spec, Note, and ruleset proposal.

## Consequences

- Install-chain PRs carry a visible pending check until a green rehearsal binds their head sha; a rebase invalidates the evidence (strict up-to-date policy) and requires a re-run.
- Rehearsal tags live only in `dataops-ai-workspace-rehearsal`; production and candidate namespaces are refused, so a rehearsal never overwrites release tags or the candidate release binding.
- The `--admin` agent-wave merge path can still bypass the ruleset; the red-means-no-merge discipline stays with the lead's merge order.
- The evidence JSON archives the full binding; the commit-status description summarizes it for the PR face.

## Testing

`scripts/ci-pr-scope.spec.ts` pins every admitted install-chain path, the rejected neighbors, label semantics, and the ci.yml publisher wiring (shared context constant, pending/success branches, no hosted docker work). `scripts/deploy/rehearse-team-image.spec.mjs` exercises the entry with an injected runner: green-path command/env wiring and evidence binding, plus negative controls (dirty tree, absent base, unreachable docker, forbidden namespaces, pin mismatch, pack/prepare/build/verify failures blocking downstream phases, reused-tarball identity, dry-run building nothing, status posting green/red/gh-failure). A mutation check dropping the `apply.ts` pattern turned the classifier spec red; real CLI runs archived red evidence for the candidate and production namespaces.

## Related

- [Release rehearsal conductor](2026-12-14-release-rehearsal-conductor.md) — proposal A's registry-face conductor.
- [Release and image gates shift left](2026-12-14-release-and-image-gates-shift-left.md) — the in-build stage gates the rehearsal consumes.
- [Master ruleset align real checks](2026-12-14-master-ruleset-align-real-checks.md) — the two-check baseline this proposal extends.
