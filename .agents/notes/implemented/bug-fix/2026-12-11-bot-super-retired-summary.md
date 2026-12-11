# Agent Note: Built-in super assistant summary reseeds retired seed values, not only empty

Status: implemented

English | [中文](2026-12-11-bot-super-retired-summary.zh.md)

## Problem

The team workspace (3000 embedded DSH) showed the built-in super assistant card with the retired blurb `通用主助手` while the personal surface (3080) showed the current one, on identical package versions (bot-agent 0.2.9-alpha.152). The stored team record carried the current memory-first persona but `summary='通用主助手'`: the record was seeded on 2026-12-04 with the original `retrievalSummary`, and the deployment jumped straight to alpha.144+ without booting the intermediate releases. The storage transform folds a retired `retrievalSummary` into an empty `summary`, and #485 changed the legacy upgrade's summary condition from "equals the retired blurb" to "equals empty", so both update paths skipped the non-empty retired value: `upgradeLegacyBuiltin` because the persona was already current, and the empty-summary seeding because the folded value was non-empty. The blurb stayed stuck permanently.

## Decision

`isUnsetBuiltinSummary(summary)` in `builtin.ts` classifies the built-in blurb as unset when it is empty or verbatim one of the two retired seed values (`通用主助手`, then `最懂用户的私人助理`). `ensureBuiltin` and `upgradeLegacyBuiltin` seed `BUILTIN_SUMMARY` over an unset blurb; any other text is a user choice and stays verbatim. The check applies only to the built-in `bot-super` record through `ensureBuiltin`; the resident bot and custom bots are untouched. The replacement is unconditional (no sunset): a verbatim retired seed value is indistinguishable from an unset seed, and gating it on the persona-upgrade sunset would leave version-skipping deployments stuck after 2026-12-31.

## Alternatives considered

- **One-shot storage edit on the affected deployment.** Rejected: a runtime data mutation outside the source chain fixes one container and leaves every other version-skipping deployment (boxes, fresh restores from old volumes) stuck; the gap is in the boot migration, so the fix belongs there.
- **Normalize any summary shorter than the current blurb, or fuzzy-match retired text.** Rejected: it would overwrite user-configured summaries; exact equality with the two retired constants is the only boundary that cannot touch a user choice.
- **Gate the replacement on `LEGACY_UPGRADE_SUNSET_MS`.** Rejected: the sunset exists for the persona rewrite of untouched original seeds; the retired-blurb normalization must keep working for deployments that upgrade after the sunset.

## Consequences

A version-skipping deployment's built-in card shows the current blurb on the first boot of the fixed release; configured summaries are preserved byte-for-byte. A user who deliberately typed a retired value verbatim as their custom summary loses it on the next boot — the approved semantics treat that exact text as unset. The existing boot test asserted the stuck behavior (`summary` stays `通用主助手`); it now asserts the reseed, and the routing exclusion test proposes against the current blurb instead of the retired one.

## Testing

Focused `self-profile.spec.ts`: the legacy-seed boot test now expects `BUILTIN_SUMMARY`; a new real-composition describe seeds a current-persona record with each summary class and boots the harness — original retired value reseeds, intermediate retired value reseeds, custom summary stays verbatim, current blurb stays with the record intact, empty fills; unit cases cover `isUnsetBuiltinSummary` and `upgradeLegacyBuiltin`'s retired-value path. `routing.spec.ts` exclusion case proposes a task covering the current blurb.

## Related

- [Bot summary blurb](../feature/2026-12-05-bot-summary-blurb.md) — #485 introduced the fold migration and the empty-only condition this fix corrects.