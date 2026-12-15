# Agent Note: Build and release flow simplification

Status: implemented

English | [中文](2026-12-15-build-flow-simplify.zh.md)

## Problem

The Plus build and release flow had two of several things. Two publish pre-gates (`registry-boot-smoke.mjs` and `registry-frozen-apply.mjs`) both installed a candidate and ran the same boot, turn, and recovery check, so a real publish required two evidence files and the rehearsal booted every edition twice. Two release paths existed: the dedicated Plus chain (`bump-plus.mjs`, `publish-plus.mjs`, `release-wave.mjs`, `rehearse-release.mjs`) and the generic family chain (`--family plus` in `families.ts`, used by `release-publish-plus.yml`), with different gates. `release-wave.mjs` did not forward the evidence flag to `publish-plus.mjs`, so its plus wave could not pass the publish gate. `build-personal-release.sh` kept a local-tarball install branch beside the registry branch, and the release-helper copies had accumulated small defects (`git add -A`, a gap in the dry-run step list, stale docs claiming `PlusFamily` was deleted and pointing at a retired republish script, a missing evidence flag in the promotion runbook).

## Decision

The frozen-apply gate is the single publish pre-gate. `publish-plus.mjs` requires only `--frozen-apply-evidence` (its gate already boots, turns, and recovers through the shared owner); the `--boot-smoke-evidence` flag is removed and `registry-boot-smoke.mjs` remains a standalone tool. `rehearse-release.mjs` runs the inventory specs and the frozen-apply gate per edition as its only install-and-boot rehearsal, and no longer has a boot-smoke or packs-complete phase.

Plus has one publish path: `PlusFamily` and its workaround chain are removed from `families.ts`, `sync-plus-mirror.ts` and its spec and package entry are deleted, and `.github/workflows/release-publish-plus.yml` is deleted. `release-wave.mjs` forwards `--frozen-apply-evidence` to `publish-plus.mjs`. `build-personal-release.sh` keeps only the registry branch; the local `--dist-source` pack-and-rewrite branch is removed. `publish-plus.mjs` is the single owner of the downstream-plugin directory rule, and both registry gates share one evidence-field verifier without relaxing any field. `ship.ts` uses explicit paths for its exemption commit and numbers its dry-run plan consecutively. The unreferenced `scripts/release/promote-runtime.ts` and its package script entry are deleted, and the release PR skill, promotion runbook, deploy README, and upgrade guide describe the single gated path.

## Alternatives considered

**Keep the online boot-smoke as a second publish requirement.** Rejected: the frozen-apply gate already proves the installed carrier boots, answers a turn, and recovers a session, and it also consumes the shipped lockfile. Keeping a second independent install path doubled the publish wait without covering a second consumer path that publish must prove.

**Keep the generic `--family plus` chain for old releases.** Rejected: it lacked the publish pre-gate and the latest-tag/mirror steps; the dedicated chain covers every Plus member and the public distribution.

**Keep the local `--dist-source` build branch.** Rejected: it repacked and rewrote the distribution inside the shell, duplicated the publisher, and skipped the shipped-lockfile verification path the registry branch exercises.

## Consequences

A real Plus publish waits on one evidence file per edition and one install-and-boot rehearsal per edition. There is one Plus release command set and one host build route (published tarball staged from the registry). The skill and runbook match the code. Not changed here: the image plugin pin tables and member version bumps are separate proposals reported to the lead.

## Testing

Focused Vitest specs for `families`, `publish-plus`, `release-wave`, `rehearse-release`, `registry-boot-smoke`, `registry-frozen-apply`, `registry-flow-inventory`, and `build-release-scripts` ran green in the isolated worktree, and `node --check` / `bash -n` passed on the edited scripts. The moved and shared helpers keep their existing rejection tests.

## Related

- [Registry frozen-apply gate](2026-12-15-registry-frozen-apply-gate.md) owns the single publish pre-gate.
- [Release rehearsal conductor](2026-12-14-release-rehearsal-conductor.md) owns the rehearsal that produces the evidence.
- [Release wave E409 resume](2026-12-14-release-wave-e409-idempotent-resume.md) owns the wave conductor.
