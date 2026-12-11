# Agent Note: SDK runtime surfaces warnings to stderr; product faces stay silent

Status: implemented

English | [中文](2026-12-11-sdk-runtime-warn-observability.zh.md)

## Problem

The Python SDK release-shaped authoring smoke could not observe why skill discovery was incomplete. The exe skill catalog listed only `office` and `official-plugins` with "Some skills could not be checked", while the bundled `dsh-agent-preset` skills (`dsh-doc`, `dsh-upgrade-plugin`, `personalized-pages`) were unconfirmed. `skill-filesystem` logs the skipped root through `ctx.logger.warn`, but product profiles deliberately mount no console exporter for `ctx.logger`, `session-log-deepseek` registers no logger exporter, and the `app-boot` diagnostics exporter only retains startup warnings in a `boot()`-local array. A runtime discovery warning therefore had no exporter sink and was dropped: it reached neither stderr (which the Python SDK keeps as a tail) nor the session log, so neither the smoke nor the CI job log carried the reason.

## Decision

The SDK stdio profile (`@deepseek-ai/dsh-sdk-app`, the `sdk` profile the Python SDK runtime selects) and the headless runner (`@deepseek-ai/dsh-headless`, the CLI headless face) each register a warn-level stderr exporter in `apply`: `levels.default = WARN(1)` admits warn/error and drops info/debug, and the export writes `dsh: <formatted args>` to stderr (`internals.stderr` for headless, `process.stderr` for sdk-app). The Python SDK stderr tail and the authoring smoke `runtime_diagnostics()` then carry the discovery warning into the CI job log. The exporters are scoped to the SDK/headless faces only; web/desktop product profiles keep their intentional silent design and mount no console exporter.

## Alternatives considered

Surfacing an existing sink was rejected because no existing sink captures a runtime discovery warning: the `app-boot` buffer is startup-local and `session-log-deepseek` records session events, not logger warnings. Adding a console exporter to all product profiles was rejected because it changes product runtime log behavior against the deliberate silent design without authority. Reading the diagnostics buffer would require a new cross-layer read-only accessor and protocol method for a sink that does not hold the runtime warning anyway.

## Consequences

SDK/headless runtime warnings become observable in stderr and the smoke output, completing the observability of the kept authoring contract gate without relaxing it. Product web/desktop faces are unchanged and silent. The authoring smoke prints `runtime_diagnostics()` per mode so a future discovery drift carries evidence in the CI job log.

## Verification

Focused tests: `packages/bundle/sdk-app/tests/startup.spec.ts` (`surfaces runtime warnings to stderr for SDK-face observability`, the SDK runtime profile the smoke uses) and `packages/bundle/headless/tests/headless.spec.ts` (`surfaces runtime warnings to stderr for SDK-face observability` plus the negative control `keeps product faces silent: no stderr exporter without the headless runner`). All passed; sdk-app and headless package `tsrs` typechecks passed. The hosted release-shaped matrix re-run carries the precise `discoverRoot` error for the follow-up SEA-aware filesystem fix.

## Related

- `packages/skill/skill-filesystem/src/index.ts` discovery `complete=false` path.
- `packages/llm/llm-deepseek-api-key/src/index.ts` product-profile silent-exporter note.
- `scripts/smoke-python-runtime.py` authoring `runtime_diagnostics()` surface.