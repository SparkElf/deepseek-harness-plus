# Agent Note: The super assistant's dedicated session is archive-protected and reinitializable

Status: implemented

English | [中文](2026-12-06-bot-super-archive-guard.zh.md)

## Problem

The dedicated pinned session of the built-in super assistant ([pinned-session note](2026-12-06-bot-super-pinned-session.md)) could be archived like any other session, and boot respected that archival: no pin, no recreation. An accidental archive therefore left the deployment without its always-present assistant until the user noticed and restored it manually, and the archive entry gave no hint that this session was special. The product wants an accidental archive to fail loudly with a recovery path: a dialog that explains the protection and offers reinitialization — archive the current session and create a fresh greeted one — while a marker session that is already archived or dead self-heals on boot.

## Decision

**A generic archive-admission seam in the Workspace registry.** `workspace/session-archive-admission` (waterfall) is asked after the existence check and before the activity question, for `archiveSession` and once per candidate of `archiveAllSessions`. A listener refusal propagates unchanged and nothing is written; `stopActivity` does not bypass it. The registry stays business-free: it owns the question, not the answer.

**bot-agent answers the seam for the built-in marker only.** The guard listener compares the asked id with the `agents` domain's global marker and throws `RemoteError('super-session/archive-protected', …, {sessionId})` with a model-facing message naming the reinitialization path; the user-facing copy is locale-owned in the dialog. The code is declared in the shared `api.ts` vocabulary merge, so the Host throw and the Client narrowing compile against one contract. Custom-bot sessions are never the marker and archive freely.

**Reinitialization is the one sanctioned archive.** The `super-reinit` route runs on the same sequential tail as the boot setup (one writer over the marker); a closure flag admits its own `archiveSession(marker, {stopActivity: true})` to the guard. `reinitSuperSession` skips the archive when the marked session no longer exists, then runs the ordinary setup: create via the schedule `new_once` vehicle, greet once, write the marker, delete the task, pin.

**Boot self-heals an archived marker.** `setupSuperSession` treats an archived marker session as absent and rebuilds it with a fresh greeting, replacing the old archive-respect rule; the pin-upkeep branch now requires an unarchived marker. This covers a crashed reinitialization and deployments archived before the protection existed.

**The client turns the refusal into a dialog.** The shared archive action emits `workspace/archive-rejected` (sessionId, reason) for every refusal other than running work — single and whole-Workspace alike; bot-agent's browser half narrows the protection code and opens a `shell.overlay` modal with Reinitialize / Cancel. Reinitialize calls the route and opens the fresh session; the workspace and session follow feeds refresh the sidebar. The running-work confirmation is unchanged: the admission question precedes the activity question, so a busy protected session raises the protection dialog, not the stop-and-archive one.

## Alternatives considered

**Report the protection through `workspace/session-activity`.** Rejected: `stopActivity: true` skips the activity question entirely, so the protection would be bypassable, and the refusal would carry the active-session code instead of a distinct one the client can branch on.

**Hardcode the marker check in the registry or the workspace-controller.** Rejected: the super assistant is bot-agent's business rule; a base package must not import a plus package or know its marker. The seam keeps the decision in the operation that makes it while the rule stays in its owning package.

**Reset the marker before the forced archive instead of a bypass flag.** Rejected: a crash between the reset and the archive would leave the old session unarchived and untracked. The flag admits exactly the reinitialization's own archive, and the marker moves only when the fresh session is durable.

**Keep archive-respect and offer restore only.** Rejected: the product decision is that the dedicated session is always present; an archived marker is a leftover to heal, not a user choice to honor. Reinitialization remains the explicit user path to replace the session.

## Consequences

**An accidental archive is a recoverable no-op.** Nothing is written; the dialog names the protection and offers the sanctioned replacement. The old session survives archived and can be restored from the archived filter.

**One greeting per incarnation.** Reinitialization and self-heal deliver a fresh greeting to the fresh session; the marker's `greetedAt` moves with it. Restarts of a live marker still never greet.

**The admission seam is a new public event.** Any plugin may refuse an archive; the refusal propagates as the listener's own error, so a listener whose caller is remote must throw a wire-meaningful failure (`RemoteError`) to keep its code across the gateway.

## Testing

`workspace.spec.ts` pins the seam (refusal propagates unchanged with no write even with `stopActivity`, admission after the existence check, idempotent repeats skip it, whole-Workspace refusal writes nothing). `super-session.spec.ts` pins the guard code and details through the registry path, the custom-bot boundary, the reinit route (forced archive admitted, fresh session greeted/pinned/marked, second greeting delivery, fresh marker protected), archived-marker self-heal, and the pure reinit rules over the structural host. `super-archive-dialog.client.spec.tsx` pins the dialog (empty without a request, copy and buttons, cancel settles, success settles, failure stays open with the alert). `apply.client.spec.ts` pins the client seam emit for single and whole-Workspace refusals and its silence for running work.