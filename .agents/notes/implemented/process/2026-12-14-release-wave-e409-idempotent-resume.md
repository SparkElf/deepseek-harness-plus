# Agent Note: release-wave classifies npm E409 as already published

Status: implemented

English | [中文](2026-12-14-release-wave-e409-idempotent-resume.zh.md)

## Problem

A resumed release wave republishes members whose versions a previous interrupted run already published. npm answers E409 ("Cannot publish over previously published/staged version"), publish-package.mjs and publish-plus.mjs exit 1, and the conductor marked the whole wave failed. The failed marker skipped the readback sweep and the npmmirror sync, and the blocked plus wave never reached the latest-tag sync at publish-plus's tail, so every retry hit the same E409 wall and the release could not finish. The deploy-reconcile-unify wave-state records all 31 plugin members as "command failed exit 1" on already-published versions.

## Decision

[release-wave.mjs](../../../../scripts/release/release-wave.mjs) captures each member command's output and classifies npm's E409 conflict message (`Cannot publish over previously published version` / `previously staged version`) as already published: the member is recorded `published`, the wave continues, and the readback sweep proves the registry serves the version and `latest` resolves it. When any command was E409-skipped, the conductor runs `syncLatestTags` over `distributionSyncNames` before the readback, completing the tag sync an interrupted publish-plus tail never reached. Any other non-zero exit still fails the wave, writes the failed marker, and skips readback and sync. Member output is echoed when its command completes because the classification needs the whole buffer.

## Alternatives considered

**Tolerate E409 inside each publisher.** Rejected: the conductor owns the resume semantics and its injected-runner specs classify outcomes in one place; the publishers stay loud for manual runs, where an E409 can mean a version occupied by a different build rather than this wave's own earlier publish.

**Treat any failure as success when the registry already serves the version.** Rejected: it conflates a build or verification failure with already-published state. The E409 conflict message is the precise signal, and the readback remains the serving proof.

**Swallow E409 without the readback.** Rejected: a staged-but-unserved version must still fail the wave; the readback's pending/staleTags verdict is that proof.

## Consequences

A wave resumed after an interrupted publication completes idempotently: E409 members are skipped, latest tags are synced, and the readback and npmmirror sync run. [release-wave.spec.ts](../../../../scripts/release/release-wave.spec.ts) pins the negative controls: the published and staged E409 variants complete with sync, a non-E409 409 conflict still fails the wave and blocks plus, and a genuine failure still skips readback and sync. Same-version-different-content occupation is not detectable from npm's E409 semantics; the ship-time version-occupancy check remains the guard for that case.
