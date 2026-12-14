# Agent Note: Merge-flow standing orders and merge-queue feasibility

Status: implemented

English | [中文](2026-12-14-merge-flow-standing-orders.zh.md)

## Problem

The session's ~20 PRs plus ~8 rebase reruns paid 9–12 min of hosted CI per round, and each BEHIND refresh cost a worker→lead discretion round-trip (10+ predictable rounds) plus a full CI rerun. GitHub merge queue was the candidate: it serializes merges, auto-rebases each entry onto master, and runs CI once per merge group instead of once per rebase.

## Decision

**Merge queue is not feasible under the current house protection.** Evidence (`gh api`, 2026-12-14):

- The master ruleset (id 20839256) requires the status checks `PR scope` and `Checks` with a strict up-to-date policy; the [ruleset alignment decision](2026-12-14-master-ruleset-align-real-checks.md) owns the retirement of the former phantom contexts `Required PR evidence` and `Diff and composition metadata` quoted in the evidence below.
- No workflow, script, or host tool in this repository publishes either context: PR #947's head commit and the master merge commit carry only github-actions check runs (declarations, pack, contracts, PR scope, Dependency layout, issue workflows); neither required context appears. Every merge lands via `gh pr merge --admin` bypass.
- GitHub merge queue waits for the required checks on the merge-group head SHA. With no publisher, an enabled queue stalls indefinitely; continuing `--admin` merges bypasses the queue entirely. Enabling it would require building `merge_group` publishers for both phantom checks, adding `merge_group` triggers to the ci/release workflows, and changing the house merge flow — cost exceeds the benefit, and the single-identity weighted-approval constraint is unchanged.
- Phantom-check governance landed in the [ruleset alignment decision](2026-12-14-master-ruleset-align-real-checks.md): the required contexts are the real `PR scope` and `Checks`. Merge queue remains infeasible — the ci workflows carry no `merge_group` triggers, and the single-identity weighted-approval constraint is unchanged.

**Standing orders replace the queue's serialization benefit:**

1. Worker auto-rebase: a PR whose merge state is BEHIND is rebased onto `origin/master` and pushed with `--force-with-lease` after checking remote movement — no discretion round-trip. The [rebase rationale note](2026-08-02-native-github-stacks-and-optional-rebases.md) remains the authority for lease protection and the post-rewrite re-audit.
2. Lead merge-on-green: the lead watches checks and merges as soon as they pass with the required approval, without waiting for a worker ping.
3. Wave single-integration branch: related changes in one wave ride one integration PR (one CI run, one rebase surface); independent surfaces stay separate PRs.

## Alternatives considered

**Enable merge queue now.** Rejected: the phantom required checks stall the queue (evidence above).

**Build merge_group publishers for the phantom checks.** Rejected for this batch: the checks' intended assertions are undefined in this fork (no publisher ever existed); the phantom-checks task resolved by aligning the ruleset to the real check surface instead of building publishers.

**Keep asking before each rebase.** Rejected: 10+ predictable round-trips per session, each costing a CI rerun wall.

## Consequences

A BEHIND refresh costs one rebase + one CI run with no human round-trip; the lead's merge latency drops from worker-ping-bound to check-bound. Wave batching cuts N related PRs' N CI runs and N rebase surfaces to one. Quantified expectation: ~8 rebase rounds × (9–12 min CI + 10–15 min round-trip) ≈ 2.5–3.5 h saved per session of this shape; wave batching saves (N−1) × CI wall per wave. The standing orders are documented in root AGENTS.md (PR history conventions) and the runbook below.

## Runbook

Worker, on opening or refreshing a PR:

1. Read the merge state (`gh pr view <n> --json mergeStateStatus`, or REST `repos/.../pulls/<n>` when GraphQL is unavailable).
2. BEHIND → `git fetch origin master && git rebase origin/master`, check remote movement, then `git push --force-with-lease`; abort if the remote moved unexpectedly.
3. Re-run the focused checks the outgoing diff requires (dsh-pre-push-checks); the push triggers CI.
4. Do not ping the lead for merge readiness; the lead watches.

Lead, on watch:

1. Watch the PR's checks through a background job or periodic state read (no busy-poll).
2. Green + approval satisfied → merge immediately (`--admin` per house flow); do not wait for a worker ping.
3. After merge, notify workers whose PRs are now BEHIND; they auto-rebase per order 1.

Wave planning:

1. Group related changes (same mechanism or surface) into one integration PR.
2. Keep independent surfaces separate; verify no file overlap so merge order needs no mutual rebase.
