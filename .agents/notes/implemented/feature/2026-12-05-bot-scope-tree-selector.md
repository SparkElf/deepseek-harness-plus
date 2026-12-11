# Agent Note: Bot scope editor — searchable lists and a knowledge file tree

Status: implemented

English | [中文](2026-12-05-bot-scope-tree-selector.zh.md)

## Problem

The bot detail's scope card (P1c) edited the knowledge scope as a raw prefix textarea and the tool/skill policies as an unsearchable checkbox wrap. Users reported the whitelist/blacklist card showing "加载失败": diagnosis on the live plus-128 deployment showed the served client (alpha.133+) calling the composition route's empty universe read while the running host process still held the pre-deploy alpha.132 handler, which refuses an empty read with `missing id or templateId`. The host bundle on disk already carried the universe read; the 23:58 restart completed 23 seconds before the 23:58:38 targeted deploy, so the fix needs the deferred unified supervisor restart, not a source change.

## Decision

The knowledge scope becomes a checkable file tree (`client/KbTreeSelect.tsx` + `client/kbTree.ts`) that reads the knowledge-base plugin's own same-origin API (`config`, `status`, `list`) — no second file API and no new host route. It loads the whole visible tree once so search covers every level, and follows the knowledge tree's display caliber: the personal edition shows the owner's children flush at the top (`personal/<callerId>` resolved from the KB status), the team edition keeps the audience buckets; internal names the knowledge tree hides (`知识图谱`, `_trash`; dot entries never arrive from the KB host list) are skipped. Paths stay view-relative, the same spelling the `kbScope` tool guard compares.

Selection semantics move to `src/paths.ts`, shared by the host guard (`policy.ts`) and the browser tree: checking a folder selects its prefix and drops the descendant selections it makes redundant; a row covered by a selected ancestor reads checked and disabled with a coverage tooltip; chips show the stored paths (owner prefix dropped for display in the personal edition) with per-item removal and clear. Tool/skill policies gain a search field over the offered names (the client search rule through `TextSearchIndex`), a scrollable checked list, and the same chips. Both universe and tree reads offer an explicit retry on failure.

The tool/skill list is the shared `CatalogPicker` primitive in `ui-primitives` (search field, semantic-icon + name + description + checkbox rows, selected chips, clear), the same control the skill center reads its icons from: the semantic icon resolver and gradient artwork moved to `ui-primitives` (`SemanticFileIcon`, `semantic-file-icon-artwork`), and the skill center's `SkillFileIcon` is now a thin wrapper over that shared source. The composition route's universe read carries `{name, description}` rows (`toolUniverse`/`skillUniverse`) so the picker shows each tool's and skill's routing description; this host field activates at the unified supervisor restart.

## Alternatives considered

**Reuse the knowledge-base `KnowledgeFileTree` component.** Rejected: it inlines the better-sidebar explorer (not checkable), speaks absolute workspace paths, and lives in another repository's client bundle; the selector instead reuses its data surface and display caliber.

**Lazy per-level loading with search over loaded rows only.** Rejected: search would silently miss unexpanded folders, which is the unfriendly behavior this change removes; the personal tree is small and the team listing is permission-filtered.

**Tri-state propagated checkboxes.** Rejected: propagation enumerates leaves, while the stored model is prefixes — a selected folder must cover files added later without re-selection.

## Consequences

Component and helper specs cover the caliber, coverage, chips, search, and retry paths; the host guard keeps its own policy specs over the shared `paths.ts`. The shared picker and icon source live in `ui-primitives`, a boot-cached static baseline: a dynamic plugin lib hot-serves, but a build importing the new `CatalogPicker`/`SemanticFileIcon` exports resolves them only after a supervisor restart loads the new base, and the composition route's `{name, description}` universe likewise activates at that restart. A bot-agent/skill-center lib that imports the new base must therefore be deployed together with the base restart, not hot-deployed ahead of it. Playwright system cases run against an isolated dev instance of the release (fresh boot, new base), never production 3080.
