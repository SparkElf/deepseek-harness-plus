# Agent Note: Plaza market ordering control

Status: implemented

English | [中文](2026-12-09-plaza-sort-control.zh.md)

## Problem

The plaza tab's public-market head offered no ordering: the merged ClawHub+LobeHub listing rendered in host read order (each source's own popular order, concatenated), with no way to browse by name or recency. The head also spent a row on a manual refresh button although the listing already reloads on tab entry and search, and the source status chips sat on their own row below the title. The author asked for a sort control benchmarked on LobeHub's live skill market, plus a single-row head (title + count + source chips + sort) with the refresh button removed.

## Decision

A `market-sort.ts` module owns the cross-source ordering; `MarketSection` renders one head row — title with the global count, the source status chips, and a sort dropdown at the right edge — and orders the merged list before pagination.

- **Live LobeHub reference.** The 2026-12-09 ego-browser capture of lobehub.com/skills?category=all measured an outlined combobox trigger (ordering glyph + current label + chevron, `aria-haspopup=listbox`) at the list toolbar's left, opening a check-marked option menu: Recommended (default), Downloads, Rating, Review Count, GitHub Stars, Recently Updated; the landing sections link `sort=installCount`, `sort=commentCount`, `sort=ratingAverage`, `sort=updatedAt`.
- **Option set follows adapter data.** The host adapter serves `installs` (ClawHub `downloads` / `stats.downloads`, LobeHub `installCount`) and `updatedAt` (ClawHub `updatedAt` / `metrics.updatedAt`, LobeHub `updatedAt`); skills.sh serves no `updatedAt`. The control therefore offers most-installed descending (default, matching LobeHub's `sort=installCount` and ClawHub's `sort=downloads`), name A-Z, and recently-updated descending — not LobeHub's rating/review/stars options, which no adapter field supports. LobeHub's own browse default is Recommended; no recommendation score exists here, so the author fixed installs descending as the default.
- **Missing fields last, disclosed.** Rows without the active field sort after every row that has it, and the section renders a status line naming the count. Name ordering never lacks a field.
- **One ordering over the merged list.** The comparator runs after the category filter and before the pager slice, so a ClawHub row and a LobeHub row compete on one field; ties break by display name for a deterministic order. Every count (head, source chips, category pills) and every source badge reads the unsorted listing and stays unchanged; a new ordering joins query and category in the first-page reset effect.
- **Pattern reuse.** The dropdown renders through the shared Menu atom (`selectedId` + check selection) with the shared `IconChevronsUpDownOutlineRegular` / `IconChevronDownOutlineRegular` glyphs; the trigger reuses the panel's hairline border, hover fill, and focus ring tokens. The head is flex with the trigger at `margin-left:auto`; at ≤860px a two-row grid (title + sort, then chips) caps the head at two rows. The built-in and personal tabs carry no ordering control.

## Alternatives considered

- **Segmented three-pill control.** Loses: three Chinese labels occupy ~250px of the single head row; LobeHub's measured form is a dropdown whose trigger shows only the active label.
- **Host-side sort parameter.** Loses: the merged listing is cached per source query; a client ordering over the served rows keeps the cache, the counts, and the badges untouched and needs no wire change.
- **LobeHub's full six-option menu.** Loses: rating, review count, and GitHub stars have no adapter field; offering them would sort on absent data.

## Consequences

The plaza's default order changes from host read order to installs descending across sources, so the two sources interleave; the pagination spec's fixture now carries installs descending with index to keep its assertions about the pager. The head loses the manual refresh action (the failed-state retry button stays); the `market.refresh` locale key is removed with its only consumer. The source chips move into the head row, and the mobile head is bounded to two rows.

## Testing

`tests/market-sort.client.spec.ts` (5 tests) covers the cross-source installs order, missing-field-last with name tie-breaks, display-name A-Z, updatedAt descending with invalid/undated rows last, and input non-mutation. `tests/SkillCenterPage.market-sort.client.spec.tsx` (5 tests) covers the default order with the disclosed missing count, the single head row without a refresh action, ordering switches keeping counts/chips/badges global, the pager reset on ordering change at 30 rows, and the control's absence on the built-in/personal tabs. The package suite passes 191/191; package typecheck and the tsdown build with `node --check` pass.

## Related

- [Skill center list pagination](2026-12-09-skill-center-list-pagination.md) owns the pager this ordering resets and slices before.
- [Plaza LobeHub source swap](2026-12-09-plaza-lobehub-source-swap.md) owns the dual-source adapter whose fields bound the option set.