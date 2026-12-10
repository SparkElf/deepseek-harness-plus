---
kind: upgrade-guide
description: "Desktop packaging gains the Plus brand preset and the plus update deployment; Plus distributors configure a self-hosted feed instead of syncing official installers."
---

# Desktop Plus branding and self-hosted update deployment

English | [中文](guide.zh.md)

## Change

Desktop packaging previously shipped only official identity (`DeepSeek Harness`, `deepseek-harness-*` artifacts) and two update deployments: `test` (operator origin plus release ID) and `production` (fixed `https://download.deepseek.com`, COS upload). Plus distributors synced official installers into GitHub Releases. This release adds `DSH_DESKTOP_BRAND=plus` (product name `DSH Plus`, `dsh-plus-*` artifacts, Plus artwork and installer copy) and `DSH_DESKTOP_AUTO_UPDATE_ENV=plus`: a required self-hosted `DOWNLOAD_PLUS_ORIGIN`, stable channel only, official `deepseek.com` origins rejected, no COS upload. Publication moves to `stage-plus-feed`, which stages verified files for static hosting. Unsigned builds remain the dev channel with no feed. Existing test/production behavior is unchanged.

## Migration

1. For a Plus release, set `DSH_DESKTOP_BRAND=plus`, `DSH_DESKTOP_APP_ID=com.sparkelf.dsh-plus`, `DSH_DESKTOP_AUTO_UPDATE_ENV=plus`, and `DOWNLOAD_PLUS_ORIGIN=https://<your-host>` in `apps/desktop/.env.windows` or `.env.macos`; optionally set `DSH_DESKTOP_MANDATORY_UPDATE_PLUS_ORIGIN` (absent disables the policy).
2. Package a signed stable build, then run `pnpm --dir apps/desktop run stage:plus-feed <target> --output <feed-dir>` and serve `<feed-dir>` at the origin root over HTTPS.
3. Confirm: `<origin>/dsh-desk/feeds/<target>/stable.yml` is reachable, its `files[0].url` resolves, and the staged manifest's SHA-512 values match the served binaries. See [Plus distribution](../../../../apps/desktop/plus-distribution/README.md).
