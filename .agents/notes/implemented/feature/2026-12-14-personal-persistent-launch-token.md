# Agent Note: Personal edition supports a persistent launch token across restarts without disabling authentication

Status: implemented

English | [中文](2026-12-14-personal-persistent-launch-token.zh.md)

## Problem

Official `@deepseek-ai/dsh-host-authentication-token` defaults to a 30-day browser Cookie (`cookieMaxAgeDays: 30`) and mints a fresh random launch token in memory (`PROCESS_LAUNCH_TOKENS`) on every process boot. While that protects multi-user or shared deployments, users running a local personal Plus instance (`dsh plus --edition personal`) had to look up a new `?token=...` URL after every restart or upgrade whenever browser cookies were absent, cleared, or past their lifetime.

## Decision

1. **Opt-in `launchTokenMode` in `@deepseek-ai/dsh-host-authentication-token`:** Add `launchTokenMode?: 'ephemeral' | 'persistent'` (default `'ephemeral'`) to `Config`. In `'ephemeral'` mode, behavior is unchanged. In `'persistent'` mode, `BrowserAuth.create` atomically initializes and reuses a 256-bit random base64url grant record at `credentialKey('host-authentication-token', 'launch-token')` inside `credentials` (`$DSH_HOME/.credentials.yaml`, mode `0600`), using the same fail-loud validation helper as the cookie signing secret. Deleting that record rotates the token on next activation.
2. **Edition-scoped seeding in `@sparkelf/dsh-plus`:** Declare `authenticationToken: { cookieMaxAgeDays: 36500, launchTokenMode: 'persistent' }` on `dshPlus.editions.personal` only (`team`, `intranet-team`, and `police` keep `ephemeral` + `30` days). `ensureProfile` and `runApply` call `seedEditionAuthenticationToken` to write `- id: authentication-token` into `<profile>/cordis.patch.yml` only when no explicit `authentication-token` row is already configured, preserving operator overrides and `!!js` expressions. Carry the official source diff in `packages/bundle/plus/patches/host-authentication-token-persistent-launch-token.patch` under `dshPlus.patchSet`.

## Alternatives considered

**Disabling browser authentication for loopback requests.** Upstream removed `browserAuthentication: disabled`, and auto-admitting unauthenticated localhost traffic would expose Host shell and file APIs to any local process or `same-site` localhost tab. Persisting the launch token in mode-`0600` Credentials gives bookmarkable restart-invariant URLs without removing credential verification.

**Setting `launchTokenMode: persistent` in shared `packages/bundle/plus/cordis.patch.yml`.** Shared `plus/cordis.patch.yml` applies to all editions, including `team`, `intranet-team`, and `police`. Scoping the seed to `dshPlus.editions.personal` keeps enterprise and police profiles on ephemeral tokens while making personal edition convenient out of the box.

## Consequences

Personal edition hosts keep the exact same `?token=...` URL across restarts, Cordis reloads, and release upgrades while enforcing the Host/Origin trust fence and owner-only `.credentials.yaml` permissions. Server-signed Cookies stay valid for 100 years (`cookieMaxAgeDays: 36500`), though modern browsers still enforce their client-side 400-day Cookie ceiling; revisiting the unchanged bookmark re-issues the Cookie transparently. All other editions require explicit opt-in via `cordis.patch.yml`.

## Verification

- `packages/host/authentication-token/tests/browser-auth.host.spec.ts` and `loader.host.spec.ts` cover persistent launch tokens across full `Context`/`Loader` restarts, 36500-day Cookie minting, token rotation on credential deletion, and fail-loud errors on malformed records.
- `packages/bundle/plus/tests/persistent-auth-edition.spec.ts` covers `personal` vs `team`/`intranet-team`/`police` edition defaults, invalid config rejection, seeding into absent/`[]`/commented/`!!js` layers, preserving user overrides, compatibility with `capabilityPatchLayer`, and `patchSet` declaration.
- `pnpm run verify-config-catalog`, `pnpm run verify-translation-pairing`, and `pnpm exec tsx scripts/verify-plus-governance.ts` validate generated catalogs, bilingual docs, and Plus governance invariants.
