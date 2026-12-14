# Agent Note: master required checks align with the real CI surface

Status: implemented

English | [中文](2026-12-14-master-ruleset-align-real-checks.zh.md)

## Problem

The master ruleset (`plus-main-protection`, id 20839256) required the status contexts `Required PR evidence` and `Diff and composition metadata` under a strict up-to-date policy, but no workflow, script, or host tool in this fork publishes either context: a repository-wide grep finds zero producers, and the strings trace only to the pre-rebuild history. The real PR check surface is `PR scope` (the `pr-scope` job) and `Checks` (the `checks` job) in ci.yml. The phantom contexts therefore provided zero protection while making every normal merge structurally impossible: all merges landed through the sole bypass actor (SparkElf, `pull_request` mode) via `gh pr merge --admin`. The [merge-flow standing orders](2026-12-14-merge-flow-standing-orders.md) recorded the finding and deferred governance to this task. Weighted approval (2 points, author excluded) also has no server-side enforcement: its publisher workflows (`weighted-approval.yml`, `weighted-approval-review-event.yml`) were removed in the CI cleanup, and the deployment's single gh identity (SparkElf) scores 0 as author and 1 otherwise, never reaching the threshold locally.

## Decision

User approval (2026-12-14, chat answer relayed by the lead: 「用户已批选项 B＝ruleset 对齐实际检查面」) aligns the ruleset's `required_status_checks` contexts to the checks ci.yml actually reports: `PR scope` and `Checks`. The PUT replaces only the contexts array; the strict policy, `pull_request` rule, deletion/non-fast-forward rules, enforcement, conditions, and the SparkElf bypass actor are preserved byte-for-byte (before/after JSON diff verified). The bypass is retained and documented in [.github/AGENTS.md](../../../../.github/AGENTS.md) as the explicit merge path for agent waves. Server-side weighted-approval enforcement is an optional follow-up (a single publisher job posting a `Weighted approval` context); genuine two-party review requires the user to provision a second identity (e.g. a bot account in the reviewerPoints table) and is out of this change's scope.

## Alternatives considered

**Build publishers for the phantom contexts (option A).** Rejected for now: the contexts' intended assertions are undefined in this fork, building them recreates CI surface the cleanup retired, and the strict up-to-date policy raises rebase frequency for agent waves. Retained as an optional minimized follow-up for weighted approval only.

**Keep the phantom contexts.** Rejected: zero protection plus a structural admin-bypass dependency for every merge; the rule misrepresented what CI enforces.

**Remove the SparkElf bypass actor.** Rejected: with one local identity no PR reaches the approval threshold, so removing the bypass deadlocks agent-wave merges; the user chose to retain and document it.

## Consequences

A green PR reports `PR scope` and `Checks` and satisfies the status-checks rule without bypass; the remaining merge gate is the `pull_request` review rule. Agent-wave merges keep the documented `--admin` path (the author identity cannot self-approve). Weighted approval stays enforced by review discipline and the approval-policy test rather than server-side; the gap is recorded here and in .github/AGENTS.md until the optional follow-up lands. The merge-queue infeasibility conclusion of the standing orders is unchanged: the ci workflows still carry no `merge_group` triggers.
