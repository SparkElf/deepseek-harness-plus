# Agent Note: Skill center list pagination

Status: implemented

English | [中文](2026-12-09-skill-center-list-pagination.zh.md)

## Problem

The plaza tab rendered the entire merged public-market listing in one list (96 rows on the personal deployment), and the built-in/personal lists had no pagination either: search results were unbounded, and a category selection hard-capped the flat list at 24 rows with no way to reach the rest. The author asked for pagination on all three tabs, borrowing LobeHub's mature pattern after live verification.

## Decision

One shared page-number pager (`ListPager`) pages every complete list at 24 rows: the plaza's merged ClawHub+LobeHub listing, the built-in/personal flat filter/search lists, and expanded source groups. The live fetch of lobehub.com/skills (2026-12-09, raw HTML) measured a numbered pager — prev/next buttons with aria-labels, numbered page items with a marked current page, right-aligned under the list — at pageSize 21 for its three-column grid; the row lists here page at 24.

- **Pattern reuse.** Page numbers render through the shared Pill atom and prev/next through the panel's icon button, so focus rings, hover fills, and the narrow screen's 44px touch targets apply unchanged; the only new CSS is the right-aligned pager container, the ellipsis span, and the disabled icon-button state.
- **Global counts, first-page resets.** Category chip counts and the market head count read the full filtered listing, never the page; a new query, category, or tab resets to page 1, and collapsing a group resets its page.
- **Cross-source continuity.** The pager slices the plaza listing after the head's ordering control sorts it (most-installed by default; see [Plaza market ordering control](2026-12-09-plaza-sort-control.md)), so a page boundary crosses sources without dropping badges; each row keeps its source badge.
- **Scroll and keyboard.** A page change scrolls the list back to its top (`scrollIntoView` guarded for jsdom); every pager control is a real button with aria-labels and `aria-current="page"`. Long page runs window to first/last anchors plus the current neighbourhood with ellipses.

## Alternatives considered

- **Load-more button / infinite scroll.** Loses: LobeHub's measured pattern is a numbered pager; load-more keeps the DOM growing and loses the position affordance the author asked to borrow.
- **LobeHub's exact 21-row page.** Loses: 21 serves its 3×7 card grid; the row lists here read cleaner at 24 (12 two-column grid rows), the task's suggested size.
- **Paginate the six-row group preview.** Loses: the preview is a bounded landing view by design; pagination applies to complete lists (expanded groups, flat results, market).

## Consequences

The plaza renders 24 rows per page instead of 96; category-only flat lists reach rows beyond the old 24 cap through later pages. The group rendering moved into a `SkillGroupSection` component so each expanded group owns its page state. The DataOps contributed plaza section beside the market keeps its own rendering (separate plugin ownership).

## Testing

`tests/SkillCenterPage.pagination.client.spec.tsx` (9 tests) covers the 96-row dual-source plaza paging continuously with badges intact, global counts on page 2, category/query/tab resets, edge-disabled prev/next with aria labels, ellipsis windowing at 9 pages, category/search flat paging beyond 24, and expanded-group paging with collapse reset. The package suite passes 181/181.

## Related

- [Plaza LobeHub source swap](2026-12-09-plaza-lobehub-source-swap.md) owns the merged dual-source listing this pager slices.
- [Plaza public-market row list](2026-12-09-plaza-market-row-list.md) owns the row rendering the paged listing keeps.
