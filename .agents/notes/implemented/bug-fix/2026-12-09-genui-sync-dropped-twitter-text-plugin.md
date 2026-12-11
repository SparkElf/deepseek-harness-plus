# Agent Note: Fork sync must take upstream build config wholesale — dropped twitterTextPlugin stranded punycode

Status: implemented

English | [中文](2026-12-09-genui-sync-dropped-twitter-text-plugin.zh.md)

## Problem

The v0.18.0 sync of `@sparkelf/dsh-genui` (published 0.18.0-sparkelf.1) replaced `src`, `tests`, and `scripts` from upstream but kept the fork's 0.17 `tsdown.config.ts`. Upstream v0.18.0 added `twitterTextPlugin` to that config: it pins twitter-text's IDNA `require('punycode')` to the package's own npm dependency (punycode@1.4.1), empties the core-js 2 polyfill imports, and wires the same resolution into the standalone and lib halves. Without the plugin, tsdown treats `punycode` as Node's deprecated builtin and leaves it external in `lib/client.js`. The host module table (`PLATFORM_MODULES` in `packages/client/modules`) has no punycode row, so the factory require throws at boot: the browser console reports `@sparkelf/dsh-genui: import failed: client-modules: require("punycode") missed the module table` and `web boot: warning: 1 entry did not activate`. The bundle itself serves HTTP 200 and passes `node --check`, and the boot manifest carries the row — the failure is purely the missing module-table row, so every `dsh-ui` fence fell back to a raw code block on plus-173/alpha.226 while the plugin looked correctly installed and mounted.

## Decision

0.18.0-sparkelf.2 restores upstream's `tsdown.config.ts` verbatim (scope rename only): `twitterTextPlugin`, `TWITTER_TEXT_PACKAGES`, the client/standalone plugin wiring, and the lib-half `deps`/`plugins`. A fork-private build gate `scripts/check-client-externals.mjs`, wired into `build` and `check` so `prepack`/publish runs it, extracts the factory's require specifiers from `lib/client.js` and fails the build on anything outside the six platform rows. Sync rule going forward: root functional files (`tsdown.config.ts` included) are taken from upstream wholesale and fork deltas re-applied on top, never carried by keeping the old file.

## Alternatives considered

- **Add a punycode row to the host module table.** Loses: it changes the host platform contract for one plugin's build defect, and every other host (upstream DSH, isolated targets) would still break.
- **Alias punycode to a private browser polyfill in the fork config.** Loses: it re-creates a fork delta upstream already owns; restoring upstream's plugin keeps the fork config verbatim and future syncs clean.
- **Drop the twitter-text feature.** Loses: x-post counting is upstream v0.18.0 product behavior; removing it forks the product surface.

## Consequences

The client bundle inlines punycode v1.4.1 with the rest of twitter-text, matching upstream's published 0.18.0 tarball; the lib half bundles twitter-text polyfill-free for the dsh-go native projection. The externals gate reds any future build that strands a non-table require. The plus runtime pin moves to 0.18.0-sparkelf.2 in the same PR; deployment promotion stays a separate lead-owned batch.

## Testing

Pre-fix evidence on :3080 (ego-browser, verify-kit): the boot warning names `require("punycode") missed the module table`; the served bundle answers HTTP 200, passes `node --check`, and its factory requires are exactly the six platform rows plus `punycode` — isolating the failure to the module-table row. Post-fix: isolated npm install, `tsc` + `tsdown` + `check-client-externals` green; the rebuilt bundle's factory requires are exactly the platform rows and carry the inlined `punycode v1.4.1` banner; the gate rejects the old sparkelf.1 bundle naming punycode (negative case). Focused vitest: 11 files / 243 tests green (dom-fence ×7, social-post, input-lag, choices, partial-render). `verify-pack --prebuilt` green (4.22 MB tarball / 346 files); published 0.18.0-sparkelf.2 with `--tag alpha`. Post-promotion fence render and choices/input/gantt interaction re-verification runs on :3080 after the lead's batch.

## Related

- [Inline-safe client wire layers must inline, not strand as external requires](2026-12-08-client-inline-safe-external-strand.md) — the same failure class (an external require missing from the module table) on the base repo's client bundles.