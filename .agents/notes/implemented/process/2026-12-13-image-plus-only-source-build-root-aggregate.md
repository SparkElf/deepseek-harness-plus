# Agent Note: The image builds plus-only packages from source, so the root aggregate carries their references

Status: implemented

English | [中文](2026-12-13-image-plus-only-source-build-root-aggregate.zh.md)

## Problem

The rc.1 workspace image `build:official` failed after the source install: the Host aggregate check reported `TS6307` (code-runtime-worker-thread source files not listed in `tsconfig.host.json`), `TS2307` (cannot find module `@deepseek-ai/dsh-code-runtime`), and the host bundle reported `Cannot find entry lib/types/{index,startup}.js`. The residual patches add the plus-only packages (code-runtime, e2b, web-search-exa/perplexity, runtime-diagnostics/invariants) as new files, but the pure official root `tsconfig.host.json` carries none of their references and the pure official root `tsdown.config.ts` uses the rc.1 entry glob. The fork root aggregate carries the plus-only references and the `{index,invariant,startup}` entry, which is why the mirror build succeeded.

## Decision

Two residual source patches capture the fork-versus-pure-official delta of the root `tsconfig.host.json` (the plus-only package references) and the root `tsdown.config.ts` (the host entry glob and typert plugin alignment). The image therefore builds the plus-only packages from source, the same caliber as the mirror. The earlier assumption that plus-only packages reach the profile only as registry-prebuilt lib was wrong: the mirror profile's `@deepseek-ai/dsh-code-runtime` is a symlink to the source-built package, so a scope exclusion that skips building plus-only would leave the image profile dangling.

## Alternatives considered

Excluding the plus-only set from the build scope (deriving the set from residual new-file packages) was rejected after verifying the mirror profile links plus-only to source: the image profile would have no lib for those packages. Blindly adding a `startup.ts` to code-runtime was rejected because there is no authoritative source for it; the real defect was the missing aggregate references, not a missing entry file.

## Consequences

The root Host aggregate and tsdown entry are part of the plus delta and must travel with the residual patchSet whenever the official base is re-forked. The mirror profile plus-only packages are source links, so the image builds them from source and the root aggregate must list them. The negative control asserts the plus-only references are added while the official core workspaces remain, so build:official keeps building the official closure.