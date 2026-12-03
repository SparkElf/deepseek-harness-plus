---
description: "Sidebar skill center: browse loaded skills as a category-tiled market, toggle model invocation, create, delete, and add a GitHub repository's skills."
kind: "package-reference"
---

# @sparkelf/dsh-client-ui-skill-center

English | [中文](README.zh.md)

## Summary

A skill center for the dsh Web sidebar: browses loaded skills as a market of seeded-avatar rows grouped by source, enables or disables model invocation, creates skills, deletes them into a recoverable trash, adds the skills a GitHub repository holds, and lists connectors as brand rows with a detail page. Narrow screens collapse to one column with a bottom tab bar and a burger filter drawer.

## What it does

- **Sidebar entry** "Skill Center" opens a panel, registered through the official `sidebar.panellist` slot and the keyed `main` page slot — the same slots the Plugins panel uses, so the shell owns the row, label, and selected state.
- **Market rows**: skills grouped by discovery source (bundled / runtime / `~/.agents/skills` / `~/.dsh/skills` / project `.agents/skills` / project `.dsh/skills` / custom roots). Each row leads with a per-skill seeded avatar — a colored shape with two eyes on a dark tile — then the name and a one-line summary, the translated one when a translation sits beside the skill, otherwise the registry description. Groups are separated by a hairline and carry the view-all toggle in their head; a group previews six rows, and a category pill or a search query collapses the browse into one flat list.
- **Category color table**: each skill resolves to a market category (ai / coding / git / devops / search / security / data / writing / design / browser / general) from its explicit `category` frontmatter, else keyword classification over its name and routing text, else `general`. The category owns a hue and a self-written lucide-style glyph for the filter pills and the detail category tag; the hues and paths are original, not copied from LobeHub. The row mark itself is seeded per skill name over a shape set and a sampled palette, so two skills in one category still read apart.
- **Search**: a debounced local-first query through the shared `TextSearchIndex` (name and translated title fuzzily, routing text and path as substrings). A pasted `github.com` repository URL surfaces an add card whose `+` runs the install route and then reads as added.
- **Details**: a row opens a dialog with a stats head (tile, name, installed pill, category), the skill's facts, and its own `SKILL.md` body in a scrolling block. The body is read when the dialog opens, so a long skill costs nothing until it is asked for.
- **Row actions**: the model-invocation switch and a publish CTA stay inline; an overflow menu holds the detail, unshare, and danger delete actions.
- **Connector market**: connectors list as category groups of two-column brand rows — the vendor logo from `@lobehub/icons` (MIT) or `simple-icons` (CC0-1.0) on a dark tile, or a self-written monogram tile for vendors neither set carries — with a connect control at the row end. The row body opens a detail page that owns the enable switch, the per-capability switches, and an information card stating developer, integrator, category, and website.
- **GitHub add**: `POST /api/dsh-skill-center/install-github` shallow-clones a repository through an injectable clone runner, scans the conventions it may hold skills under, copies each into the user skill root, and always removes the temporary checkout.
- **Enable / disable**: rewrites `disable-model-invocation` in the skill's YAML frontmatter. The field is edited in place rather than re-serialized, so comments, key order, and the body survive.
- **Create**: writes a standard `SKILL.md` under the user or project root.
- **Delete**: moves the skill into a `.trash` sibling directory, where it can be restored.
- **Narrow screens (≤860px)**: one column of rows, the tab strip becomes a fixed bottom bar with safe-area clearance, the category filter folds into a burger drawer over a scrim, touch targets grow to 44px, and hover-only fills gain focus and active equivalents.

## Table of Contents

- [What it does](#what-it-does)
- [Design](#design)
- [Install](#install)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

## Design

Reading goes through the official `ctx.skills` registry, so the catalog and its hot reload are the harness's rather than a second scanner's. The registry's summaries deliberately omit file paths — they are invocation-neutral metadata — so a write resolves the path through `ctx.skills.get()` when an action actually needs to touch a file. `collect()` caches the catalog those calls share, so the resolve is not a second scan.

The three writes have no official equivalent; the registry is read-only. The content route resolves the file the panel listed first, then through `ctx.skills.get()`, then through the configured `translationRoot`: a bundled skill serves its body from inside an installed package, where the registry reports a path or a provider raises, so one source is never the only answer.

Every colour, border, and label weight comes from the shared alias tokens (`--dsw-alias-*`), and the sidebar glyph is `IconSkillOutline16` from `@deepseek-ai/dsh-client-ui-primitives`, so the panel and its row match the official panels beside them.

The market layout, category color table, group preview, and add state machine are design-referenced from LobeHub's skill market but written originally; no LobeHub application code is copied. The frame measures 880px flush to its edges with a 16px column gap, flat 8px-padded rows, a 15px/600 name over a 13px one-line summary, and hairline-separated category groups — the values sampled from the reference screenshots. The mobile framework (`TabBar`, `SafeArea`, `Burger`) is package-local for now: promoting it to `ui-primitives` and applying it to the agent market are coordinated follow-ups, because a feature plugin may not import another feature plugin's components.

## Install

The host half mounts the `/api/dsh-skill-center` route family; the client half registers the sidebar entry and page. Mount both through a profile composition.

## Model Experience

None, as this package is a Web GUI surface: it registers a sidebar entry and a panel, and contributes no tool, no system-prompt section, and no session event.

#### KV Cache effect

None; no string this package owns reaches a model request, so a request's cacheable prefix is unaffected by anything the panel does.

## Known Limitations and Deferred Work

No runtime invariant companion is published. The package owns no durable package-local state: the route handlers read the skill registry and write skill files, and every observable outcome is covered by the route tests.

- **Deletion refuses a symlinked skill**: a skill discovered through a symlink has no single owning directory to move, so the delete action is withheld for it.
- **The list omits file paths**: a registry-served row has no path, so the panel can neither offer its deletion nor read its body by path; whether either applies is known only when the action is attempted.
- **Grouping follows the discovery source label, not the file path**: a provider that reports an unrecognized source lands in the custom group.
- **GitHub add needs git on the host**: the install route shells out to `git clone --depth 1`; a host without git reports a readable clone failure and installs nothing.
- **The mobile framework is package-local**: the global bottom navigation (sessions / bots / skills / mine) belongs to the shell frame, and the shared promotion plus the agent-market application are deferred to a coordinated follow-up.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers, click to expand</summary>

This Dev Note is working context for maintainers; shipped behavior, limits, and rationale live in the sections above.

- Host routes live under `src`, and the panel lives under `src/client`. The host half reads the catalog through `ctx.skills` and resolves a file path only when a write needs one, because the registry's summaries are invocation-neutral and carry no path.
- No runtime invariant companion is published because the package owns no durable package-local state; the route tests observe the reads and writes directly.

</details>
