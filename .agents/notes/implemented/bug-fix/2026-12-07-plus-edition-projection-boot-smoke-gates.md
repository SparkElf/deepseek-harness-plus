# Agent Note: Weld edition-projection and boot-smoke gates into the Plus release chain

Status: implemented

English | [中文](2026-12-07-plus-edition-projection-boot-smoke-gates.zh.md)

## Problem

Two silent-defect classes reach a Plus release while every existing check passes:

- An edition bundle row that names the scoped build (`@sparkelf/dsh-better-sidebar`) instead of the npm alias directory it installs under (`dsh-better-sidebar`) resolves to nothing. The loader prints `skipping profile bundle` and continues; the service listens and answers HTTP 200 with the capability absent. #553 corrected the better-sidebar rows, and a brand-official row with no `dsh.bundle` skipped the same way. The projection (`projectEdition`) only checked that a row is declared, and `assertProfileBundles` checks the installed tree after the install — neither catches the alias mismatch at projection time, before a release is published.
- A boot that skips a bundle or leaves a module waiting for activation is only observable by booting. `check-target.mjs` checked materialisation and bundle imports, but a skipped row still imports nothing and still listens, so the import probe and an HTTP check both pass.

## Decision

**Gate the projection: every edition bundle row resolves in its projected dependencies.** `assertEditionBundlesResolve` in [manifest.ts](../../../../packages/bundle/plus/src/manifest.ts) projects the default profile and each edition, and requires every bundle row to be a projected dependency key. Two kinds of row are exempt because they resolve outside the edition dependencies: the distribution itself (`facts.name`, the profile anchor) and official `@deepseek-ai/dsh*` packages, which the launcher's runtime closure supplies. A row that is neither is refused, and when an alias directory installs the same build the error names that directory. The gate runs in [verify-plus-governance](../../../../scripts/verify-plus-governance.ts) and as a pre-publish step of [publish-plus.mjs](../../../../scripts/release/publish-plus.mjs).

**Gate the boot: a cold-started target must not skip or wait.** [boot-smoke.mjs](../../../../scripts/deploy/supervisor/boot-smoke.mjs) exposes a pure `scanBootLog` and a `sampleBoot` that cold-starts the mirror CLI in a throwaway `DSH_HOME` with the target profile linked in, on an ephemeral port, captures the boot output, and tears the process tree down. [check-target.mjs](../../../../scripts/deploy/supervisor/check-target.mjs) runs it as a hard blocker after the import probe, so a target whose boot logs `skipping profile bundle` or `waiting for activation` is refused before a switch stops the serving release. The same check runs at the mirror build tail and the switch pre-check because both call `check-target.mjs`.

**The exemption is load-bearing.** `@deepseek-ai/dsh-web-app` and `@sparkelf/dsh-plus` are bundle rows in every edition but are not edition dependency keys; a naive "every bundle row is a dependency key" gate would refuse the correct manifest. The runtime-closure and anchor exemptions are what make the gate assert alias consistency without false refusals.

## Alternatives considered

**Assert every bundle row is a projected dependency key with no exemption.** Rejected: `dsh-web-app` (official runtime closure) and `dsh-plus` (the profile anchor) legitimately resolve outside the edition dependencies, so the unexempted gate fails on the working manifest.

**Resolve the profile in process instead of cold booting.** Rejected for the boot gate: in-process resolution surfaces `skippedBundles` but not a module left waiting for activation, and the release chain needs the empirical boot sample the lead specified. The pure scanner is still unit-tested without a boot.

**Leave the check after the install (`assertProfileBundles`).** Rejected: it runs after the profile is materialized, and a switch has already stopped the serving release by then. The projection gate refuses before publish; the boot gate refuses before the switch.

## Consequences

An alias-mismatched bundle row is refused at governance and before publish, naming the alias directory to use. A target that skips a bundle or waits for activation at boot is refused before a switch. The boot gate adds one isolated cold start (bounded, ephemeral port, throwaway home) to `check-target.mjs`; it never touches the serving home or port. The `waiting for activation` pattern is client-module-side, so a host boot log primarily surfaces skips; the video-preview client activation root cause is owned by the `fix-video-preview-activation` worker and is not duplicated here.

## Testing

- [edition-bundles-resolve.spec.ts](../../../../packages/bundle/plus/tests/edition-bundles-resolve.spec.ts): the alias-directory row passes with the runtime-closure rows exempt; the scoped `@sparkelf/dsh-better-sidebar` row is refused with the alias directory named (the #553 negative case).
- [boot-smoke.spec.ts](../../../../scripts/deploy/supervisor/boot-smoke.spec.ts): clean boot returns nothing; skip and waiting lines are detected; a mixed log returns only defect lines; an unrelated bundle warning is not flagged.
- Real cold-boot integration against the serving `plus-133` mirror detected one defect: `skipping profile bundle "@sparkelf/dsh-better-sidebar"`, the alias mismatch its installed profile still carries.
- `packages/bundle/plus/tests` and the boot-smoke spec — 108 passed, 5 skipped; `verify-plus-governance` passes with the projection gate.
