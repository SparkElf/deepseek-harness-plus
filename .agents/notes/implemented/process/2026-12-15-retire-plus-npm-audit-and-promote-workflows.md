# Agent Note: Retire the Plus npm audit and dist-tag workflows

Status: implemented

English | [中文](2026-12-15-retire-plus-npm-audit-and-promote-workflows.zh.md)

## Problem

Plus publication now runs through `scripts/release/publish-plus.mjs`, and `release-publish-plus.yml` was deleted in the build-and-release simplification. Two manual workflows still depend on that deleted workflow: `audit-plus-npm-publication.yml` downloads the `plus-npm-tarballs` artifact from a `Release publish (Plus)` run and compares each package with the public registry, and `promote-plus-npm.yml` requires a successful `Release publish (Plus)` run on the matching tag before moving npm dist-tags. With the producer gone, neither workflow has a run or artifact it can accept, so both are unusable. No documentation, test, or script references either file.

## Decision

Delete `.github/workflows/audit-plus-npm-publication.yml` and `.github/workflows/promote-plus-npm.yml`. Update `.github/AGENTS.md` to name the remaining manual dispatch workflows (`docs-pages.yml`, `release-publish.yml`, `release-vendor-publish.yml`) and to record that Plus publication runs through `scripts/release/publish-plus.mjs`. Checking published package contents and moving npm dist-tags remain possible with direct npm commands when needed.

## Alternatives considered

**Keep the two workflows and point them at the new publish flow.** Rejected: `publish-plus.mjs` publishes from the local release run and does not upload a `plus-npm-tarballs` artifact or create a `Release publish (Plus)` Actions run, so the workflows' run-name and artifact checks cannot be satisfied; a new local verification tool has no current requester.

**Leave the files as dormant manual entries.** Rejected: every dispatch fails at the run-name or artifact check, which misleads operators; the repository removes retired manual entries rather than keeping broken ones.

## Consequences

The workflow directory loses two manual workflows that could not run after the Plus publish path changed. Pull-request checks are unchanged. Operators who need a public-content comparison or a dist-tag move use npm commands directly until a dedicated local tool is requested.
