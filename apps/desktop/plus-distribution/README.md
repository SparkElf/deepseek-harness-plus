---
description: "Build, brand, sign, and publish the DSH Plus Desktop installer with a self-hosted stable update feed, keeping unsigned builds an explicit dev channel."
---

# DSH Plus Desktop Distribution

English | [中文](README.zh.md)

## Summary

DSH Plus Desktop repackages the official Electron shell under the Plus brand with a self-hosted stable update feed. Unsigned builds are the dev channel and carry no feed. Signing certificates are operator purchases; this path never reuses official signing assets, the official COS upload, or the official download origin.

## Table of Contents

- [Branding](#branding)
- [Build the dev installer](#dev-installer)
- [Signing and notarization](#signing)
- [Self-hosted stable update feed](#feed)
- [Mandatory update policy](#policy)
- [Known limitations](#limitations)

<a id="branding"></a>

## Branding

`DSH_DESKTOP_BRAND=plus` selects `branding/plus/brand.json`: product name `DSH Plus`, artifact prefix `dsh-plus`, protocol display name, original app/tray/installer artwork, installer copy overrides for all eight installer languages, the welcome wordmark, and the macOS microphone usage text. `DSH_DESKTOP_BRAND=wanxiang` selects `branding/wanxiang/brand.json` for the 万相 team brand: product name `万相`, artifact prefix `wanxiang`, the same protocol and installer surfaces, and blue cube artwork derived from the DataOps `logo-mark.svg`. The packaged manifest records `dshDesktopBrand`, and the shell replaces the official product name across every runtime dictionary. Raster assets are committed outputs of `pnpm run render:plus-brand` and `pnpm run render:wanxiang-brand`; the Plus wordmark paths were drawn from the repository-bundled Montserrat Medium (SIL OFL), and the Wanxiang wordmark paths were outlined from Noto Sans CJK SC Bold (SIL OFL). The application identifier stays an explicit `DSH_DESKTOP_APP_ID` setting; Plus templates use `com.sparkelf.dsh-plus`. Follow [BRAND_GUIDELINES.md](../../../BRAND_GUIDELINES.md): the DSH abbreviation is permitted, official whale artwork and the full trademark are not. The `dsh://` scheme, the `Software\DeepSeekHarness\Command` registry key, the development launcher, and the native C++ restart-banner title keep their official values. Account Sign in stays disabled because the official account service is not connected.

<a id="dev-installer"></a>

## Build the dev installer

Unsigned Windows builds need no signing credentials and no download origin. From the repository root after `pnpm install` and `pnpm run build`:

```sh
DSH_DESKTOP_BRAND=plus DSH_DESKTOP_APP_ID=com.sparkelf.dsh-plus \
DSH_DESKTOP_AUTO_UPDATE_ENV=plus DSH_DESKTOP_UPDATE_CHANNEL=develop \
pnpm --dir apps/desktop run package:win:x64:unsigned
```

The artifact lands in `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/` with the `-unsigned` suffix and the `develop` channel marker; `publish` is null, so the installed dev build checks no feed. The manual workflow [Package Plus Desktop](../../../.github/workflows/plus-desktop-package.yml) runs the same build on `windows-latest` and retains the installer as an artifact. Unsigned installers trigger SmartScreen and Gatekeeper warnings; distribute them only as explicitly labeled dev builds.

<a id="signing"></a>

## Signing and notarization

Windows release signing uses the existing SafeNet-compatible token seam: `DSH_DESKTOP_WINDOWS_CER_FILE` (public leaf certificate), `DSH_DESKTOP_WINDOWS_SIGNTOOL`, `DSH_DESKTOP_WINDOWS_KEY_CONTAINER`, and `DSH_DESKTOP_WINDOWS_TOKEN_PIN` in `.env.windows` or the machine preset's `secrets/windows-signing.env`. Purchase an EV token or a SafeNet-compatible cloud HSM certificate; an OV `.pfx` through electron-builder's `CSC_LINK` path is not supported. macOS requires an Apple Developer Program membership (USD 99/year) and a Developer ID Application certificate: set `DSH_DESKTOP_MACOS_SIGNING_IDENTITY` (without the `Developer ID Application:` prefix), `DSH_DESKTOP_MACOS_TEAM_ID`, `CSC_LINK` (the `.p12` export), `CSC_KEY_PASSWORD`, and exactly one notarization strategy (App Store Connect API key, app-specific password, or keychain profile). The signed CI job in the Plus workflow is a template: it requires the self-hosted runner label `plus-win-sign` and the `PLUS_WINDOWS_SIGNING_ENV` secret holding the signing file lines. Never present an unsigned or ad-hoc-signed build as a release.

<a id="feed"></a>

## Self-hosted stable update feed

Select the plus deployment with `DSH_DESKTOP_AUTO_UPDATE_ENV=plus` and `DOWNLOAD_PLUS_ORIGIN=https://<your-host>`; official `deepseek.com` hosts are rejected, and only the `stable` channel publishes. Package a signed stable build, then stage it:

```sh
pnpm --dir apps/desktop run stage:plus-feed win-x64 --output /srv/dsh-plus-feed
```

The script verifies the completion record, the update metadata version, and each artifact's size and base64 SHA-512, requires the blockmap used for differential downloads, and writes `dsh-desk/feeds/<target>/stable.yml` (or `stable-mac.yml`) with the payload URL rewritten to `<origin>/dsh-desk/bin/<target>/stable/<file>`, the binaries and blockmaps beside it, a fixed-name `desktop/dsh-plus-latest-<os>-<arch>` installer for website links, and `plus-feed-manifest.json`. Re-staging identical bytes is idempotent; replacing published bytes fails. Serve the output directory at the origin root over HTTPS; the packaged updater reads `<origin>/dsh-desk/feeds/<target>/stable.yml`. Minimal nginx shape:

```nginx
server {
  listen 443 ssl;
  server_name desktop-updates.example.com;
  root /srv/dsh-plus-feed;
  location ~ \.yml$ { default_type application/yaml; }
  location / { default_type application/octet-stream; }
}
```

Caddy serves the same tree with `file_server` and a `Content-Type: application/yaml` header for `*.yml`. Keep published objects immutable and rotate the origin certificate before expiry; installed clients keep the origin embedded at packaging time.

<a id="policy"></a>

## Mandatory update policy

`DSH_DESKTOP_MANDATORY_UPDATE_PLUS_ORIGIN` optionally points the mandatory-update policy at a self-hosted HTTPS service with anonymous requests. Absent or empty disables the policy: the packaged manifest omits `dshMandatoryUpdatePolicy`. Official DeepSeek origins are rejected, and `allowedAuthOrigins` is not accepted for plus builds. Shared polling and fallback-page options stay in `DSH_DESKTOP_MANDATORY_UPDATE_CONFIG`.

<a id="limitations"></a>

## Known limitations

The bundled runtime installs the official `@deepseek-ai/dsh` package set from npm at the bound version; the Plus profile is not integrated, so the shell ships the official runtime with Plus branding and channels. Linux is not a release target. macOS packaging requires a macOS host with the signing credentials above. The native C++ restart-banner title and uninstall report filenames keep official text. The official retain/publish/EdgeOne chain is COS-specific and is not used by the plus deployment.
