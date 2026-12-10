# Agent Note: Ship the skill-authoring meta-skill inside the skill center

Status: implemented

English | [中文](2026-12-10-skill-authoring-meta-skill.zh.md)

## Problem

Plus users who install the skill center from npm had no shipped authority for writing skills: the repository's `.agents/skills` corpus reaches a workspace only through the sync script, and the skill center package itself carried no bundled skill. The 2026-12-10 per-skill icon convention (skill-level `icon.svg` over package artwork) and the recurring granularity failures (fragmented references, copied second authorities, description needles misfiring the icon kind) had no teachable owner traveling with the distribution.

## Decision

The skill center package ships `skills/skill-authoring/` as a bundled meta-skill: a concise `SKILL.md` entry plus five orthogonal references (structure, authoring, collaboration, workflow, templates), its own `icon.svg`, and an `i18n/zh.json` card translation. `src/skills.ts` registers one provider per skill through `ctx.skills.registerProvider`, following the officecli and frontend-dev-skills carrier pattern; catalog description and summary are read from the skill's own frontmatter at registration, so the metadata has one source. `get()` serves the body with frontmatter removed, matching the registry's filesystem provider contract. The publish whitelist gains `skills/**`, and `@deepseek-ai/dsh-skill` becomes a peer dependency (`>=0.2.0-rc.2`) for the runtime `BUNDLED_SKILL_RANK` import. The skill is zh-only authority like the memory and word carriers; the skill corpus stays outside the document translation-pairing scope. The workflow reference's publish section teaches the build-freshness rule (no-prepack packages refresh lib/types via `tsc-compat -b` before tsdown, then grep built symbols and check the tarball list); templates counterexample 8 records the stale-build publish incident (alpha.149).

## Alternatives considered

**Repository-only skill.** Keeping the meta-skill in `.agents/skills` serves developers but never reaches npm users, which is the distribution the task requires.

**Dedicated carrier package.** A frontend-dev-skills-style package isolates the carrier, but adds a package, an edition pin, and a publish chain for one skill whose natural UI owner is the skill center itself.

**Hardcoded catalog constants.** Repeating description and summary in `src/skills.ts` with an agreement test is the frontend-dev pattern; reading the frontmatter at registration removes the duplicate authority entirely, which is the principle this skill teaches.

## Consequences

- The package now contributes a model-invocable skill: its catalog description enters the skill directory, and the README Model Experience and KV Cache sections state the cost (one directory line until invoked).
- Standing gates (`verify-skills.mjs`, `verify-md-links`, translation pairing) do not scan package `skills/` directories; the carrier spec and a focused `findViolations` run over the skill's Markdown own that validation, and the workflow reference teaches the gap.
- The skill center's own `src/index.ts` apply gains the provider registration loop; the per-skill icon host changes touch the list route instead, so the two changes merge without overlap.
- The committed `.agents/skills/catalog.json` is stale on master (30 recorded skills against 41 present); this change leaves that baseline drift untouched.

## Verification

`tests/skill-carrier.spec.ts` (5 tests) and `tests/host-routes.spec.ts` (21 tests) pass under the light resource gate. `tsc-compat -b packages/plus/ui-skill-center/tsconfig.json` is clean after `generate-typert`; `tsdown` builds `lib/index.js` and `lib/client.js`, both passing `node --check`. A focused `verify-md-links` `findViolations` run covers all 6 skill Markdown files; the README pair is re-recorded through `verify-translation-pairing --write`.

## Related

- The per-skill icon convention this skill teaches is implemented by the parallel `feat/per-skill-icon-gradient` change to the same package's list route.
- [dsh-skill-discovery-links](../../../skills/dsh-skill-discovery-links/SKILL.md) owns the scan-root and visibility troubleshooting the workflow reference links.
