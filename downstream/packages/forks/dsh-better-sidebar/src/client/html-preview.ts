/**
 * Shared vocabulary of the sidebar's HTML preview surfaces (the editor's
 * html viewer and the changes tab's op render preview): the sandbox tokens
 * the preview iframe loads with.
 */

/**
 * The sandbox tokens of a sandboxed HTML preview iframe. The preview document
 * is a self-contained `blob:` assembled by the trusted top frame, which fetches
 * the document and its local assets and inlines them (see HtmlPreviewFrame /
 * html-preview-inline.ts). The frame therefore issues no cookie-authenticated
 * route request and runs in an OPAQUE origin: `allow-same-origin` is withheld so
 * a previewed page cannot reach the GUI's session-scoped APIs, and
 * `allow-top-navigation` is withheld so it cannot hijack the GUI. The editor
 * viewer can drop the sandbox per feature in the side card settings (warned);
 * the changes tab's op render preview always stays sandboxed.
 */
export const HTML_IFRAME_SANDBOX = 'allow-scripts allow-popups allow-downloads allow-modals'
