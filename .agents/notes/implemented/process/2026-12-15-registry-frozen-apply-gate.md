# Agent Note: The publish chain rehearses the shipped frozen lockfile end to end

Status: implemented

English | [中文](2026-12-15-registry-frozen-apply-gate.zh.md)

## Problem

The release chain's three gates — CI's two fast jobs, the online registry boot-smoke, and the pack rehearsal — never consumed the per-edition profile lockfile the distribution ships through `dsh-plus apply`. The boot-smoke installs with npm re-resolution; the rehearsal packs and boots. The 2026-12-14 personal-next-batch wave exposed six defects in that blind spot (pnpmfile checksum double template, stale tsbuildinfo emit, unmaterialized thirdPartyPatches, fetch before materialization, hoisted fetch ENOENT plus carrier .ignored, projectBundleVersions carrier resolution), each surfaced only when the next production publish consumed the previous fix: five waves (281→285) over roughly nine serial hours.

## Decision

**A real publish waits on a green frozen-consumption rehearsal of the exact tarball, and the six defect families stay consolidated in one loss-guarded inventory.** `registry-frozen-apply.mjs` clones the official sourceBase into an isolated DSH_HOME mirror with the registry builder's semantics, stages the candidate carrier, copies the shipped lockfile, runs the full apply under `serial-heavy --heavy`, asserts the consumption facts (shipped lockfile byte-identical after apply, pnpmfileChecksum parity with the consumer pnpmfile, patchedDependencies present with materialized payloads, carrier restored at the tarball version, bundle-lock carrier row resolved, check-deploy-pins PASS), and boots/turns/recovers through the boot-smoke's shared `bootTurnRecovery`. `publish-plus.mjs` requires `--frozen-apply-evidence` beside `--boot-smoke-evidence`, both bound to the tarball SHA-256; `--dry-run` is exempt. `rehearse-release.mjs` runs the inventory specs once and the gate per edition as the `frozen-apply` phase, blocking boot-smoke and publish-plan on failure. `registry-flow-inventory.json` consolidates the six families' fix commits, spec anchors, negative controls, and source markers; `registry-flow-inventory.spec.ts` fails when any of them or the gate wiring disappears — the patch-drop incident's loss mode applied to the install chain. The gate owns no fix logic: apply's fetch/materialize/restore chain stays owned by the install-merge decisions.

## Alternatives considered

**A per-PR hosted CI mirror job.** Rejected: CI is deliberately two fast jobs under a 15-minute cap; a full official build per PR is too heavy. The rehearsal runs locally under serial-heavy before publish, and the inventory specs ride the normal unit lane.

**Extending the online boot-smoke to consume the shipped lockfile.** Rejected: its npm install path re-resolves by design, which is what proves registry installability. Converting it would replace that proof instead of adding the missing frozen one; the two gates now cover both consumption modes.

**Rewriting the six families' specs into one suite.** Rejected: each fix PR owns its spec and negative control. Consolidation only anchors them in the manifest, so spec ownership and the loss guard stay separate.

## Consequences

- A shipped-lockfile defect fails the rehearsal before publish instead of one production wave later.
- The publish operator produces two evidence files bound to the same tarball; `release:rehearse` produces and joins both in one pass.
- A re-fork or cleanup that drops a fix marker, a negative-control test, or the gate wiring turns the inventory spec red.
- The gate's heavy steps take the exclusive heavy slot; the production build chain keeps priority and the lead coordinates the queue.
- The F5 inventory markers name the builder restore copies as they stand: the [carrier staged-dep ownership decision](2026-12-15-carrier-staged-dep-ownership.md) demotes them to annotated belt-and-braces duplicates, and the dedup batch that removes them retargets the F5 markers to the apply-owned restore in the same change.

## Testing

`registry-frozen-apply.spec.mjs` proves each consumption assertion and each evidence rejection with a negative control; `registry-flow-inventory.spec.ts` pins the manifest, spec anchors, markers, and gate wiring. Mutation proofs: removing the tsbuildinfo clean (F2), switching the fetch to the hoisted linker (F5), and removing the `restoreStagedCarrier` call (F6) each turn the owning family spec and the inventory marker red; restored, all green. The full `release:rehearse --editions personal` evidence run archives under `/root/.dsh/evidence/gov-ad-frozen-gate/`.

## Related

- [Install-merge return to apply](2026-12-14-plus-install-merge-return-apply.md) owns the single apply chain this gate rehearses.
- [Install-merge wave lockfile ABI gate](2026-12-14-install-merge-wave-lockfile-abi-gate.md) owns the shipped-lockfile generation contract.
- [Carrier staged-dep ownership](2026-12-15-carrier-staged-dep-ownership.md) owns the staged-carrier guarantee this gate asserts (apply solely owns the restore; the builder copies are annotated duplicates pending dedup).
- Upgrade guides: [pnpmfile single source](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-shipped-lockfile-pnpmfile/guide.md), [npm patches materialization](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-shipped-lockfile-npm-patches/guide.md), [fetch after materialization](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-apply-fetch-after-materialization/guide.md), [isolated fetch and carrier restore](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-frozen-fetch-isolated-carrier-restore/guide.md), [staged carrier resolution](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-apply-staged-carrier-resolution/guide.md), [publish frozen-apply evidence](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-publish-frozen-apply-evidence/guide.md).
