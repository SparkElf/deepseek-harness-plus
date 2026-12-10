---
name: design-md-spec
summary: 编写/校验/对比/导出设计系统规范文档（视觉 identity 与 design tokens）
description: |
  DESIGN.md 格式规范技能：编写、校验、对比与导出设计系统文档（视觉 identity / design tokens）。
  触发：用户要写或改 DESIGN.md、定义设计系统规范/设计 token（colors/typography/spacing/rounded/motion/components）、
  把品牌视觉 identity 描述成 agent 可执行的文档、校验 DESIGN.md（lint/contrast/broken-ref）、
  对比两版设计系统（diff）、或把 token 导出为 Tailwind/DTCG（export）。
  Use for: authoring or editing a DESIGN.md, describing a visual identity as a design system,
  design-token schema questions, linting/diffing DESIGN.md files, and exporting tokens to
  Tailwind v3/v4 or W3C DTCG. Do NOT trigger for extracting a design system from existing
  source code or a live URL — that is the `extract-design-md` skill.
---

# DESIGN.md Format Specification

DESIGN.md is a self-contained, plain-text representation of a design system: it defines the visual identity of a brand and product so stylistic choices can be followed across design sessions and between different AI agents and tools. This skill is the writing-and-validation wrapper around the upstream format spec; the normative text ships beside it at [references/spec.md](references/spec.md) (version `alpha`).

## Two layers, one document

A DESIGN.md file combines:

1. **Machine-readable YAML design tokens** — the *normative* values. Either YAML front matter delimited by exactly `---` lines at the top of the file, or interleaved fenced ```yaml code blocks inside the relevant `##` section. Both may be mixed (e.g. `name`/`description` in front matter, `colors`/`typography` in section blocks); all blocks merge into one token tree, and each top-level schema key may be defined **at most once across the whole document** — defining it twice is an error.
2. **Human-readable markdown prose** — the design rationale: *why* the values exist and how to apply them. Prose may use descriptive color names ("Midnight Forest Green") that correspond to systematic token names (`primary`).

Tokens give agents exact values; prose tells them how to apply them. Write both — a token dump without rationale, or prose without tokens, is half a design system.

## Workflow

1. **Gather the identity.** From the user's brief, brand book, or an existing DESIGN.md. If the values must come from existing source code or a live site, use the `extract-design-md` skill first and write its output into this format.
2. **Write the document.** Front matter (or interleaved YAML) for tokens, `##` sections in the canonical order below for prose. Start from the bundled example [references/examples/atmospheric-glass/DESIGN.md](references/examples/atmospheric-glass/DESIGN.md) — a complete glassmorphism design system with tokens, prose, and component entries; its `design_tokens.json` and `tailwind.config.js` show the two export shapes.
3. **Lint it.** `npx @google/design.md lint DESIGN.md` — fix every `error`, review every `warning` (contrast, broken refs, section order, missing primary/typography). Repeat until clean or the remaining warnings are deliberate (use `omitted` with a reason for intentionally absent sections).
4. **Compare revisions** when editing an existing system: `npx @google/design.md diff DESIGN.md DESIGN-v2.md` — exit code 1 means regressions (more errors/warnings in the "after" file).
5. **Export when code needs the tokens**: `npx @google/design.md export --format json-tailwind|css-tailwind|dtcg DESIGN.md`.

## Token schema

```yaml
version: <string>          # optional, current: "alpha"
name: <string>
description: <string>      # optional
omitted: <string[] | {section, reason?}[]>  # optional, intentionally absent sections
colors:
  <token-name>: <Color>    # nested groups allowed: colors.light.surface
typography:
  <token-name>: <Typography>
rounded:
  <scale-level>: <Dimension>
spacing:
  <scale-level>: <Dimension | number>
motion:
  <token-name>: <Motion>
components:
  <component-name>:
    <token-name>: <string | token reference>
```

| Type | Format | Example |
|:-----|:-------|:--------|
| Color | any valid CSS color (hex recommended; `rgb()`, `oklch()`, `color-mix()`, named… all accepted, converted to sRGB for WCAG checks) | `"#1A1C1E"`, `"oklch(62% 0.18 250)"` |
| Dimension | number + `px`/`em`/`rem` | `48px`, `-0.02em` |
| Duration | number + `ms` | `100ms`, `250ms` |
| Typography | object: `fontFamily`, `fontSize`, `fontWeight` (number), `lineHeight` (Dimension or unitless multiplier), `letterSpacing`, `fontFeature`, `fontVariation` | see example |
| Motion | object: `duration`, `delay`, `timingFunction` (CSS easing) | `duration: 100ms`, `timingFunction: ease-out` |
| Token reference | `{dot.separated.path}` to a primitive value; inside `components`, composite references like `{typography.label-md}` are also allowed | `{colors.primary}`, `{colors.light.surface}` |

