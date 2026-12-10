# Agent Note: Proactive agent design docs — monorepo migration and final-plan alignment

Status: implemented

English | [中文](2026-12-10-proactive-design-final-sync.zh.md)

## Problem

The proactive-agent design documents (main draft, summary index, history archive, and the 25 per-task production prompts) stayed in the archived `SparkElf/dsh-plugins-plus` repository when the monorepo consolidation absorbed its packages; the monorepo carried only the downstream skill mirror. The main draft and the index still described the pre-final storage design — meta `maturity` column extensions, a `prospective_cues` table, a `proactive_proposals` queue table, a track-C cue matcher, daily budget gates, and a single heartbeat schedule — diverging from the approved six-part final plan (`reports/proactive-agent-final-plan.md`). The 25 task-file headers pointed at section numbers (§2/§4/§7/§8/§12/§13) that no longer exist in the restructured main draft.

## Decision

- **Migration with source attribution.** The three docs and a design-side copy of `references/tasks/` move to `docs/design/` (main draft, history archive, and index at `docs/design/`; task copies at `docs/design/proactive-agent/references/tasks/`, the path the final plan names). Content is byte-identical to the archived source except trailing-newline normalization required by the whitespace gate. The history archive stays frozen.
- **Main-draft alignment (bilingual §1–§10).** Storage converges to 0 new tables: the perception folder dimension, cues as ordinary memory (`tags=[cue, conditional]` + aliases/keywords write expansion, pull recall only), the `proactive-agent/` four-folder filesystem ledger with five type subfolders and zero status fields, and the three search params plus four index-integration changes. Triggers and scheduling become track-A dream extension + track-B one-prompt Idle Planner + multiple schedules into one resident heartbeat session + a 30m patrol heartbeat + webhook events. Guardrails converge to three (no budget gate; prompt self-discipline). Delivery uses five intent types and the auto-resume-pattern API. The general-settings enable switch `proactive.enabled` and skill mounting independent of sourceBase/resourceBase changes are stated explicitly.
- **Gate compliance with a minimal policy surface.** The main draft and the history archive are bilingual by construction and join the pairing manifest's existing exclusion category. The index and the 25 task copies are Chinese-authoritative mirrors of published skill content (the skill tree itself is outside pairing scope); the manifest excludes them under the structural category "Chinese-authoritative skill-content mirrors" so no second translation authority is created. `verify-concrete-terms` excludes the frozen history archive, mirroring its existing frozen `.agents/notes/archived/` category; the archive's wording stays frozen apart from whitespace normalization (EOF newline, one blank line after an anchor).
- **Index and header sync.** Index default values follow final-plan §4.2 (personal = A1/A2 + B1 + 14; group-chat adds 1/2); the folder count is 8 (06 memory-evolution belongs to the guardian); the 25 task headers in both the design copies and the downstream skill mirror redirect to the final plan's six-part sections.

## Alternatives considered

- **Keep the docs in the archived plugins repository.** Rejected: the repository is read-only, and the final plan references in-repo paths.
- **Renumber the main draft to the six-part structure.** Rejected: the index, history anchors, and cross-references use §1–§10; content alignment preserves the numbering.
- **Rewrite the task prompt bodies to the new storage in this batch.** Out of the assigned scope: this batch covers headers, index, and main draft; prompt bodies ship with the skill package.

## Consequences

- `docs/design/proactive-agent.md` is the in-repo bilingual expansion of the final plan; the final-plan file remains the wording authority.
- The design-side task copies and the downstream skill mirror are byte-identical; index file links point at the design copies.
- Task prompt bodies still name the legacy ledger tables (`proactive_promises`, `prospective_cues`); aligning them is a separate skill-release batch.

## Testing

- `validate-skills` in the source repository before its restoration: 25 skill files ok.
- Official `verify-md-links` checker functions over the changed corpus: 53 files, 0 broken links; full-repository `verify-md-links` and the `doc-quick` gate suite run on the migrated tree.
- `diff -rq` proves byte identity between the design copies, the downstream mirror, and the archived source.

## Related

- [Proactive agent master switch](2026-12-09-proactive-master-toggle.md) owns the `proactive.enabled` settings key and linkage executor.
- History archive: `docs/design/proactive-agent-history.md` (frozen).
