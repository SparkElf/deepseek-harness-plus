---
kind: architecture
status: implemented
date: 2026-12-06
---
# apply accepts the redirect alias spelling of profile dependency requirements

`ensureProfile` materializes redirected official packages as `npm:@sparkelf/<pkg>@<version>` while the edition requirement table in the plus manifest carries the plain version. Both spellings install the same patched distribution, so `writeProfileRequirements` accepts the alias form via `isRedirectAlias` instead of throwing. Mirrors built from an edition-faithful profile therefore apply cleanly.
