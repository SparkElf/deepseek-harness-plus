# Agent Note: A full trial install with the shipped lockfile before publishing

Status: implemented

English | [中文](2026-12-15-registry-frozen-apply-gate.zh.md)

## Problem

The release process's three existing checks — CI's two fast jobs, the online registry boot-smoke, and the pack trial run — never used the per-edition profile lockfile that the distribution ships and installs through `dsh-plus apply`. The boot-smoke installs with npm, which resolves dependencies fresh; the pack trial run only packs and starts. The 2026-12-14 personal-next-batch round exposed six defects in this gap (pnpmfile checksum with two templates, leftover tsbuildinfo causing emit to be skipped, thirdPartyPatches not written to disk during generation, fetch before patches were written, hoisted fetch ENOENT plus carrier in `.ignored`, projectBundleVersions failing to find the carrier); each surfaced only when the next production release installed the previous fix: five releases (281→285) over roughly nine serial hours.

## Decision

**Before a real publish, the exact tarball must pass a full trial install in frozen mode, and the six kinds of defects stay summarized in one checklist that guards against losing fixes.** `registry-frozen-apply.mjs` clones the official sourceBase into an isolated DSH_HOME mirror the way the registry builder does, stages the candidate carrier, copies the shipped lockfile, runs the full apply under `serial-heavy --heavy`, and checks these results (the shipped lockfile is byte-identical after apply, pnpmfileChecksum matches the consumer pnpmfile, patchedDependencies are present with patch contents written to disk, the carrier is restored at the tarball version, the bundle-lock carrier row is resolved, check-deploy-pins passes), then runs boot/turn/recovery through the boot-smoke's shared `bootTurnRecovery`. `publish-plus.mjs` requires `--frozen-apply-evidence` beside `--boot-smoke-evidence`, both bound to the tarball SHA-256; `--dry-run` is exempt. `rehearse-release.mjs` runs the checklist's tests once and then this check per edition as the `frozen-apply` phase; a failure blocks boot-smoke and publish-plan. `registry-flow-inventory.json` summarizes the six kinds of defects' fix commits, test locations, counterexample tests, and source markers; `registry-flow-inventory.spec.ts` fails when any of these or the check's call path is missing — the same "a fix silently disappears and nobody notices" pattern from the patch-drop incident, applied to the install process. This check contains no fix logic of its own: apply's fetch, patch-writing, and restore flow stays owned by the install-merge decisions.

## Alternatives considered

**A mirror job on hosted CI for every PR.** Rejected: CI is deliberately two fast jobs under a 15-minute cap; a full official build per PR is too heavy. This trial-install check runs locally under `serial-heavy` before publishing, and the tests listed in the checklist run in the normal unit test lane.

**Extending the online boot-smoke to use the shipped lockfile.** Rejected: its npm install path resolves dependencies fresh by design, which is what proves registry installability. Converting it would replace that proof instead of adding the missing frozen-install proof; the two checks now cover both install modes.

**Rewriting the six kinds of defects' tests into one test suite.** Rejected: each fix PR owns its test and counterexample case. The summary checklist only references them, so test ownership and the check against losing fixes stay separate.

## Consequences

- A shipped-lockfile defect fails the trial install before publishing instead of one production release later.
- The publish operator produces two evidence files bound to the same tarball; `release:rehearse` produces and links both in one run.
- A re-fork or cleanup that drops a fix marker, a counterexample test, or the check's call path makes the checklist test fail.
- This check's heavy steps take the exclusive heavy slot; the production build keeps priority and the lead coordinates the queue.
- The F5 checklist markers currently name both builder restore copies: the [carrier staged-dep ownership decision](2026-12-15-carrier-staged-dep-ownership.md) reclassified them as annotated extra safety copies duplicating the apply restore, and the dedup batch that removes them retargets the F5 markers to apply's single restore point in the same change.

## Testing

`registry-frozen-apply.spec.mjs` uses counterexample tests to prove each check catches a failure and each incomplete evidence record is rejected; `registry-flow-inventory.spec.ts` pins the checklist contents, test locations, source markers, and the check's call path. Mutation check: removing the tsbuildinfo clean (F2), switching the fetch to the hoisted linker (F5), and removing the `restoreStagedCarrier` call (F6) each make the owning test and checklist marker fail; after restoring, all pass. The full `release:rehearse --editions personal` evidence run is archived under `/root/.dsh/evidence/gov-ad-frozen-gate/`.

## Related

- [Install-merge return to apply](2026-12-14-plus-install-merge-return-apply.md) describes the single apply path this check trial-installs.
- [Install-merge wave lockfile ABI gate](2026-12-14-install-merge-wave-lockfile-abi-gate.md) defines the shipped-lockfile generation rules.
- [Carrier staged-dep ownership](2026-12-15-carrier-staged-dep-ownership.md) defines the staged-carrier guarantee this check asserts (apply alone owns the restore; the builder copies are annotated duplicates waiting for dedup).
- Upgrade guides: [one pnpmfile source](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-shipped-lockfile-pnpmfile/guide.md), [npm patches written to disk](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-shipped-lockfile-npm-patches/guide.md), [fetch after patches are written to disk](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-apply-fetch-after-materialization/guide.md), [isolated fetch and carrier restore](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-frozen-fetch-isolated-carrier-restore/guide.md), [staged carrier resolution](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-apply-staged-carrier-resolution/guide.md), [publish frozen-apply evidence](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-publish-frozen-apply-evidence/guide.md).
