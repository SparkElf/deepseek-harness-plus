---
description: "Sidebar skill center: browse loaded skills as a semantic-icon market, toggle model invocation, create, delete, add a GitHub repository's skills, and browse and install public-market skills in the plaza tab."
kind: "package-reference"
---

# @sparkelf/dsh-client-ui-skill-center

English | [中文](README.zh.md)

## Summary

A skill center for the dsh Web sidebar: browses loaded skills as a market of semantic-icon rows grouped by source, enables or disables model invocation, creates skills, deletes them into a recoverable trash, and adds the skills a GitHub repository holds. The plaza tab browses the public ClawHub market (plus a token-configured skills.sh index) and installs one entry after a source-and-risk confirmation. Connectors are managed on the official Plugins / Connectors pages, not here. Narrow screens collapse to one column with a bottom tab bar and a burger filter drawer. The package also ships the `skill-authoring` meta-skill as a bundled provider, so the skill-writing standard travels with the skill center itself.

## What it does

- **Sidebar entry** "Skill Center" opens a panel, registered through the official `sidebar.panellist` slot and the keyed `main` page slot — the same slots the Plugins panel uses, so the shell owns the row, label, and selected state.
- **Market rows**: skills grouped by discovery source (bundled / runtime / `~/.agents/skills` / `~/.dsh/skills` / project `.agents/skills` / project `.dsh/skills` / custom roots). Each row leads with its icon — the owning package's served artwork for a bundled skill whose package declares one, otherwise the per-skill semantic mark: the colored logo body itself on a transparent ground, with no outer tile, border, or background block — then the name and a one-line summary, the translated one when a translation sits beside the skill, otherwise the registry description. Groups are separated by a hairline and carry the view-all toggle in their head; a group previews six rows, and a category pill or a search query collapses the browse into one flat list. Expanded groups and flat lists page at 24 rows through a shared page-number pager — prev/next beside numbered pages with the current page marked — and a new query, category, or tab returns to the first page while category counts stay global. Group headers carry reader-facing source names from the locale dictionary (系统内置 / 个人 / 项目 / 仓库 / 自定义 / 运行时), never the discovery root paths the host reports.
- **Semantic icon table**: an ordered needle table over the skill name, then its routing description, then its market category resolves each row to an icon kind. Document kinds (markdown, spreadsheet, pdf, slides, Word, web) and the TypeScript / JavaScript brand squares delegate to the shared primitives file artwork; the remaining kinds (docker, python, shell, git, chart, cloud, search, shield, pen, office, form, book, plugin, layout, memory) are logo-style marks whose graphic body carries the colors. The row and detail head prefer the served icon: the list route reads the skill's own `icon.svg` beside its instruction file first (`skills/<name>/icon.svg` inside a plugin package, or beside a user/project SKILL.md), then falls back to the owning package's declared icon for a bundled skill, and serves it as a data URL; an image that fails to load returns to the semantic mark. A skill-level icon takes priority over the package-level one, so a plugin shipping several skills dresses each separately rather than sharing one mark. The skill center keeps its own git-workflow override needles (`dataops-push`, `release-pr`, `stacked-pr`, `pre-push`, `pull-request`) ahead of the shared resolver, so a push/release/PR skill keeps the gradient git logo even when its routing description mentions code or prose; the shared primitives table the bot scope selector reads is unchanged. Per the user aesthetic ruling of 2026-12-10, filled colorful rounded gradient marks are preferred over restrained line-art for these skill icons. The market category (ai / coding / git / devops / search / security / data / writing / design / browser / general) still drives the filter pills and the detail category tag.
- **Search**: a debounced local-first query through the shared `TextSearchIndex` (name and translated title fuzzily, routing text and path as substrings). A pasted `github.com` repository URL surfaces an add card whose `+` runs the install route and then reads as added.
- **Details**: a row opens an inner page: a head with the semantic icon, name, and a shared badge only for approved eligible skills over two columns — the reading column previews the selected package file (SKILL.md by default), and the 320px action sidebar carries one action row (the enable/disable toggle plus, for non-bundled skills, the publish or unshare action), the compact facts card (when-to-use, category, and a reader-facing source label; no raw level, provider, or filesystem path), and the package file tree whose rows switch the preview. On desktop the detail fills the panel height and the document and the file tree each scroll inside their own column, keeping the back action and the head in place. Files are read when the detail opens, so a long skill costs nothing until it is asked for.
- **Row actions**: the model-invocation switch and the overflow-menu trigger are the row's only controls; a shared badge (已共享) appears only once the plaza approves an eligible skill and never on bundled rows. The overflow menu holds publish/resubmit and unshare for non-bundled skills only (runtime-bundled skills are not workspace content the plaza carries), then detail, then the danger delete action behind a hairline. Delete is enabled for a skill that owns its file, withheld for symlinked and pathless rows, and on bundled rows stays disabled with the built-in reason as its tooltip.
- **GitHub add**: `POST /api/dsh-skill-center/install-github` shallow-clones a repository through an injectable clone runner, scans the conventions it may hold skills under, copies each into the user skill root, and always removes the temporary checkout.
- **Public market**: the plaza tab aggregates the anonymous ClawHub catalog and, when `skillsShTokenRef` names a credential holding a Vercel OIDC token, the skills.sh index. Each source carries its own cache, ETag revalidation, 429 backoff, and failure status, so one unreachable source never empties the page. The merged listing pages continuously at 24 rows across sources, keeping each row's source badge. The head is one row — title with the global count, the source status chips, and an ordering dropdown at the right edge — offering most-installed (default), name A-Z, and recently-updated over the merged cross-source list; rows whose source omits the active field sort last with a disclosed count, and a new ordering resets the pager to the first page while every count and badge stays global. The listing reloads on tab entry and search, so the head carries no manual refresh action. Cards show a source badge with the market's publish capability; installing opens a confirmation dialog with the source, origin, and a third-party risk notice, and only a confirmed request installs. Native ClawHub entries install from their ZIP archive, skills.sh index entries through their origin GitHub repository (the install-github clone path), and skills.sh API entries from their file snapshot — all through the same scan-and-copy writer into the user skill root.
- **Enable / disable**: rewrites `disable-model-invocation` in the skill's YAML frontmatter. The field is edited in place rather than re-serialized, so comments, key order, and the body survive.
- **Create**: writes a standard `SKILL.md` under the user or project root.
- **Bundled skill**: registers `skill-authoring` (the skill-writing meta-skill) as a bundled provider from `skills/skill-authoring/`; catalog metadata reads the skill's own frontmatter, and the publish whitelist carries the whole skill directory including its `icon.svg`.
- **Delete**: a confirmation dialog naming the skill gates the request; confirming moves the skill into a `.trash` sibling directory, where it can be restored, and reloads the list. A failed delete keeps the row and reports the failure through one app-wide `shell.overlay` toast that outlives the panel.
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

