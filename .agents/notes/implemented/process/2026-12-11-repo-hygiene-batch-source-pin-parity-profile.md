# Agent Note: Repo hygiene batch — drift-proof source pin, context parity ownership, profile pin alignment

Status: implemented

English | [中文](2026-12-11-repo-hygiene-batch-source-pin-parity-profile.zh.md)

## Problem

The workspace image build chain and the Plus profile carried three independent drifts. (1) `dshPlus.sourceBase` had moved to the consolidated monorepo re-fork base `7112c953` (tag `plus253-source-base`), but `downstream/upstream.lock.json` and every `DSH_SOURCE_REVISION` default still named the pure-official `da0d9842` (tag `dsh-v0.2.3-alpha.4`), which is not even an ancestor of monorepo master; `dsh-plus apply` rejects a checkout whose HEAD is not the source base, so a default build failed. (2) `images/workspace/context` mirrors `dataops/infra/docker-workspace`, but the two had forked in both directions: DataOps carried the operational fixes proven by the 2026-12-10 image rebuild (monorepo xlsx/Exa compatibility, raised plugin pins, enabled `ui-plugin-manager`, AnySearch `agents` inject, local-model env parameterization, the single SDK gateway), while the Plus mirror carried build structure DataOps never had (phased apply, two-stage Dockerfile, optional runtime prune). (3) `ensureProfile` wrote the distribution's dependency pins only when creating a profile; an upgraded profile kept its own release's pins forever.

## Decision

Align the source pin to `dshPlus.sourceBase` and make it drift-proof: `upstream.lock.json` records the monorepo repository, tag `plus253-source-base` and revision `7112c953`; the shell build entries (`build-workspace-final.sh`, `build-plus-staged.sh` on both sides) read `dshPlus.sourceBase.revision` dynamically and cross-check the lock, so a source-base advance moves the default with it. `downstream/tools/downstream.mjs` replaces the obsolete `tag == dsh-v<compatibility>` check with a `git rev-parse <tag>^{commit}` resolution against the lock revision, and `sync --fetch` fetches the source-base tag from `origin`.

Resolve the context fork by ownership, not by picking one whole side: DataOps owns the mirrored files, so `scripts/check-parity.sh` keeps comparing them byte-for-byte and the DataOps operational fixes are copied into the mirror; the Plus build structure (`Dockerfile.plus-cli-src`, `apply-plus.sh`, `runtime-prune.sh`, the `workspace-web-gateway-protocol/` input) and the bilingual doc pairs are registered as `is_owned_here` exceptions, with the DataOps fixes merged into the structural files. The retired combined/split gateways (`workspace-gateway.mjs`, `workspace-platform-sidecars.mjs`, `workspace-web-gateway-agent.mjs`) are deleted on both sides; the runtime sidecar is the single byte-mirrored `workspace-sdk-gateway.mjs`.

Make `ensureProfile` compose one distribution-owned dependency table (`@sparkelf/dsh-plus`, `@deepseek-ai/dsh`, and the projected plugin pins) on both paths: the fresh path writes it, the upgrade path merges it into the existing manifest, preserving any additional workspace dependencies and rewriting only on change.

## Alternatives considered

**Backport the Plus phase-split/runtime-prune into DataOps.** Rejected: `dataops/infra/docker-workspace/DEPRECATED.md` keeps that directory for rollback/reference only, so expanding it contradicts its retirement; the structure stays Plus-owned.

**Revert the Plus mirror to the flat DataOps Dockerfile.** Rejected: it would drop the phased source/profile rebuild and the optional runtime prune that the Plus build entries (`build-plus-staged.sh`, bake) drive; ownership exceptions preserve them while byte-parity covers every copied file.

**Bump `release-manifest.json` plus.version alone to silence `assertConsistent`.** Rejected: its `profileDependencies` are 43 pins behind the current distribution, so a lone version bump misrepresents the manifest; regeneration belongs to the release train (`publish-plus`), not this hygiene batch.

## Consequences

A default workspace build resolves the source base from the distribution manifest and fails loud if the lock disagrees, so the `da0d9842` drift cannot recur silently. `check-parity.sh` is green with the Plus-owned structure and bilingual docs documented as exceptions; an edit to a mirrored file must still land on both sides until B-10. An upgraded Plus profile receives the current distribution pins on every materialization. The batch also retired the one-off `home-diag*.mjs` Playwright diagnostics (kit flows cover their login/navigation), replaced the sidechat image-composer test's fixed 15 ms sleep with a wait for the `sidechat.prompt` wire handshake, and fixed the better-sidebar fork's plain-`*.css` side-effect declaration and its `MessageId` import (the unexported `@deepseek-ai/dsh-llm/brand` subpath → the main entry, which re-exports `./brand`). The `workspace-web-gateway-protocol/` input is retained as Plus structure but has no runtime consumer after the sidecar retirement; removing it is a follow-up because it cascades into the build entries and `prepare-inputs.sh`.

## Verification

`images/workspace/scripts/check-parity.sh` against the DataOps checkout reports 58 mirrored files identical, 0 missing. `lock.revision == dshPlus.sourceBase.revision` and `git rev-parse plus253-source-base^{commit}` both resolve to `7112c953`. `packages/bundle/plus/tests/profile.spec.ts` covers the fresh-and-upgrade pin alignment. The better-sidebar fork typecheck and the sidechat image-composer spec run green after the fixes.
