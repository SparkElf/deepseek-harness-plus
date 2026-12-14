---
kind: upgrade-guide
description: "@sparkelf/dsh-better-sidebar HTML preview sandbox becomes an opaque inlined blob and drops allow-same-origin, so a previewed page can no longer reach the GUI's session APIs."
---

# better-sidebar HTML preview sandbox is now an opaque blob

English | [中文](guide.zh.md)

## Change

Before this release, `@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.1` granted `allow-same-origin` to the sandboxed HTML preview iframe and to the `/sidebar/html` route's `Content-Security-Policy: sandbox` directive. A sandboxed preview therefore ran in the GUI's own origin: it carried the session cookie and could call session-scoped APIs. Relative assets were fetched by the opaque frame and rejected by the host fence (upstream [#1317](https://github.com/omdsh-dev/DSH-better-sidebar/issues/1317)).

The next release (`0.33.0-sparkelf.2`) frames every sandboxed preview — browser and desktop shell — as a self-contained `blob:` document. The trusted top frame fetches the document and its local assets same-origin and inlines them as `data:` URLs. The iframe sandbox is `allow-scripts allow-popups allow-downloads allow-modals` (no `allow-same-origin`, no `allow-top-navigation`), and the route CSP drops `allow-same-origin`. A previewed page can no longer read the GUI origin or its session APIs; relative css/js/img render through the inlined blob. The unsandboxed "do not enable" choice in browser mode also uses a blob that inherits the GUI origin (full privilege); the unsandboxed desktop shell keeps a route-src frame. The first-open sandbox prompt, the default rendered preview, and the preview/edit source toggle are unchanged. Profiles that mount the plugin are affected; the change ships with the plugin version, not a profile key.

## Migration

1. Update the mounted plugin to `@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.2` (the edition bundle pin and the release manifest/plugin pins move together).
2. No `cordis.yml`, settings, or persisted-data change is required. The `htmlViewerNoSandbox` / `htmlViewerDefaultUnsafe` settings keep their meaning.
3. If a previewed HTML page intentionally called the GUI's session APIs while sandboxed, that access is removed by design; serve such trusted tooling outside the sandbox preview instead.
4. Open an `.html` file in the sidebar, choose "enable sandbox", and confirm the page renders with its relative styles and scripts and that the preview iframe `src` is a `blob:` URL whose `sandbox` attribute contains no `allow-same-origin`.