The `files` and `file` routes serve the skill's real package for the detail page: `files` walks the skill directory (dot entries and symlinks skipped, bounded in count and depth) and `file` reads one selected relative path confined to the package root, stripping frontmatter only from the main file, marking binary content, and capping a preview at 256 KB.

The market aggregator (`src/market.ts`) is one instance per activation: its listing cache and rate-limit backoff live on the instance. ClawHub is the out-of-the-box source; skills.sh stays `needs-auth` until a token resolves, because every skills.sh endpoint requires a Vercel OIDC token. The install route re-resolves the entry's files from the source rather than trusting a client-supplied reference, refuses a ClawHub `malicious` moderation verdict, and requires `confirmed=true`.

Every colour, border, and label weight comes from the shared alias tokens (`--dsw-alias-*`), and the sidebar glyph is `IconSkillOutline16` from `@deepseek-ai/dsh-client-ui-primitives`, so the panel and its row match the official panels beside them.

The skill icon resolves as the served skill/package artwork, then a brand-needle logo, then the git-workflow override, then the shared semantic mark. Every mark body contain-fits into the file-document baseline box — the office document glyph's visible width (x 1.60913–26.3909 of the shared 28-unit viewBox) at the requested edge height — so no row's icon reads as a proportionally shrunk file icon: at most the baseline width and height, touching at least one edge; library assets therefore carry a viewBox equal to their visible content bounds, the office document trio included: cropped to the same document content box, its rendered size at the baseline box stays the user-approved width and height. `icon-library/` is the package-owned source for the brand logos and original gradient icons, shipped via the `icon-library/**` `files` entry with a `manifest.json` recording each asset's source, license, brand, skill mapping, and SHA-256 under a trademark nominative-use policy. `src/client/skill-brand.ts` owns the brand-needle table that resolves a brand from the skill name before the shared resolver's description pass, so a connector skill whose description mentions documents or sheets keeps its brand logo rather than a file badge; the brand logos render from `src/client/assets/brands/` through the package asset route. The shared base needle table and the bot scope selector are unchanged. See `icon-library/README.md`.

