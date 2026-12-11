# Agent Note: Proactive resident session is resumed by id, named, and grouped — never re-created per restart

Status: implemented

English | [中文](2026-12-10-proactive-resident-session-identity.zh.md)

## Problem

The personal proactive agent leaked one resident heartbeat session per restart and per release switch, and every leaked session displayed as 「未命名」 under 「未分组」. Three causes combined. First, `ensureSession` claimed the reserved id through `sessionController.create({ sessionId })`: the host reuses a named session only while it is blank, so a resident that already ran a turn stays unchanged and create mints a fresh id — every boot minted a new session and retargeted the whole `proactive:` set at it (production accumulated nine ids in one heartbeat task's `involvedSessionIds` within a day). Second, the claim cwd was `process.cwd()`, the release mirror path; after a switch the persisted reservation belonged to the old mirror cwd, create refused with `session/conflict`, and the plugin deliberately abandoned the old id and claimed a fresh resident. Third, `sessionController.create` carries no title and attaches no workspace, and the schedule runtime's `nameSession`/`joinWorkspace` run only on the `new_once` first-delivery path that the early claim-and-retarget bypasses, so nothing named or grouped the resident.

Two adjacent defects surfaced with the same symptom set. The schedule runtime's crash recovery (`recoverOutstandingExecution`) requeued and watched the previous delivery's session by `lastDelivery.targetSessionId` even after the task was retargeted, keeping the abandoned resident alive. And the heartbeat model's NO_ACTION/SLEEP early exits skipped the round summary, leaving `summary/` with only resident-replacement audits.

## Decision

The resident follows the guardian-session precedent (`knowledge-base` guardianSession/guardianSchedule). `ensureSession` resolves by id first: a live agent is reused; a persisted session is resumed through `sessionController.resolveAgent` regardless of its recorded cwd or started turns; only `session/not-found` creates under the reserved id. An exists-but-busy, writer-held, or failed-resume answer defers to a later pass instead of minting. The cwd-conflict replacement mechanism (`isSessionCwdConflict`) is removed.

The claim cwd is the stable workspace anchor resolved lazily per reconcile pass: an explicit `config.cwd` override, else `defaultWorkspace.path`, else the workspace registered at the launch directory, else the first non-room workspace, else the launch directory — the guardian's `resolveGuardianCwd` chain. A release mirror path is never the anchor. An archived target (`workspaceRegistry.archivedSessionIds`, the cleanup lever) counts as missing: one fresh resident is created under the stable cwd, the replacement is remembered for retry passes, and a `summary/` audit records old-id-archived/new-id-authoritative (留档不删). A create that answers a different id — a concurrent first delivery started the reservation between resolve and create — keeps the reserved id and audits the minted blank for cleanup.

After every successful resolve, `dressSession` names the session 「超级助手后台」 through `sessionTitle` (a user-source title pins the name and is never overwritten), attaches it to the workspace at the stable cwd, and pins it with the guardian's bounded retry; every step is display-only and best-effort.

In the host schedule runtime, `recoverOutstandingExecution` returns false when the task's current target no longer names the receipt's session: a retarget abandons the old target's pending copy, and the next delivery resolves the current target. `involvedSessionIds` already syncs on retarget through the edit path's `involved()` and is now pinned by a test.

The plugin tracks the resident's open turn (`turn/start` → `user/message` source kind → `assistant/message` usage and text → `turn/end`). A schedule/webhook-driven round whose model wrote no summary through `proactive_ledger` gets a code-written fallback summary: outcome from the NO_ACTION/SLEEP/error markers, accumulated tokens, and a last-output excerpt. Disabled proactive, compaction and user-visit turns, and the crash-orphan `interrupted` closer write none.

## Alternatives considered

- **Keep create-first and replace on cwd conflict (the shipped 0.1.6–0.1.8 behavior).** Loses: it leaks one session per restart even without a release switch, because create mints whenever the named session has started; the conflict path added a second leak on switches.
- **Re-home the legacy resident's cwd to the stable workspace.** Loses: the session header cwd is immutable and `attachSession` validates it; no host surface re-homes a persisted session. Archiving the legacy resident and creating one fresh under the stable cwd is the supported cleanup, with history retained.
- **Drop the early claim and let the `new_once` first delivery name and group the session.** Loses: the task schedules must target an existing session at reconcile time; deferring all arming to the first heartbeat delivery leaves the set incomplete for up to 30 minutes and keeps the boot claim path that leaks.
- **Rely on the model to always write the round summary.** Loses: NO_ACTION/SLEEP early exits demonstrably skip it (production `summary/` held only resident-replacement audits); the obligation must be enforced in code.

## Consequences

One resident survives restarts and release switches; the sidebar shows a single named 「超级助手后台」 pinned in the default workspace. Legacy residents recorded under release mirror cwds are reused by id and named, but cannot join the stable workspace until archived — that cleanup is an operator decision (archive, never delete), reported with the leaked id list. Every heartbeat round leaves a summary even on silent exits. The recovery guard means a retargeted task never wakes its abandoned target; a pending reminder in the abandoned inbox stays there until that session is opened or archived.

## Testing

Focused plugin coverage (`plugin.spec.ts`): resident identity and reuse (resume-by-id on restart and across release cwds, create-only-when-missing under the stable cwd, archived replacement once with retry reuse and audit, busy deferral, user-title pinning, stable-cwd chain fallbacks, minted-blank audit) and the code-enforced round summary (NO_ACTION/SLEEP/error outcomes, tokens, ledger-write suppression, compaction/user/disabled/interrupted exclusions). Host schedule coverage: `execution.spec.ts` retarget recovery (the abandoned inbox stays untouched and the delivery resolves the current target) and `management.spec.ts` `involvedSessionIds` retarget sync. Both package suites run green under `serial-heavy.sh --light`.

## Related

- [Proactive master toggle](../feature/2026-12-09-proactive-master-toggle.md) — the enable-switch linkage this resident wiring reconciles under.
