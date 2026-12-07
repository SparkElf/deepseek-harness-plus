# Agent Note: apply accepts the redirect alias spelling of profile dependency requirements

Status: implemented

English | [中文](2026-12-06-apply-redirect-alias-requirement.zh.md)

## Problem

`ensureProfile` materializes redirected official packages as `npm:@sparkelf/<pkg>@<version>`, while the edition requirement table in the plus manifest carries the plain version. `writeProfileRequirements` threw on the alias spelling, so a mirror built from an edition-faithful profile failed to apply.

## Decision

`writeProfileRequirements` accepts the alias form through `isRedirectAlias`: both spellings install the same patched distribution, so the requirement check admits either. Mirrors built from an edition-faithful profile apply cleanly.

## Alternatives considered

**Keep rejecting the alias spelling.** The previous behavior threw on the `npm:@sparkelf/<pkg>@<version>` form. Rejected: the alias and the plain version name the same patched distribution, so the rejection blocked edition-faithful mirrors without protecting the install.

## Consequences

The requirement check is spelling-aware: while the edition table carries plain versions, a future tightening of `writeProfileRequirements` must keep admitting the redirect alias.