The market layout, category color table, group preview, page-number pager, and add state machine are design-referenced from LobeHub's skill market but written originally; no LobeHub application code is copied. The pager follows LobeHub's measured pattern — prev/next plus numbered pages, right-aligned under the list, current page marked — at 24 rows per page for the row lists, reusing the shared Pill atom and the panel's icon button. The ordering dropdown follows LobeHub's measured sort-control form — an outlined trigger with the ordering glyph, the current label, and a chevron, opening a check-marked option menu — rendered through the shared Menu atom; the head keeps title, count, source chips, and the trigger on one row at desktop widths and at most two rows at ≤860px. The page container adopts the official Plugins page's geometry: responsive inline insets `clamp(24px, 4vw, 48px)` (20px at ≤767px), a centered 960px column, a 28px head top inset, 32px between the head and the content, and a 48px bottom inset. Rows keep the reference's flat 8px padding, 15px/600 name over a 13px one-line summary, 16px column gap, and hairline-separated category groups. The detail inner page splits into a reading column — the selected package file's preview, SKILL.md by default — and a 320px action sidebar carrying one action row (the enable/disable toggle beside the share action for non-bundled skills), the compact facts card, and the package file tree whose rows switch the preview; narrow screens stack the sidebar. The detail locks the page scroll at every width: the reading region's document and the sidebar's file tree are the only scrollports, each bounded to the panel height; narrow screens stack the two regions into two bounded rows that each scroll inside themselves. The mobile framework (`TabBar`, `SafeArea`, `Burger`) is package-local for now: promoting it to `ui-primitives` and applying it to the agent market are coordinated follow-ups, because a feature plugin may not import another feature plugin's components.

## Install

The host half mounts the `/api/dsh-skill-center` route family; the client half registers the sidebar entry, the page, and the deletion-failure notice in the shell's overlay slot. Mount both through a profile composition.

## Model Experience

The panel is a Web GUI surface: it registers a sidebar entry and a panel, and contributes no tool, no system-prompt section, and no session event of its own. The bundled `skill-authoring` skill is model-invocable: its catalog description enters the skill directory the model routes on, and its body loads only when the skill tool invokes it.

#### KV Cache effect

The bundled skill's catalog description joins the skill directory inside the cacheable prefix; its body and references load only on invocation, so an unused skill costs one directory line and the panel's own behavior still reaches no model request.

## Known Limitations and Deferred Work

No runtime invariant companion is published. The package owns no durable package-local state: the route handlers read the skill registry and write skill files, and every observable outcome is covered by the route tests.

- **Deletion refuses a symlinked skill**: a skill discovered through a symlink has no single owning directory to move, so the delete action is withheld for it.
- **The list omits file paths**: a registry-served row has no path, so the panel can neither offer its deletion nor read its body by path; whether either applies is known only when the action is attempted.
- **Grouping follows the discovery source label, not the file path**: a provider that reports an unrecognized source lands in the custom group.
- **GitHub add needs git on the host**: the install route shells out to `git clone --depth 1`; a host without git reports a readable clone failure and installs nothing.
- **skills.sh needs a Vercel OIDC token**: every skills.sh API endpoint authenticates with a short-lived Vercel OIDC token, so the source stays off (`needs-auth`) until `skillsShTokenRef` names a credential holding one; ClawHub browsing and installing work without it.
- **Market publishing is deferred**: the badges mark ClawHub publishable and skills.sh read-only, but no publish route ships this round; publishing to a public market is a separate follow-up.
- **Market install overwrites a same-name local skill**: it shares the install-github copy contract; the confirmation dialog states the overwrite before the request.
- **The mobile framework is package-local**: the global bottom navigation (sessions / bots / skills / mine) belongs to the shell frame, and the shared promotion plus the agent-market application are deferred to a coordinated follow-up.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers, click to expand</summary>

This Dev Note is working context for maintainers; shipped behavior, limits, and rationale live in the sections above.

- Host routes live under `src`, and the panel lives under `src/client`. The host half reads the catalog through `ctx.skills` and resolves a file path only when a write needs one, because the registry's summaries are invocation-neutral and carry no path.
- No runtime invariant companion is published because the package owns no durable package-local state; the route tests observe the reads and writes directly.

</details>
