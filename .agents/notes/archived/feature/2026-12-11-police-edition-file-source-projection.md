# Agent Note: Police edition projects as a file-source declaration, resolved only on the police build machine

Status: implemented
Archived: 2026-12-17

English | [中文](2026-12-11-police-edition-file-source-projection.zh.md)

## Problem

The police edition mounts `@sparkelf/dsh-cert-login`, whose implementation lives in the private deepseek-harness-plus-police checkout and is never published to npm. The edition gate (`assertEditionBundlesResolve`) requires every bundle row to resolve in its projected dependencies — a requirement the public CI cannot satisfy for a private path, and must not pretend to.

## Decision

An edition may declare `sources`: a map from bundle-row name to a `file:` specifier relative to the distribution directory. Validation at parse time requires a non-empty `file:` form and that the name is one of the edition's bundle rows. `projectEdition` writes each source into the projected dependencies, so the police profile materializes the private package through pnpm's `file:` protocol; the bundle row resolves as an ordinary projected key.

Resolution is environment-split, keeping the gate's semantics intact (every edition resolves **in its build environment**):

- Public CI (no marker): verifies the specifier form only; the private path is never stat'd. Only the `police` edition may declare sources; any other edition carrying sources or a file-source row fails.
- Police build machine (`DSH_POLICE_BUILD=1`): additionally resolves each `file:` path against the distribution directory and requires a `package.json` there.

The public distribution declares `police` with the personal baseline trimmed of `dshmarket` (the public plugin market has no place on a police device) plus the cert-login row; `relay-cert-verifier` stays out of Host bundles — it injects into the relay deployment's `externalAuth['cert']`. The trim list is finalized with the private package names (`@sparkelf/dsh-cert-login`, `@sparkelf/dsh-relay-cert-verifier`); further police-specific trimming rides the private overlay.

`verify-plus-governance` asserts the isolation invariants mechanically: the police edition exists with a non-empty `file:` cert-login source; personal/team/intranet-team carry no police row and no sources; the three injection directories (`mobile/android/police`, `mobile/ios/Police`, `mobile/harmony/police`) track only README/.gitignore documentation — implementation files arrive only through the build-time overlay.

## Alternatives considered

**Publishing the private implementation to npm.** The cert-login implementation never leaves the private deepseek-harness-plus-police checkout; the approved isolation boundary keeps only the interface contract, the plugin slot, and the edition projection in the public repo. A published package would carry police implementation into public artifacts.

**Exempting the police row from the resolve gate.** Skipping or faking resolution in public CI breaks the gate's semantics — every edition resolves in its build environment — and pretends a private path resolves. The environment split keeps public CI form-only and requires real path resolution on the marked police build machine.

**Mounting `relay-cert-verifier` as a Host bundle row.** The verifier injects into the relay deployment's `externalAuth['cert']`, not the Host bundles; keeping it out of the public Host projection preserves that deployment boundary.

**Keeping `dshmarket` in the police baseline.** The public plugin market has no place on a police device, so the police edition trims it from the personal baseline; deeper police-specific trimming rides the private overlay.

## Consequences

Public CI verifies the specifier form without ever stat'ing the private path, and the police build machine (`DSH_POLICE_BUILD=1`) materializes the private package through pnpm's `file:` protocol. The gate's semantics stay intact, and `verify-plus-governance` mechanically asserts the isolation: public editions carry no police row and no sources, and the three injection directories track only documentation.

The police profile builds only where the private checkout sits at the declared relative path; public npm installs do not contain the cert-login row. Only the `police` edition may declare sources — any other edition carrying sources or a file-source row fails. The public repo verifies form and isolation only; real-device certificate login is verified on the police build machine after injection (the P0 design's acceptance criterion), and deeper trimming stays in the private overlay.

## Verification

`edition-bundles-resolve.spec.ts` covers: public-CI form acceptance, non-file/empty specifier rejection, source-not-a-bundle-row rejection, public-edition source rejection, police-env path resolution (missing then present), and the projected dependency/bundle split. `verify-plus-governance` runs the isolation assertions against the real distribution.
