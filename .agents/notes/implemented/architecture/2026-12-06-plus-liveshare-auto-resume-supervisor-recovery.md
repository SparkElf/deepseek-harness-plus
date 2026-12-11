# Agent Note: Plus mounts LiveShare and session auto-resume, and retires Supervisor recovery

Status: implemented

English | [中文](2026-12-06-plus-liveshare-auto-resume-supervisor-recovery.zh.md)

## Problem

The Plus editions shipped only `@sparkelf/dsh-plugin-supervisor` for restart recovery, while three official packages sat unmounted: `@deepseek-ai/dsh-experimental-liveshare` (Session sharing through a Relay), its wire library `@deepseek-ai/dsh-experimental-liveshare-protocol`, and `@deepseek-ai/dsh-session-auto-resume` (continuing the Sessions a Host restart interrupted). The LiveShare owner build was already republished through the patch set redirect, so every edition installed it but no bundle row mounted it.

The Supervisor recovery prompt and session auto-resume overlap: both send a continuation message to a Session a restart interrupted. The Supervisor daemon hard-waits for its recovery endpoint before it marks Web ready, so the endpoint and the daemon capture/recover steps are one coupled capability rather than two independent ones.

## Decision

Every Plus edition (personal, team, intranet-team) and the reviewed profile bundle list mount `@deepseek-ai/dsh-experimental-liveshare` and `@deepseek-ai/dsh-session-auto-resume`, and pin all three packages — LiveShare, its protocol library, and session auto-resume — at the runtime generation `0.2.3-alpha.4`. LiveShare installs through the existing `@sparkelf` republish redirect; the protocol library and session auto-resume install from their official published builds. The two new bundle rows precede `@sparkelf/dsh-plus` in every edition so the Plus patch layer reaches the rows those bundles insert.

Session auto-resume is the sole owner of continuing interrupted Sessions. The Plus patch layer sets its row to `policy: resume` and `unsettledPolicy: resume`, so a settled restart and a crash loop both continue automatically. The recovery orchestration semantics — re-arming a paused goal and re-dispatching interrupted subagents — are carried by the deployment global wake rules, not by a continuation prompt.

The Supervisor recovery endpoint is retired from every Plus edition as a phase3 simplify. `@sparkelf/dsh-plugin-supervisor` 0.1.21 removed the `plus-supervisor-recovery` Host plugin, its bundle patch, and the daemon `waitForRecoveryEntry`, capture, recover, and recovery-pending steps; process orchestration, respawn, the progress page, and the profile guard stay. The package leaves every edition bundle list and stays in its package list at the daemon-only published pin so the daemon executable still installs. This retires the recovery portion of the [Plus Supervisor packages proposal](../../proposed/architecture/2026-09-02-plus-supervisor-packages.md), whose daemon orchestration and package ownership survive. The merged 0.1.23 package also ships the endpoint mode for the dataops-web composition that still mounts the wrapper; the Plus editions keep the daemon-only mode, and [the four-package source-line merge](2026-12-10-four-package-source-line-merge.md) owns that dual-mode contract.

## Alternatives considered

**Keep the Supervisor recovery prompt and mount auto-resume under `policy: ask`.** Auto-resume drops an awaiting card item when another Turn opens, so the Supervisor prompt would continue a Session once and the card would clear. This keeps the plus-specific Chinese prompt but leaves two continuation owners and a race window where a user decision precedes the Supervisor prompt. It lost once the user chose to retire the endpoint and carry recovery semantics globally.

**Remove only the Host endpoint and keep the daemon unchanged.** The daemon `startWeb` polls the recovery endpoint until it answers, so a Web profile without the endpoint never becomes ready and every restart hangs. The coupling forces the daemon simplify in the same change.

**Republish session auto-resume under `@sparkelf` with a Plus continuation prompt.** A new patch carrier would preserve the Chinese prompt text but adds a republished build and a patch entry the base capability does not need. The global wake rules carry the semantics instead.

## Consequences

A restart-interrupted Session is continued once, by auto-resume, whether the restart was controlled or a crash. The Supervisor no longer wakes recently-active idle Sessions or subagent Sessions directly; the global wake rules re-dispatch subagents from the parent. The daemon marks Web ready at port listen rather than at recovery-endpoint availability.

Deployment ordering is a real constraint: the 0.1.21 daemon must update before or with the Web profile that drops the Supervisor host bundle, because a 0.1.20 daemon waits for an endpoint the new profile no longer mounts. The 0.1.21 daemon works against an old profile that still mounts the unused endpoint, so updating the daemon first is safe.

## Testing

The Plus governance gate and the plus bundle suite pass on the manifest change. The edition projection pins all three packages and orders auto-resume before Plus, and the composed patch row reads `policy: resume` with `unsettledPolicy: resume`. Supervisor 0.1.21 builds, its node tests pass, pack verification passes, and a daemon smoke against a Web server with no recovery endpoint reaches ready and restarts without writing recovery-pending.
