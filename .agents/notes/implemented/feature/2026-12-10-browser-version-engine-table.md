# Agent Note: Browser-version engine table and login-page prompt

Status: implemented

English | [中文](2026-12-10-browser-version-engine-table.zh.md)

## Problem

The browser-version floor recognized only Chromium user agents (Chrome 150), and only the workspace banner and the DataOps browser-bridge page consumed it. Firefox and Safari users, and every visitor of the DataOps login page — the first surface an old browser reaches — got no upgrade guidance; a blank or broken workspace was the first symptom. One Chromium number also cannot express "current engine" across vendors whose version numbers advance at different cadences.

## Decision

One engine table floors each recognized engine at its Chrome-150-period release: chromium 150 (Chrome 150 stable, 2026-06-30), gecko 152 (Firefox 152.0, 2026-06-16), webkit 26 (Apple year naming since 2025-09). `detectBrowserVersion(ua)` parses Edg → Chrome/Chromium/HeadlessChrome → Firefox/GeckoView → Version+Safari and returns null for unrecognized engines, so they are never blocked. The DataOps frontend table (`frontend/src/modules/account/browserVersion.ts`, SparkElf/dataops) is authoritative; this plugin keeps a same-value copy in `src/client/browser-version.ts` with cross-linked module comments because the two repos share no package, and a threshold change must land in both repos in the same batch.

The DataOps login page and bridge page present the table as a dismissible warning whose download action opens a three-choice dialog: ego lite (official rolling installer, the Chromium default), Firefox (official download page, the Gecko/WebKit default and the compatibility fallback for machines that cannot install ego lite — older Windows, ARM, restricted permissions), and the intranet offline Chrome package (the measured `Browser-Latest-Windows-x64.zip` is Chrome 159, not ego lite; same-origin nginx download, always visible, the only reachable choice on a pure intranet machine). The choice is manual; no install-failure or network detection runs. This plugin's banner shares the same facts and keeps its own bridge-installer action, rendered only for Chromium. GeckoView's independent weekly version (162.0.20261204170453 at 2026-12-04, engine = Firefox 162) is above the gecko floor, so the Android shell never prompts; legacy devices follow the chrome60 downgrade bundle in `docs/design/mobile-p0-webview.md` §3.3, which uses feature detection rather than UA sniffing.

## Alternatives considered

A shared npm package for the table would give one physical source, but publishing a package for two constants couples the DataOps frontend release train to the plugin's and adds a dependency for one table; a same-batch copy with cross-linked comments keeps both repos independent. A hard block below the floor was rejected: the prompt is advice, dismissible, and unknown engines stay unblocked so embedded WebViews and exotic UAs never false-positive. Feature detection instead of UA parsing matches the mobile bundle's owner rule, but the prompt's job is naming the user's browser and its upgrade channel, which only the UA provides.

## Consequences

Two physical copies of the table exist and must change in the same batch in both repos; the cross-linked comments and this note name the authoritative side. Firefox/Safari below their floors now see guidance where they previously saw nothing, and the login page adds one dialog mount that renders nothing for current browsers. The banner keeps its geometry and overlay seat; only the action row and body copy vary by engine. The plugin's `chromiumMajor` export is removed with its only consumer updated; `MIN_BROWSER_MAJOR` remains as the chromium table entry.

## Testing

`tests/browser-version.test.ts` covers the UA matrix against the pure `src/client/browser-version.ts` module: Chrome 149/150, Edge token preference, Chromium/HeadlessChrome, ego lite's measured plain Chrome/158 UA, Firefox 151/152/133, GeckoView 162, Safari 25/26/17.4, and empty/unknown/Version-less WebViews returning null. The DataOps frontend mirrors the matrix in `tests/unit/browser-version.test.ts`, covers the download-choice mapping and picker defaults, and its login dialog is verified on the live portal with ego-browser under CDP user-agent overrides.
