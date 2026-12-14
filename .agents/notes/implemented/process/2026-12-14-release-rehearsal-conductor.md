# Agent Note: Release rehearsal conductor

Status: implemented

English | [中文](2026-12-14-release-rehearsal-conductor.zh.md)

## Problem

A Plus release wave's chicken-egg defects surfaced one per serial round: members published before the lockfile existed, the carrier self-pin resolved from the registry before publication, the police edition's relative `file:` spec resolved from the install tmp dir, the apply-path repoint missing a member tarball, the 303 launch-token exchange misread, and unpublished pins inside a tarball. Each round cost a fix PR + CI + merge + retry (~20–30 min); the session lost six such rounds. The publishers and gates were each correct in isolation — what was missing was a single isolated pass that runs the whole chain against packed artifacts and exposes every join defect at once.

## Decision

[scripts/release/rehearse-release.mjs](../../../../scripts/release/rehearse-release.mjs) (`pnpm run release:rehearse`) is a conductor that reuses the single-source publishers and gates, never repacking or reimplementing them:

1. pack-members — `plugins/publish-package.mjs --dry-run --pack-out` for every plus-line member (`pluginDirectories` + `plusMemberDirectories` from release-wave.mjs), collecting each failure.
2. pack-dist — `publish-plus.mjs --dry-run --pack-out` builds, runs governance, generates the per-edition lockfiles, packs, and verifies the payload; the tarball carries the lockfiles.
3. lockfile-audit — reads each edition's shipped lockfile manifest out of the dist tarball and rejects a carrier self-pin, a relative or dangling `file:` spec (the police sibling symlink), or an unexpanded `workspace:` range.
4. packs-complete — every plus-line member version an edition pins must have a tarball in packs, so the apply-path repoint (`DSH_PLUS_PACKS_DIR`) resolves before the isolated install.
5. boot-smoke — `registry-boot-smoke.mjs --packs --skip-turn` per edition; the `-L` cookie-jar 303 semantics live in that gate, and a non-200 carrier root fails the phase.
6. publish-plan — `release-wave.mjs --dry-run` plus the boot-evidence/tarball digest join publish-plus enforces.

`--pack-out` is a new additive option on publish-package.mjs and publish-plus.mjs: it copies the verified tarball to a destination before cleanup, so the rehearsal feeds the exact packed artifact to boot-smoke `--packs` without repacking. A phase that produces an artifact downstream phases need marks them blocked on failure; independent failures within a phase are all collected. The conductor's `run` is injectable so specs never build, pack, boot, or publish.

## Alternatives considered

**Repack inside the rehearsal.** Rejected: a second pack path drifts from the publishers and repeats the build side effects the tarball gate exists to contain. `--pack-out` retains the publishers' own verified artifact.

**Stop at the first failure.** Rejected: the value is exposing all joins in one pass; independent failures are collected, and only artifact-dependent phases block.

**Regenerate lockfiles for the audit.** Rejected: the audit must read what actually ships inside the tarball, not a second generation that could differ.

## Consequences

A wave runs `pnpm run release:rehearse` once before publication and gets every publication-order finding together; the six serial rounds collapse to one isolated pass. [scripts/release/rehearse-release.spec.ts](../../../../scripts/release/rehearse-release.spec.ts) pins the five defect classes as negative controls (carrier self-pin, relative `file:` base, missing pack repoint, 303 boot misread, `workspace:` pins-in-tarball) plus clean positives and the conductor's failure surfacing and blocking. The runbook below is mandatory before a wave. The publishers' `--pack-out` is additive and spec-covered; real publication is unchanged.

## Runbook (mandatory before a wave)

1. From a clean worktree with isolated node_modules (`/root/.dsh/dsh-wt-setup`), run `pnpm run release:rehearse -- --out /root/.dsh/evidence/<wave>/rehearse`.
2. Read the phase summary; every `failed`/`blocked` phase names its findings. Fix all findings in one batch, not one per round.
3. Re-run until `PASSED`. For a release that mounts model-facing tools, add `--with-turn` to exercise the real turn; the default `--skip-turn` runs the keyless boot/recovery subset.
4. Only then run the real wave (`release-wave.mjs` / `publish-plus.mjs` with boot-smoke evidence). The rehearsal's boot evidence is per-edition and tarball-digest-bound; a real publish still requires its own green registry-boot-smoke run for the exact tarball it packs.