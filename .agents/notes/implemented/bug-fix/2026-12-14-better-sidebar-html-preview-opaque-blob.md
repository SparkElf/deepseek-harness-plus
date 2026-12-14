# Agent Note: better-sidebar HTML preview is an opaque inlined blob, not a same-origin route frame

Status: implemented

English | [中文](2026-12-14-better-sidebar-html-preview-opaque-blob.zh.md)

## Problem

`@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.1` made the sandboxed HTML preview render by granting `allow-same-origin` to both the preview iframe and the `/sidebar/html` route's `Content-Security-Policy: sandbox` directive. `allow-scripts` plus `allow-same-origin` runs the previewed document in the GUI origin, so a previewed page can call session-scoped APIs — the same class of hole as upstream [#1217](https://github.com/omdsh-dev/DSH-better-sidebar/issues/1217). The upstream vanilla preview instead keeps the frame opaque, which makes the host fence reject the frame's relative subresource requests (css/js/img answer 403, the page renders unstyled and scriptless): upstream [#1317](https://github.com/omdsh-dev/DSH-better-sidebar/issues/1317), open and labelled P2.

## Decision

`HtmlPreviewFrame` inlines whenever the preview is sandboxed OR the page is a normal web origin (`const inline = sandboxed || !isDesktopShell(baseUrl)`). The trusted top frame fetches the document and its local assets same-origin — which passes the fence — and frames an inlined `blob:`. The sandboxed iframe carries `HTML_IFRAME_SANDBOX = 'allow-scripts allow-popups allow-downloads allow-modals'` (opaque, no `allow-same-origin`, no `allow-top-navigation`); the route CSP drops `allow-same-origin` so a top-level load or popup stays opaque. The single `HTML_IFRAME_SANDBOX` constant replaces the sparkelf.1 pair `HTML_IFRAME_SANDBOX`/`HTML_BLOB_SANDBOX`, which had diverged only by `allow-same-origin`.

The unsandboxed web escape hatch also inlines: a blob created by the GUI inherits the GUI origin, so an unsandboxed web preview keeps full privilege without `allow-same-origin` on the route. The unsandboxed desktop shell keeps a route-src frame (`dsh-app:` accepts it). A failed document fetch falls back to route-src. The first-open sandbox prompt, default rendered preview, and preview/edit source toggle are unchanged.

Upstream has not adopted this fix: `dsh-better-sidebar@0.35.1` (published 2026-12-13) still gates inlining on the desktop shell (`const inline = sandboxed && isDesktopShell(baseUrl)`) and still documents "no `allow-same-origin` is ever added", leaving [#1317](https://github.com/omdsh-dev/DSH-better-sidebar/issues/1317) open. The fork carries the fix ahead of upstream; the issue's suggested one-line `inline = sandboxed` is extended here to `sandboxed || !isDesktopShell` so removing `allow-same-origin` from the route CSP does not break the unsandboxed web path (the CSP `sandbox` directive forces an opaque origin even without the iframe attribute).

## Alternatives considered

**Keep `allow-same-origin` (sparkelf.1).** Rejected: it renders relative assets but runs every previewed page in the GUI origin with session-API access; the isolation loss is the [#1217](https://github.com/omdsh-dev/DSH-better-sidebar/issues/1217) class.

**Literal `inline = sandboxed` (the issue's suggestion) with the route CSP unchanged.** Rejected: removing `allow-same-origin` from the route CSP while leaving the unsandboxed web preview on route-src forces that frame opaque (the CSP `sandbox` directive applies regardless of the iframe attribute), breaking the full-privilege escape hatch. Inlining the unsandboxed web preview into a GUI-origin blob preserves it.

## Consequences

The previewed document no longer runs in the GUI origin: removing `allow-same-origin` from both the iframe and the route CSP closes the session-API access hole (the #1217 class) while inlining the trusted fetch keeps relative assets rendering (fixing the #1317 unstyled/scriptless 403). The cost is that the fork carries this fix ahead of upstream — `dsh-better-sidebar@0.35.1` still gates inlining on the desktop shell — so a future upstream sync must reconcile the `sandboxed || !isDesktopShell` inlining rule and the single `HTML_IFRAME_SANDBOX` constant rather than reverting to the upstream pair; the unsandboxed web escape hatch now depends on GUI-origin blob inheritance, and a failed document fetch falls back to route-src.

## Verification

`tests/html-preview-frame.spec.tsx` pins web-sandboxed opaque blob, web-unsandboxed blob with no sandbox attribute, desktop-unsandboxed route-src, and fetch-failure fallback; `tests/sandbox-views.spec.tsx` pins the exact sandbox tokens (no `allow-same-origin`/`allow-top-navigation`) on the editor preview and the changes-tab render; `tests/file-stream-route.spec.ts` pins the route CSP without `allow-same-origin`. The upgrade guide `docs/upgrade-guide/v0.3.0-rc.1/better-sidebar-html-preview-opaque-blob/` states the security-model change for profile consumers.
