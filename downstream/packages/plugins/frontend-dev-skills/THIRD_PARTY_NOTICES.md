# Third-Party Notices

`@sparkelf/dsh-frontend-dev` bundles content from three upstream repositories, all
licensed under the Apache License, Version 2.0 (full text in [LICENSE](LICENSE)).
The carrier code (`src/`, `tests/`, build configs, README, Chinese i18n) is
Copyright 2026 SparkElf contributors, also Apache-2.0.

## 1. modern-web-guidance — GoogleChrome/modern-web-guidance

- Upstream: https://github.com/googlechrome/modern-web-guidance
- Version/commit: v1.0.3, `9eb7c28` ("Release v1.0.3")
- License: Apache-2.0 (upstream `LICENSE`)
- Copied verbatim: `skills/modern-web-guidance/SKILL.md` workflow text and the
  entire `guides/` corpus (214 Markdown guides, 17 categories).
- Packaging additions (not upstream): the `summary` frontmatter line, the
  "Offline fallback: bundled guides" section, the attribution footer, and
  `i18n/zh.json`.
- The `npx modern-web-guidance` CLI is fetched from npm at run time by the skill's
  workflow; it is not bundled in this package.

## 2. extract-design-md — google-labs-code/stitch-skills

- Upstream: https://github.com/google-labs-code/stitch-skills
  (`plugins/stitch-design/skills/extract-design-md`)
- Commit: `7a82e1b` ("Merge pull request #139 from google-labs-code/v2")
- License: Apache-2.0 (upstream `LICENSE`)
- Copied verbatim: `scripts/extract-live-url.mjs`, `references/{react-tailwind,
  vue,svelte,angular,plain-css}.md`, `examples/DESIGN.md`.
- Adapted SKILL.md (upstream text otherwise verbatim): renamed
  `stitch::extract-design-md` → `extract-design-md` (DSH kebab-case skill names);
  removed the upstream `allowed-tools` frontmatter (Stitch MCP tools are not part
  of DSH); reworded references to the unbundled `design-md` / `extract-static-html`
  sibling skills; replaced Phase 4 "Integration" (Stitch API handoff via
  `manage-design-system`) with "Delivery" because no Stitch integration ships
  here; added the `summary` line, the "Script and dependency disclosure" section,
  and the attribution footer.
- `tests/extract-live-url.test.mjs` (package level) is the upstream
  `tests/extract-live-url.test.mjs` node:test suite converted to the repo's vitest
  runner; cases and assertions are upstream's.
- `puppeteer` is a run-time dependency of the live-URL script only, installed by
  the skill in a temporary directory; it is not a dependency of this package.

## 3. design-md-spec — google-labs-code/design.md

- Upstream: https://github.com/google-labs-code/design.md
- Commit: `db977b3` ("feat(spec): support and document grouped tokens across token
  categories (#179)")
- License: Apache-2.0 (upstream `LICENSE`)
- The upstream repository is a format specification and CLI, not a skill.
  `skills/design-md-spec/SKILL.md` is authored for this package: it condenses the
  upstream spec's token schema, section order, component/external-reference rules,
  and consumer behavior, plus the upstream README's CLI reference, with pointers
  to the bundled verbatim copies.
- Copied verbatim: `docs/spec.md` → `references/spec.md` (generated upstream,
  version `alpha`; do not edit locally — re-sync from upstream), and
  `examples/atmospheric-glass/{DESIGN.md,design_tokens.json,tailwind.config.js,
  README.md}` → `references/examples/atmospheric-glass/`.
- The `@google/design.md` CLI is fetched from npm at run time by the skill's
  workflow; it is not bundled in this package.