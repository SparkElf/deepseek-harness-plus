# Agent Note: Reinitialize the monorepo remote history onto one orphan root

Status: implemented

English | [中文](2026-12-12-monorepo-history-reinit.zh.md)

## Problem

The SparkElf/deepseek-harness-plus remote carried the full pre-consolidation development history: 91 branches and 177 tags accumulated across the fork, the monorepo re-fork and the alpha release train. The user decided (2026-12-10) to wipe the remote history down to one clean master so the public repository no longer exposes that accumulated development record, while keeping a complete local backup for rollback. Deleting branches alone cannot remove master's own history, and master's server-side ruleset forbids force-push, so the rewrite needs an orphan root commit plus a brief, audited ruleset bypass.

## Decision

Remote master is rebuilt as a single orphan commit whose tree is byte-identical to the pre-reinit master tip (preserved locally as branch `backup/pre-reinit-20261212`). The root is created with `git commit-tree master^{tree}`, which writes only a commit object and leaves every working tree and index untouched, authored by SparkElf, subject「chore: 历史清零重建（用户批；全量 bundle 备份在案）」with a provenance body. A full `git bundle create --all` backup (`monorepo-history-pre-reinit-20261212.bundle`, sha256 `f74890d72fb271a7d6a2c9400c58bb4a30668be0532a52e46a5cf7fa01cb40d5`) is taken and verified before any destructive step; the old master, three detached worktree HEADs and all nine stashes are pinned under local-only `refs/backup/reinit-20261212/*` that are never pushed. The master ruleset `plus-main-protection` is set `enforcement=disabled` only for the force-push window, then restored to `active` and verified field-by-field against the saved pre-change JSON. `git push --force-with-lease` rewrites remote master to the orphan root (tag `plus260-source-base`); local master moves to the same root with zero working-tree change because the trees are equal. Remote tags are reduced to `plus260-source-base` re-pointed at the new root — its only live consumers are `downstream/tools/downstream.mjs sync` and `prepare-inputs.sh` — and the other 176 tags are deleted. 87 non-master branches are deleted (73 with a merged PR, 14 superseded pin branches whose versions all trail master); master and the three orphan assets branches (`env-default-mount-verify-assets`, `qwen4-4e97-assets`, `scene-membership-semantic-assets`) are kept because they host uploaded PR-evidence images. The source-base pins are re-anchored to the new root in `downstream/upstream.lock.json`, `packages/bundle/plus/package.json` (`dshPlus.sourceBase.revision`) and the `DSH_SOURCE_REVISION` fallbacks under `images/workspace` (`inputs.lock.json` supply text, `docker-bake.hcl`, `build-plus-staged.sh`, `Dockerfile.plus-cli-src` with its mirrored digest refreshed); the stale better-sidebar vendor name in `build-workspace-final.sh` is aligned to `0.33.0-sparkelf.1`; and the two prose commit-hash citations in the retire-three-baked-plus-patches note become tag references so `verify-repository-references` stays green locally where backup refs keep old objects resolvable.

## Alternatives considered

**Orphan checkout in the main working tree.** `git checkout --orphan` plus a commit produces the same root but switches the main repo's branch and risks disturbing untracked in-flight build outputs; `commit-tree` leaves every working tree untouched, so it won.

**Delete all tags including plus260-source-base.** `downstream.mjs sync` resolves that tag to the lock revision and `prepare-inputs.sh` defaults to it, so deleting it breaks the workspace source fetch; re-pointing it at the new root keeps the live consumer working while still removing the 176 historical tags.

**Keep master's history and only delete branches and tags.** That leaves the accumulated development record on master, which is exactly what the user asked to remove; an orphan root is the only way to drop master's own history.

**Force-push without touching the ruleset.** The `non_fast_forward` and `pull_request` rules with pull_request-only bypass reject it server-side (GH013); a brief, audited enforcement disable restored immediately is the supported path.

## Consequences

The public remote no longer exposes pre-consolidation history; a fresh clone sees one root commit. Rollback is fully preserved locally: the verified bundle plus backup refs restore the old master via the same brief ruleset bypass and a force-with-lease push back to the pre-reinit tip. CI is unaffected in substance: `release.yml`/`release-vendor.yml` master-push rehearsals do not validate tags (`verifyTag` runs only under `RELEASE_PUBLISH`), and `ci.yml` is pull-request-only with `fetch-depth: 0`, which now fetches a single commit. The serving plus-199 release mirror reads built `lib/` and does not depend on git history, so 3080 is untouched (no restart, no pin change). The cost: remote tag and branch provenance is gone (kept only in the local bundle), and the local object database retains old history through the backup refs, so prose must stay free of resolving old commit hashes — the note citations were converted to tag references for that reason.

## Verification

`git bundle verify` reports a complete history, and fetching the old master from the bundle reproduces the pre-reinit tip exactly. After the rewrite `git ls-remote` shows master at the orphan root, four heads (master plus three assets) and one tag (`plus260-source-base` at the root). The restored ruleset matches the saved pre-change JSON on name, target, source_type, source, enforcement, conditions, rules and bypass_actors. Local gates run green after re-anchor: `verify-repository-references`, `downstream/tools/downstream.mjs sync` (tag resolves to lock revision equal to sourceBase) and `images/workspace/scripts/check-parity.sh`.

## Related

- [Retire three Plus patches baked into master](2026-12-11-retire-three-baked-plus-patches.md) — its prose citations were converted from the old source-base commit hash to the `plus260-source-base` tag reference in this change.
