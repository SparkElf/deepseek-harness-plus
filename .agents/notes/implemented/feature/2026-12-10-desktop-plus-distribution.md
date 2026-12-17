# Agent Note: Desktop Plus branding and self-hosted update deployment

Status: implemented

English | [中文](2026-12-10-desktop-plus-distribution.zh.md)

## Problem

The official Desktop shell signs with DeepSeek's EV hardware token, publishes to `https://download.deepseek.com` through Tencent COS, and carries official product identity end to end. Plus cannot reuse any of that: the signing assets and download origin are official production infrastructure, and the brand guidelines forbid shipping the official whale artwork or full trademark as a Plus product. A Plus distribution therefore needs its own identity, its own update origin, and its own publication path, while the shell's packaging, updater, and installer machinery stays worth reusing.

## Decision

Plus distribution is an additive layer over the official shell, selected entirely by packaging configuration.

`DSH_DESKTOP_BRAND=plus` loads `apps/desktop/branding/plus/brand.json`, a validated preset naming the product (`DSH Plus`), artifact prefix (`dsh-plus`), protocol display name, microphone usage text, original icon/tray/installer artwork, the welcome wordmark, and per-locale installer string overrides. `DSH_DESKTOP_BRAND=wanxiang` loads `apps/desktop/branding/wanxiang/brand.json` for the 万相 team brand (product name `万相`, artifact prefix `wanxiang`, blue cube artwork derived from the DataOps logo mark). `scripts/desktop-brand.mjs` resolves a shipped preset and fails loud on unknown presets, missing assets, or override keys the official locales do not carry. The builder config, macOS artifact lanes, packaged-runtime smoke, CI retention, and build-version discovery all derive product-owned names from the preset; the packaged manifest records `dshDesktopBrand`, and `brandDesktopLocale` replaces the official product name across the runtime dictionaries. Without the setting every surface keeps official behavior.

`DSH_DESKTOP_AUTO_UPDATE_ENV=plus` adds a third update deployment beside test and production: `DOWNLOAD_PLUS_ORIGIN` is a required HTTPS origin, official `deepseek.com` hosts are rejected, only the stable channel publishes, and `resolveDesktopUploadConfig` refuses the COS upload, naming `scripts/stage-plus-feed.ts` instead. The staging script verifies the completion record, metadata version, artifact sizes, and base64 SHA-512 digests, requires blockmaps, rewrites the payload URL to the self-hosted origin, stages a fixed-name latest installer, and refuses to replace published bytes. Operators serve the staged tree as static files; no feed server code ships. The mandatory-update policy for plus builds is optional: `DSH_DESKTOP_MANDATORY_UPDATE_PLUS_ORIGIN` selects a self-hosted anonymous policy service, and its absence omits `dshMandatoryUpdatePolicy` from the manifest, which the runtime reads as disabled.

Unsigned builds stay the dev channel: no signing credentials, no feed, `-unsigned` artifact suffix, and the Plus CI template embeds the `develop` channel marker. The signed CI job is a template gated on a self-hosted runner label and operator secrets; certificates remain operator purchases through the existing signing environment seams.

## Alternatives considered

Replacing official identity in place is smaller per file but destroys shell reuse: every official packaging test asserts official names, and a future base sync would fight the fork on every brand string. The preset keeps official defaults byte-identical and confines Plus identity to one directory plus name-derivation seams.

Rewriting `production.fixedOrigin` to an environment variable reuses the production deployment but silently changes what `production` means for every existing consumer and test, and leaves the official COS/EdgeOne publication chain attached to a self-hosted origin it cannot upload to. A separate deployment keeps the official chain intact and fails closed where it does not apply.

A feed server implementation (dynamic latest-resolution, staging percentages, auth) duplicates what static hosting plus electron-updater's generic provider already do. The staging script owns only verification and layout; hosting, TLS, and cache policy stay operator-owned.

## Consequences

Plus releases gain a self-hosted, immutable, checksum-verified stable feed and a complete Plus identity without touching official test/production behavior. The official-origin guard lives in the plus deployment and plus policy branch only; test and production keep their official semantics for upstream compatibility.

The Windows signing seam remains SafeNet-token-only: an OV `.pfx` through electron-builder's `CSC_LINK` path is not supported and needs a follow-up signer. The bundled runtime still installs the official `@deepseek-ai/dsh` package set from npm at the bound version; Plus profile integration is separate work. The native C++ restart-banner title, uninstall report filenames, the `Software\DeepSeekHarness\Command` registry key, the `dsh://` scheme, and the development launcher keep official values. Account Sign in stays disabled.

These changes live in `apps/desktop` and `apps/desktop-publisher` as fork commits. The `dshPlus.patchSet` mechanism covers web-profile source patches only, so a base re-fork must carry these directories' diffs explicitly; the upgrade guide and [Plus distribution guide](../../../../apps/desktop/plus-distribution/README.md) name the operator surface.

## Testing

Focused specs cover the plus deployment resolution and guards (`apps/desktop-publisher/tests/desktop-auto-update-plus.spec.ts`), brand resolution and branded builder output (`apps/desktop/tests/desktop-brand.spec.ts`), plus policy selection and disablement (`apps/desktop/tests/desktop-policy-environment.spec.ts`), runtime dictionary branding (`apps/desktop/tests/locale.spec.ts`), and feed staging verification, layout, idempotence, and immutability (`apps/desktop/tests/plus-feed-staging.spec.ts`). The Windows installer build runs through the manual `Package Plus Desktop` workflow; the WSL development host has no Windows packaging toolchain, so installer qualification happens on the Windows runner.
