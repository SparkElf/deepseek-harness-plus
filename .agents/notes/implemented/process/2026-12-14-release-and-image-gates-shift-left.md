# Agent Note: release and workspace-image gates shift left

Status: implemented

English | [中文](2026-12-14-release-and-image-gates-shift-left.zh.md)

## Problem

Two acceptance facts were only proven at the end of their pipelines, so a defect survived every expensive step before it was caught.

A Plus bundle that passes the packed-tarball payload gate can still boot into nothing: a deferred plugin, a split typert registry, or a session that does not survive a restart leaves no trace in the tarball. The base-rc1 batch proved this by hand with an isolated registry install, boot, real turn, and recovery (`g3-install-registry.mjs`, `g3-boot-verify.sh`, `g3-turn-task.mjs`), but that flow lived in an evidence directory, not in the release path, so a later publish could skip it.

The workspace image ran its combined acceptance (`verify-workspace-image.mjs`, ~79 assertions) only against the finished image. A broken source install, an unresolvable bundle row, a drifted plugin pin, or a profile that does not boot was caught after the full multi-layer build plus the DataOps service acceptance, instead of at the layer that produced it. The user expectation is a cheap verify subset at each stage, with the final combined acceptance still owning the execution-level facts.

## Decision

**Registry boot smoke is a pre-publish gate.** `scripts/deploy/registry-boot-smoke.mjs` installs the candidate from a registry into an isolated `DSH_HOME`, boots the carrier, runs one real model turn through the shared verify kit (`registry-boot-smoke-turn.mjs`), restarts, and asserts the session survived with zero typert ownership errors and zero skipped plugins. Its boot-health scanner reuses `scanBootLog` from [boot-smoke.mjs](../../../../scripts/deploy/supervisor/boot-smoke.mjs) for the core skip forms and adds the typert and base-rc1 skip forms; it does not fork the shared scanner. It writes a green-run evidence file naming the tarball SHA-256. `publish-plus.mjs` refuses a real (non-`--dry-run`) publish without `--boot-smoke-evidence` for that exact tarball; `verifyBootSmokeEvidence` rejects a mismatched digest, an unclean boot, a lost session, or a turn that neither passed nor was explicitly skipped. `--skip-turn` runs the keyless boot/recovery subset; `--packs` repoints profile overrides at local `file:` tarballs for the pre-publish republish set. `pnpm run release:boot-smoke` exposes the gate, and `scripts/PLUS_PROFILE_PROMOTION.md` records it as mandatory before publish. A hosted workflow job is deferred: the real turn needs a model key and the ego carrier that hosted runners lack, so the gate is a local release pre-step with a publish-script call point rather than a CI job.

This gate is the registry-caliber pre-publish proof the [registry-install reconciliation note](2026-12-13-plus-registry-install-reconciliation.md) called for when it rejected a source-base mirror boot as the pre-publish gate ("the mirror is not the registry caliber a consumer resolves"). It complements, and does not supersede, the [edition-projection and boot-smoke gates note](../bug-fix/2026-12-07-plus-edition-projection-boot-smoke-gates.md): that note owns the projection gate and the mirror/switch boot gate (`check-target.mjs`), this one owns the registry publish pre-gate. Both stay active.

**Workspace-image stage gates move the cheap subset into each build layer.** `images/workspace/context/stage-gates.mjs` runs in-image with plain Node and exits non-zero on the first defect, so `docker build` stops at the layer that caused it: `source-install` after the source pnpm install (compile inputs present, manifests parse, vendored core present, no dangling official-scope link); `apply` after `apply-plus.sh --phase source` (every declared bundle row resolves to an installed package); `profile-install` after `--phase profile` (the reviewed pin-guard via `pin-plus-plugins.mjs --verify-profile`, plus every mounted plugin's host face and resolvable official/SparkElf peers); `runtime-boot` after the runtime layer (the assembled profile boots clean — token, zero typert, zero skip — without waiting for the DataOps service). Each gate is a strict subset of the final acceptance, which is unchanged and still owns the execution-level import, route, and service assertions. The peer check resolves `package.json` with `createRequire` (no side effects) rather than executing the plugin, because a full import can start services in-build.

## Alternatives considered

**Keep the isolated verify flow in the evidence directory.** Rejected: it is not on the release path, so a publish can skip it; the gate plus the publish evidence guard make it mandatory.

**Run the full combined acceptance after every layer.** Rejected: it needs the DataOps service and a finished image; the per-layer subset is cheap and stops the defect at its source, while the final acceptance keeps the execution-level facts.

**Execute each plugin import in the profile-install gate.** Rejected: a full host import can start services or timers and hang the build layer; resolving the host face and peers catches the deferred-plugin class without side effects, and the final acceptance owns the execution-level `loads-N` import.

**Add a hosted boot-smoke CI job now.** Rejected for this batch: the real turn needs a model key and the ego carrier hosted runners lack. The keyless boot/recovery subset can become a hosted job later; the local gate with a publish call point is the supported path today.

## Consequences

A real Plus publish waits on a green registry boot-smoke evidence file for the exact tarball; `--dry-run` packing stays exempt. A workspace-image build stops at the first layer whose cheap subset fails, and the final ~79-assertion acceptance is untouched. `registry-boot-smoke.spec.mjs` (17 tests) and `stage-gates.spec.mjs` (18 tests) prove each rejection with a negative control: a bad bundle, a typert error, each plugin-skip form, a lost session, a stale evidence file, a broken source install, an unresolvable row, a missing host face, an unresolved peer, and an unclean boot. The stage-gates spec runs the peer check in a child Node with `NODE_PATH` stripped, because vitest exports `NODE_PATH` at the repository's own `.pnpm/node_modules` and would otherwise resolve a "missing" peer from the repo and mask the defect. The `runtime-boot` gate's in-build execution is exercised by the next real image build; its pure boot-health helpers and the Dockerfile wiring are pinned by the spec. The separate `build-workspace-final-tagging-iidfile` task is superseded by the #924 tar+load+sed fix already on master (`build-workspace-final.sh` extracts the image id from `docker load` output because the docker-container driver's `-q`/`--iidfile`/`--load` do not yield a reliable id).