# Agent Note: Pin pi-ai sibling packages to the patch generation during a base upgrade

Status: implemented

English | [中文](2026-12-12-pi-ai-sibling-version-pinning.zh.md)

## Problem

Upgrading the Plus base to official `dsh-v0.3.0-alpha.1` re-resolved `pnpm-lock.yaml` with `pnpm install --no-frozen-lockfile`. The override pins `@earendil-works/pi-ai` to `1.9.0` (the generation the version-keyed `patchedDependencies` patch was written against), but pi-ai's sibling packages (`pi-agent-core`, `pi-codemode`, `pi-coding-agent`, `pi-mcp`, `pi-schema`, `pi-telemetry`, `pi-tui`) ride floating ranges and resolved to `1.10.0`, published 2026-12-11T22:17Z. The supply-chain `minimumReleaseAge` policy (24h) rejected those six entries at CI's immutable install, failing Dependency layout, Pack npm tarballs, contract gates, and declarations-after together.

## Decision

Pin all seven pi-ai sibling packages to `1.9.0` in `pnpm-workspace.yaml` `overrides`, beside the existing `pi-ai` pin, and regenerate the lockfile through a normal `pnpm install`. This is a deterministic version alignment, not a supply-chain policy change: `minimumReleaseAge` keeps its global value and `minimumReleaseAgeExclude` gains no new entry.

## Rationale

`1.10.0` was never required by the new base. The official `llm-pi-ai` depends on `pi-ai: ^1.9.0`; the upstream committed lockfile resolves the siblings to `1.9.0`; the Plus patch is keyed to `1.9.0`; and the existing `minimumReleaseAgeExclude` already names exactly these `1.9.0` releases. The `1.10.0` resolution was an artifact of re-resolving floating ranges past the intended generation. Pinning the siblings removes the drift root cause and matches the upstream, patch, and exemption generation, instead of exempting a newer release than upstream chose.

## Alternatives considered

**Exempt the 1.10.0 siblings through `minimumReleaseAgeExclude`.** Rejected: it exempts a release newer than the generation upstream chose, weakens the supply-chain policy for a drift artifact, and leaves the floating ranges free to drift again at the next resolution.

**Leave the sibling ranges floating.** Rejected: the drift root cause stays, and every lockfile regeneration re-resolves past the patch generation and re-fails the immutable install.

## Consequences

Lesson: regenerating the lockfile during a base upgrade must align to the upstream committed lockfile generation; floating ranges drift past it. Verify the resolved versions of version-keyed patched families against the upstream lock before committing a regenerated lock.

A fresh lockfile resolution can no longer drift the pi family past the patch generation. When the base advances to a generation whose pi-ai patch targets a newer release, update the `pi-ai` pin, the sibling pins, the version-keyed patch, and the `minimumReleaseAgeExclude` set together. The frozen install passes the supply-chain policy locally.
