# Skill icon library

English | [中文](README.zh.md)

The skill center's own icon library: the canonical source for every brand logo and
original gradient skill icon, with per-asset provenance and license records. It ships
with `@sparkelf/dsh-client-ui-skill-center` (the `icon-library/**` `files` entry) so a
consumer can read the assets and verify their provenance without the repository.

## Three tiers

1. **Official file icons** — the document/code badges from `ui-primitives`
   `FileTypeIcon` (excel, word, pdf, ppt, markdown, html, typescript, javascript, code).
   Not stored here; the shared resolver draws them.
2. **Brand logos** (`brands/`) — the product a skill integrates or operates. Collected
   from first-party connector SVGs, simple-icons (CC0), LobeHub lobe-icons (MIT), the
   shared gradient artwork, and the ego lite vendor mark. The client renders these as
   the brand-needle fallback (`src/client/skill-brand.ts`) before any description needle,
   so a connector skill is never mistaken for a document badge.
3. **Original gradients** (`gradients/`) — our drawing language: a filled, rounded,
   multi-stop gradient graphic body on a transparent ground, no outer tile or background
   block, each skill wearing its semantic hue. Related skills share a subject and differ
   by palette. Icons already merged on master are reused verbatim, not redrawn.

Every asset's viewBox equals its visible content bounds (strokes and round caps included),
so the skill center's contain-fit into the file-document baseline box touches at least one
baseline edge instead of reading as a shrunk file icon. The office document trio
(excel/word/pptx) is cropped to the same document content box: at the baseline box its
rendered size stays the user-approved width and height. Brand crops remove empty viewBox
margin only; geometry and colors stay as recorded. The frozen viewBox expectations in `tests/icon-library.spec.ts` hold the rule.

## Resolution order

A skill row resolves its icon as: the served skill/package artwork (`icon.svg` beside the
instruction file, then the owning package icon) → a brand-needle logo → the git-workflow
override → the shared semantic mark. The per-skill `icon.svg` files placed from this library
are the served artwork; the brand needles and semantic marks are the fallbacks.

## Files

- `manifest.json` — every asset's `source`, `url`, `license`, `brand`, `skills` mapping,
  `sha256`, and `bytes`, plus the trademark policy and source descriptions.
- `brands/*.svg`, `gradients/*.svg` — the committed assets (the manifest hashes match them).
- `subjects.mjs` — the gradient subject templates, hue families, and the skill→subject plan.
- `build-icons.mjs` — regenerates the assets and manifest from the recorded sources, and
  with `--sync` copies them to the consuming skill directories and `src/client/assets/brands/`.
  `--check` verifies the committed files still match without writing.

## Trademark policy

Brand logos are trademarks of their owners. They are used **nominatively** (nominative fair
use) solely to identify the product a skill integrates or operates; no endorsement is
implied. The recorded license covers the SVG drawing/source (CC0, MIT, or the first-party
repository license); trademark rights remain with the brand owner. Monochrome brand marks
(GitHub, WeChat, ego lite) are recolored to a theme-neutral or official brand color so they
stay visible in both light and dark themes; each such adaptation is recorded in the manifest.

## Placement

The library lives in the skill-center package (package-owned, shipped with the package), not
in an archived plugins repository or an external third-party repository. LobeHub-harvested
assets enter this library with their MIT provenance recorded. Per-skill `icon.svg` copies are
placed beside each skill's instruction file: package skills ship via their `files` whitelist;
monorepo `.agents/skills` copies reach the workspace through `scripts/sync-harness-skills.sh`;
dataops-repository and user-level skills are placed locally (their own repositories own those
commits).
