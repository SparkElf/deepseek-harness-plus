# Agent Note: Proactive agent master switch

Status: implemented

English | [中文](2026-12-09-proactive-master-toggle.zh.md)

## Problem

The proactive agent design (§2.6 of the approved plan) requires one General settings switch over `proactive.enabled` that pauses proactive automation without touching ordinary memory, the memory guardian, or everyday recall. The proactive package, the knowledge-base perception gate, and the switch itself ship as three independent releases, so the switch must drive linkage without an import edge to packages that may not be mounted.

## Decision

A new Plus package `@sparkelf/dsh-proactive-toggle` owns the settings key and the row; the proactive package owns the linkage executor.

- **Settings key as volatile Config.** The host half is a function plugin mounted under the entry id `proactive`; its `enabled: boolean` volatile field (default `true`) is the settings namespace field itself, edited live through the existing configuration forms. A `loader/volatile-update` listener applies the linkage once per accepted change.
- **Executor first, fallback second.** While the proactive package's `proactiveAgent` service is mounted, `applyEnabled(enabled)` is the single executor for schedule pause/resume, the bundled skill's invocation, perception gating, and the toggle summary; it is consumed structurally through `ctx.get` so the two releases stay decoupled. Without it, the fallback pauses/resumes only schedules whose title starts with the agreed `proactive:` prefix and records one summary under the personal `proactive-agent/summary/` directory; skill and perception gating always read the settings key in their owning packages.
- **Row pattern reuse.** The client half mirrors the `ui-action-cards` General settings row: `configForms.get('proactive')`, a `whileServed`-gated `settings.general.item` registration, accepted-value echo with refused/failed write errors, and eight locale dictionaries. `settings.configure({ auto: false })` keeps the entry off generated plugin pages.

## Alternatives considered

- **Rewrite the skill's `disable-model-invocation` frontmatter from the switch.** Rejected: the proactive-agent skill is a bundled provider skill whose invocation its owning package gates from the settings key; rewriting installed package files would fight that gate and the skill center's own switch.
- **Declare the key inside the proactive package.** Rejected: the switch must exist and persist the key even while that package is absent, and the knowledge-base gate reads the same key; one owner (this package) prevents double declaration.
- **A row inside `ui-settings-general`.** Rejected: the General section's documented ownership reserves feature rows to feature plugins.

## Consequences

- The `proactive:` title prefix is a cross-package protocol constant: proactive schedules carry it, guardian and ordinary tasks never do.
- The fallback summary addresses the personal edition's `local` memory user; the executor path carries no such assumption.
- Editions without the proactive package still show the switch; with no prefixed schedules the fallback changes nothing and writes no summary.

## Testing

Host specs boot the plugin behind the real Loader (`liveConfig`) and assert: default `true`, executor called once per accepted change with the fallback untouched, no-op on unchanged values, fallback scope isolation (guardian/ordinary/ended tasks untouched), resume on re-enable, refused-edit logging, and fallback summary presence/absence. Client specs assert the row registration, namespace gating, write wiring, disposal, and the switch's accepted-value/error/disabled behavior with the Chinese design copy.

## Related

- Proactive agent final plan §2.6 (design authority, `/root/projects/reports/proactive-agent-final-plan.md`).
- Sibling tasks: `p1-proactive-package` (executor, schedules, skill, summary single writer) and `p1-kb-perception` (perception write/recall gate reading the same key).
- [Proactive resident session identity](../bug-fix/2026-12-10-proactive-resident-session-identity.md) — the resume-by-id resident wiring the toggle's reconcile passes claim under.
