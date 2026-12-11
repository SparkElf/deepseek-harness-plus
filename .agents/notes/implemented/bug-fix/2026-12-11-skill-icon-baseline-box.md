# Agent Note: skill icons contain-fit into the file-document baseline box

Status: implemented

English | [中文](2026-12-11-skill-icon-baseline-box.zh.md)

## Problem

The skill center's builtin grid mixed two icon geometries. The office document marks (excel / word / pptx, and the shared `FileTypeIcon` document body) draw a document path spanning x 1.60913–26.3909 of a 28-unit viewBox at full height, so at a 40px row edge their visible glyph is 35.40×40. Every other mark — served `icon.svg` artwork, brand logos, and the semantic gradient logos — rendered its body in a square 40×40 box while its viewBox carried empty margin (the data-dashboard tile keeps 5 of 36 units per side; the semantic book keeps 14 of 128), so the visible glyph shrank in both dimensions at once (measured 28.89×28.89 for the tile, 24.44×21.67 for the genui bubble). The user ruled the file-document width and height satisfactory and required every other icon to stay within both while matching at least one, so no row reads as a proportionally shrunk file icon.

## Decision

- `SkillFileIcon` contain-fits every mark body into the file-document baseline box: width = edge × (26.3909 − 1.60913) / 28, height = edge. Served artwork and brand images keep `object-fit: contain` at that box; semantic logo SVGs take the box as their width/height with the default `xMidYMid meet`; `FileTypeIcon` keeps the requested edge because its document body already fills the baseline box exactly. The transparent ground span keeps the square edge, so row layout, centers, and the detail head ratio stay unchanged.
- Every icon asset owner crops its viewBox to the visible content bounds, strokes and round caps included: the semantic logo table in `ui-primitives`, the gradient subject templates and brand normalizers in `icon-library` (regenerated through `build-icons.mjs`, manifest SHA-256 re-recorded), the reuse-source skill/package icons, and the two package icons outside the library (genui, proactive-agent). Bounds come from a canvas alpha scan of each rendered asset; kinds whose contain scale exceeds 2 use analytical exact bounds so the residual edge gap stays under half a pixel. Brand geometry and colors are untouched — the crop removes empty viewBox margin only. The library ownership and resolution order stay with [the icon library and brand needle note](../feature/2026-12-10-skill-icon-library-brand-needle.md) and [the per-skill gradient priority note](../feature/2026-12-10-per-skill-icon-gradient-priority.md); this note adds the geometry rule on top of them.
- The office document trio (excel / word / pptx) is cropped to the same document content box (x 1.60913–26.3909, full height): contain-fitting a square viewBox into the baseline box would letterbox the document and move the user-approved anchor, so the trio carries the tight content viewBox and its rendered size at the baseline box stays 35.40×40 at edge 40. Frozen viewBox expectations in `icon-library.spec.ts` and `semantic-file-icon.client.spec.tsx` hold the crop invariant for future asset edits.

## Alternatives considered

**Per-kind box sizes tuned by eye.** Rejected: it re-introduces the mixed geometry the ruling removes and needs a new constant per asset; one baseline box plus contain covers every aspect ratio.

**Detect padding at runtime and compensate.** Rejected: the renderer cannot know an arbitrary SVG's content bounds without rasterizing it; the asset owner knows its geometry, so the crop belongs in the asset and its generator.

**Crop the office documents too, to a square edge.** Rejected: the user explicitly approved the current file-icon width and height; changing them moves the anchor every other icon is measured against.

**Normalize only the eleven builtin rows' assets.** Rejected: the baseline box applies to every skill-center row, so padded assets in other groups would render relatively smaller than before; the crop therefore lands at each asset owner (whole semantic table, whole library), not per visible row.

## Consequences

Every rendered skill-center row satisfies w ≤ W, h ≤ H, and (w = W or h = H) against the measured file-document baseline, in both themes; the before table recorded eight of eleven builtin rows violating the touch condition. The bot scope selector keeps its square ground and reads the cropped semantic table, so its logos gain edge contact without a layout change. Local workspace/user skill-root icon placements are deliberately not hot-placed by this change; they refresh with the regular release batch, while committed package and monorepo `.agents/skills` copies are placed. No version bump or publish: the fix arrives with the next release/mirror batch.

## Verification

The isolated :3091 carrier (plus profile, worktree build) measured each row's visible glyph by canvas alpha scan before and after: `tests/skill-icon-size-3091-verify.mjs` writes the row tables, the asset content-bounds table, and the console-error sweep to the local evidence archive. Focused specs cover the baseline box contract, the frozen tight viewBoxes, and the manifest/placement integrity; `build-icons.mjs --check` and `verify-package-meta` gate the regenerated assets. Carrier methodology: the server module table resolves feature dynamic client rows and bundled skill files from the profile install (only immediately rows come from the boot tree), so the isolated acceptance overlays publish-equivalent artifacts — the six icon.svg copies plus the skill-center built client bundle and assets, all covered by the packages' files whitelists — into the isolated profile install only; the live profile, store, and deployment are never written.
