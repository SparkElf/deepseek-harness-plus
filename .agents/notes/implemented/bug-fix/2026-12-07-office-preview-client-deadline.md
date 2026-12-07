# Agent Note: Office preview read carries a client deadline

Status: implemented

English | [中文](2026-12-07-office-preview-client-deadline.zh.md)

## Problem

The right-Sidebar Office preview converts a Word/PowerPoint file to PDF through the Host `officeKit.render` Remote and shows the localized "Rendering document..." indicator until the converted bytes arrive. A user reported the indicator never ending after a release reload (plus-134 → plus-136) while the same file rendered normally in a freshly opened browser.

A unary Remote invocation is cancelled by its mount token and by the caller signal. The Office reader's caller signal is the preview cache lifetime, which `connection/reset` aborts when it recreates the cache. `connection/reset` fires on reconnect, not on connection loss: between a Host restart dropping the connection and the client reconnecting, an in-flight `officeKit.render` fetch can stay pending with no deadline, so the preview spins for as long as the connection stays lost. The Host conversion timeout only bounds a conversion the Host actually runs; it cannot settle an RPC the Host never receives or answers.

## Decision

`OfficeLimits` gains `timeoutMs` (default 90000), synced to the browser like the other Office limits. The Office `read` closure races `cache.read` against a deadline derived from `AbortSignal.any([callerSignal, deadline.signal])`. When the deadline wins, it aborts the derived signal — cancelling the Host RPC — and throws the localized `timeout` failure, which the Office face renders as the retryable timeout message. A caller cancellation that wins the race is rethrown unchanged, so tab closure and replacement keep their cancellation semantics. The timer is cleared in `finally`.

The deadline is a client settlement guarantee, not a replacement for the Host conversion timeout: the default sits above the Host's 60 s conversion timeout so a Host-side failure normally surfaces first with its specific reason.

## Alternatives considered

- **Abort in-flight unary RPCs on connection loss in the gateway.** Tying every unary invocation to the connection generation aborts RPCs sooner, but changes the cancellation contract for all Remotes, not just the Office preview; the preview-local deadline bounds the symptom without that blast radius.
- **Rely on the Host conversion timeout alone.** It bounds only conversions the Host runs; an RPC lost across a reload never reaches that timeout, so the client would still spin.
- **Auto-reload the preview on `connection/reset`.** The reset already cancels pending reads and the tab framework retries on a source change; the deadline guarantees settlement even when no reset arrives, which is the reported failure mode.

## Consequences

An Office preview whose Host RPC never settles reaches the retryable timeout within `office.timeoutMs` instead of an endless indicator. Healthy conversions are unaffected: the deadline sits far above normal conversion latency. The config catalog and READMEs document `office.timeoutMs`; the catalog generator currently throws on the unrelated `dsh-skill` inline config type at baseline, so the generated catalog region is refreshed when that baseline failure is resolved.

## Testing

`office-registration.client.spec.ts` adds two cases: a never-returning Host conversion (modelled as a fetch that rejects on abort) settles to the localized timeout and aborts the RPC signal; a caller cancellation before the deadline is reported as cancellation, not timeout. `config.host.spec.ts` covers the new default and its bounds. The full `ui-sidebar-documentpreview` suite passes except the pre-existing `loading-indicator` spinner-size baseline failure, which also fails on unmodified master.