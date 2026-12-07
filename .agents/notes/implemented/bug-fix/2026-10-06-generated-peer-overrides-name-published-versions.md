# Agent Note: A generated peer override names only versions the registry published

Status: implemented

English | [中文](2026-10-06-generated-peer-overrides-name-published-versions.zh.md)

## Problem

`resolvePeerOverrides` pins a package the runtime family publishes to the runtime version, because the official packages are released together. One is not. `@deepseek-ai/dsh-invariants` stayed at `0.2.0-rc.2` while the family moved to `0.2.1-alpha.1`, so the generated override named a version no registry serves.

The manifest still generated and the install still succeeded, because npm invokes an override only when something requests that package. `@sparkelf/dsh-plugin-supervisor` declares it as a peer, so a profile that did not install peers never asked for it and never reached the bad override. Enabling peer installation in the workspace profile made the request real, and the image build then failed with `ERR_PNPM_NO_MATCHING_VERSION`.

## Decision

The override pass asks the registry which versions exist and falls back to the newest one the plugin's own range admits. A package that did publish the runtime version still takes it, so the release-together assumption holds wherever it is true and stops being a hard requirement.

The pass exports `isPublishedVersion` so a spec asserts the property for every override it produces, rather than pinning today's known exception. That assertion catches this at generation time instead of at image build time.

## Alternatives considered

**Pin today's known exception.** Rejected: hard-coding the lagging `@deepseek-ai/dsh-invariants` version would fix only the one observed lag; the exported `isPublishedVersion` lets a spec assert the published-version property for every override the pass produces.

**Keep the release-together assumption as a hard requirement.** Rejected: a package that lags the family made the generated override name a version no registry serves, and the install failed only once a profile actually requested the package. The assumption holds wherever it is true and stops being a requirement.

## Consequences

The override pass queries the registry on every generation and falls back to the newest version the plugin's own range admits. A profile that installs peers reaches only overrides the registry serves, and a lagging package is caught by the spec assertion at generation time instead of at image build time with `ERR_PNPM_NO_MATCHING_VERSION`.
