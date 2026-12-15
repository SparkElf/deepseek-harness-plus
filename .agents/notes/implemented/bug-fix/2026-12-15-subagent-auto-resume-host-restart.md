# Agent Note: Interrupted subagent Sessions resume on Host restart

Status: implemented

English | [中文](2026-12-15-subagent-auto-resume-host-restart.zh.md)

## Problem

`session-auto-resume` deliberately ignored subagent Sessions in its event observer, and the official README justified that choice by saying the parent Agent decides whether to delegate again. When the Host restarted mid-turn, an ordinary parent Session auto-resumed, but delegated subagent Sessions stayed interrupted with no continuation; the default Plus profile (`policy: resume`, `unsettledPolicy: resume`) did not resume them. Removing the observer guard alone is not enough: `sessionController.resolveAgent()` rejects subagent Sessions with `session/agent-busy` because subagent routing owns their lifecycle, so the ordinary restoration path cannot restore them.

## Decision

Mark subagent Sessions in `session-auto-resume` with an optional `subagent: true` marker field; old markers without the field keep their ordinary-Session meaning. On restoration, a subagent marker uses a dedicated path: read the Session log through `sessionQuery` to confirm the same `wasInterrupted()` condition, walk `parentSession` to the ordinary root Session and resolve that root through `sessionController.resolveAgent()` without sending it an extra message, then deliver the continuation prompt through a new Host-facing `ctx.subagents.deliverPrompt()` method that wraps the existing `SubagentManager.deliverPrompt()`. The subagent keeps its normal settlement delivery to its live direct parent and keeps its closing message, and the ordinary root still resumes from the startup queue when its own Turn was interrupted. The continuation prompt's final sentence now tells the parent that running subagents resume automatically and to check their status instead of immediately redelegating.

The new `residual-packages-experimental-session-auto-resume.patch` is the whole-package official-to-master delta for `packages/experimental/session-auto-resume`. The subagent-side method, README and test changes are absorbed into the existing single-owner `subagent-plus.patch`; the generated API catalog change is absorbed into the existing `residual-packages-extensions-cordis-host-runner.patch`. Both regenerated patches match pure official `dsh-v0.3.0-rc.2` with `git apply --check`, and the complete 202-patch declaration-order `--3way` replay reproduces the modified packages byte-for-byte.

## Alternatives considered

**Only delete the `origin === 'subagent'` guard and let the ordinary restoration path call `resolveAgent()`.** Rejected: `ApiSessionAgentController` intentionally rejects subagent Sessions with `session/agent-busy`, and bypassing subagent routing would lose the descriptor restoration, tree root ownership, and settlement-notice delivery.

**Deliver the continuation with `sendMessage(root, childId, ...)`.** Rejected: that path attributes the prompt to the root Agent (`agent-message`) and sets `omitClosingText`, which suppresses the child's closing answer in the settlement notice.

**Add a separate subagent patch entry alongside the existing `subagent-plus.patch`.** Rejected: both would edit `README.i18n.yaml`, `README.md`, `README.zh.md`, and `src/index.ts`, so a pure-official delta for the new entry cannot replay after the existing one zero-fuzz; updating the existing single-owner patch follows the 2026-12-14 patch-ownership rule.

## Consequences

- A marked subagent Session resumes under the configured startup policy once; a parent whose own Turn was interrupted still receives its own continuation once, and a subagent turns whose latest Turn is not interrupted is forgotten without a message.
- Subagent results still travel to their live direct parent. If a nested subagent's direct parent is an idle, not-resumed subagent Session, its settlement notice is dropped, matching the existing subagent result-delivery rule and documented in the package README.
- The marker schema addition is backward compatible; older markers load as ordinary Sessions. The model-visible continuation text changes, so the bilingual READMEs, the keyless Web snapshot, and the focused tests move together.
- No Host restart or running deployment is changed here; publishing a new Plus release and switching the profile remain a later release step.

## Testing

`packages/experimental/session-auto-resume/tests/service.host.spec.ts` covers subagent marking, restart continuation through subagent routing, an idle root resolved without a continuation, non-interrupted subagents forgotten, undecided subagent continuation, old-marker compatibility, and a pinned continuation prompt; `packages/subagent/subagent/tests/control.spec.ts` covers the new Host delivery method. The affected unit tier builds the host native system addon before running specs so fresh CI checkouts can exercise persistence-backed specs, and the two continuation model-selection tests wait for the Plus parent-model-follow propagation before asserting the latest selection. Focused tests, tsrs typecheck for both modified packages, `verify:plus-governance`, and package dependency verification pass. Full details are recorded under `/root/.dsh/evidence/subagent-auto-resume/`.
