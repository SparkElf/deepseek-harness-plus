# @sparkelf/dsh-frontend-dev

English | [中文](README.zh.md)

The frontend development skill pack for DeepSeek Harness. One Cordis plugin carries four bundled skills so the guidance corpus, the extraction script, the format spec, and the official plugin artwork rules are versioned together; the skill center lists them under "Built-in" with enable/disable, and built-in skills cannot be published or deleted.

### The four skills

| Skill | Purpose | Bundled resources |
|---|---|---|
| `modern-web-guidance` | Search modern web best practices before any HTML/CSS/client-side JS task: the `npx -y modern-web-guidance@latest search/retrieve` workflow, with a bundled-guides fallback when offline | Upstream SKILL.md + 214 guides (17 categories) + an offline-fallback section (packaging addition) |
| `extract-design-md` | Extract a design system from frontend source (React/Vue/Svelte/Angular/plain CSS) or a live URL into `.stitch/DESIGN.md` | Upstream SKILL.md (renamed, Stitch MCP dependency removed) + `scripts/extract-live-url.mjs` + 5 framework references + example DESIGN.md |
| `design-md-spec` | Author/lint/diff/export DESIGN.md: token schema, section order, `{token}` references, and the `@google/design.md` CLI | Authored SKILL.md + verbatim upstream `docs/spec.md` + the complete `atmospheric-glass` example (DESIGN.md/design_tokens.json/tailwind.config.js/README.md) |
| `dsh-official-plugin-artwork` | Draw/review official DeepSeek Harness plugin icons and optional feature previews (including experimental plugins): official references and palettes, package metadata gates, designer review; defers the drawing rules to the `dsh-doc` skill | Authored SKILL.md + `icon.svg` + Chinese i18n |

### Dependencies and script disclosure

- The plugin itself only uses the Host `skills` service (peers: `@deepseek-ai/cordis`, `@deepseek-ai/dsh-skill`); no browser half, no authentication code, no network requests.
- The `modern-web-guidance` npx workflow needs outbound network to fetch the `modern-web-guidance` CLI; offline it uses the bundled guides without network.
- `extract-design-md`'s **live-URL mode** needs `puppeteer` (local headless Chrome). It is **not** a dependency of this package and is never installed into the user's project: the skill installs it in a temporary directory and removes it afterwards. Source-code mode needs nothing. The script is audited: `http:`/`https:` URLs only, sandbox-first launch (`--no-sandbox` fallback only when the sandboxed launch fails), always closes the browser, normalizes every color to `#rrggbb`; no third-party extraction service, no API key — the only network requests are the page's own, issued by the local browser to the target URL.
- The `design-md-spec` CLI workflow needs outbound network to fetch `@google/design.md`; the spec text and example ship with the package, so documents can be read and written offline.

### Ownership

The plugin owns the four skill registrations (bundled providers, including the absolute `SKILL.path` the skill center detail panel reads) and the bundled resources. Upstream content remains under its authors' copyright (Apache-2.0, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)); every packaging adaptation (offline-fallback section, extract rename and delivery phase, the design-md-spec wrapper, Chinese i18n, tests) is disclosed there. The `dsh-official-plugin-artwork` skill is first-party guidance moved into this carrier from the repository's `.agents/skills`, with no third-party content.