- **Grouped tokens**: `colors`, `typography`, `rounded`, `spacing` accept nested sub-maps (e.g. `light`/`dark` theme groups, `sm`/`lg` breakpoint groups). Groups are organizational, flattened to dot-separated paths, up to 20 levels. A flat key and a grouped key that flatten to the same path (`colors.primary-light` vs `colors.primary.light`) is an **error**.
- **Colors**: at least `primary` must be defined (top level or in a group). Conventional palette order: `primary`, `secondary`, `tertiary`, `neutral`.
- **Recommended names** (non-normative): colors `primary/secondary/tertiary/neutral/surface/on-surface/error`; typography `headline-display/headline-lg/headline-md/body-lg/body-md/body-sm/label-lg/label-md/label-sm`; rounded `none/sm/md/lg/xl/full`; motion `state-change/surface-enter/surface-exit`.
- **`omitted`**: list sections intentionally left out, optionally with a reason (`{section: rounded, reason: "No rounded corners defined in brand book"}`); this suppresses missing-section warnings.

## Section order

Sections use `##` headings and may be omitted, but those present must appear in this order (aliases accepted):

| # | Section | Aliases |
|:--|:--------|:--------|
| 1 | Overview | Brand & Style |
| 2 | Colors | |
| 3 | Typography | |
| 4 | Layout | Layout & Spacing |
| 5 | Elevation & Depth | Elevation |
| 6 | Shapes | |
| 7 | Motion & Micro-interaction | Motion & Micro-interactions, Motion |
| 8 | Voice & Content Strategy | |
| 9 | Components | |
| 10 | Do's and Don'ts | |

An optional `#` title heading is allowed and is not parsed as a section. Duplicate section headings are an error.

## Components and external references

```yaml
components:
  button-primary:
    backgroundColor: "{colors.tertiary}"
    textColor: "{colors.on-tertiary}"
    rounded: "{rounded.sm}"
    padding: 12px
  button-primary-hover:
    backgroundColor: "{colors.tertiary-container}"
```

Valid component properties: `backgroundColor`, `textColor`, `typography`, `rounded`, `padding`, `size`, `height`, `width`. Variants (hover/active/pressed) are separate entries with related key names. Unknown properties are accepted with a warning.

Prose may point at component kits or source with an inline code span whose entire content is `@<path>[#<fragment>]` (e.g. `` `@components/button.html#button-primary` ``). Paths resolve **from the DESIGN.md directory**, never relative to the referring file; a leading `/` or escaping that directory is an error. Markdown fragments match heading slugs, HTML fragments match element ids or `<!-- COMPONENT: name -->` markers; unsupported fragment types fall back to the whole file without being treated as broken.

## Consumer behavior for unknown content

Unknown section headings and unknown token names are preserved/accepted (valid values); grouped sub-maps flatten; flat/grouped collisions, duplicate sections, and duplicate top-level YAML keys are errors. The full table is in [references/spec.md](references/spec.md) § Consumer Behavior.

## CLI: `@google/design.md`

All commands accept a file path or `-` for stdin; output defaults to JSON. Requires network access to the public npm registry on first run.

```bash
npx @google/design.md lint DESIGN.md                 # exit 1 on errors, 0 otherwise
npx @google/design.md diff DESIGN.md DESIGN-v2.md    # exit 1 on regressions
npx @google/design.md export --format json-tailwind DESIGN.md > tailwind.theme.json   # Tailwind v3 theme.extend
npx @google/design.md export --format css-tailwind DESIGN.md > theme.css              # Tailwind v4 @theme block
npx @google/design.md export --format dtcg DESIGN.md > tokens.json                    # W3C Design Tokens Format
npx @google/design.md spec                           # print the spec (add --rules for the lint rule table)
```

- **Windows/PowerShell**: the `design.md` bin name collides with the Markdown file association — use the dot-free alias: `npx -p @google/design.md designmd lint DESIGN.md`.
- **`ENOVERSIONS`**: npm is not querying the public registry (custom `registry=`/corporate mirror/`@google:registry`). Check `npm config get registry`; it should be `https://registry.npmjs.org/` for a normal install.
- Lint rules (11): `broken-ref` (error), `missing-primary`, `contrast-ratio` (WCAG AA 4.5:1), `orphaned-tokens`, `missing-typography`, `section-order`, `unknown-key`, `token-like-ignored` (warnings), `token-summary`, `missing-sections`, `omitted-rules` (infos).
- The linter is also a library: `import { lint } from '@google/design.md/linter'`.

## Bundled references

- [references/spec.md](references/spec.md) — the complete upstream format specification (version `alpha`). It is generated upstream; do not edit it locally, re-sync from the upstream repo when the format changes.
- [references/examples/atmospheric-glass/DESIGN.md](references/examples/atmospheric-glass/DESIGN.md) — full worked example (tokens + prose + components), with `design_tokens.json` (DTCG) and `tailwind.config.js` (v3) exports beside it.

The format is `alpha`: expect upstream changes to the spec, token schema, and CLI.

---

Authored for DeepSeek Harness as a wrapper around [google-labs-code/design.md](https://github.com/google-labs-code/design.md) (commit `db977b3`), Apache-2.0. `references/spec.md` and `references/examples/atmospheric-glass/` are verbatim upstream copies; this SKILL.md condenses the upstream spec and README CLI reference with attribution. The upstream repo is a format specification and CLI, not a skill — this document is the skill packaging.
