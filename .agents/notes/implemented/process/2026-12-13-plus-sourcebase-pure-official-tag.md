# Agent Note: The Plus sourceBase is the pure official release tag, not the re-fork commit

Status: implemented

English | [中文](2026-12-13-plus-sourcebase-pure-official-tag.zh.md)

## Problem

The rc.1 workspace image build failed at `apply-plus.sh --phase source`: the residual patch that adds the plus-only `code-runtime` package reported `already exists in working directory`. The image source tarball was cut at `dshPlus.sourceBase.revision`, which the rc.1 re-fork had set to the re-fork source-base commit tagged `plus272-source-base`. That commit's tree already carries the plus-only packages at their rc.1-aligned versions, so applying the residual patches (which add those packages as new files) on top of it double-applies them. `requireSourceBase` in `dsh-plus apply` enforces that the checkout HEAD equals the distribution's `sourceBase.revision`, so the source tarball and the declared base must be the same revision.

## Decision

`dshPlus.sourceBase.revision` and `downstream/upstream.lock.json` name the pure official release tag `dsh-v0.3.0-rc.1`, whose tree carries no plus-only packages. The patchSet applies to that pure official checkout: functional patches modify official packages, and residual patches add the plus-only packages as new files. The residual patches capture the baked plus delta at its original `0.3.0-alpha.1` package versions; the source build then aligns those plus-only package versions to the release. This version difference between a residual patch's added `package.json` and the re-fork tree is by design, not a fork divergence, so a content-equality skip would misclassify it. All 197 source patches pass `git apply --check` against the pure official tag with zero fuzz; the `anysearch-inject-agents` patch is an npm-target third-party patch applied to the installed package, not a source patch.

## Alternatives considered

Keeping the re-fork commit as the sourceBase and skipping residual patches whose files already exist was rejected: `requireSourceBase` ties the checkout to the declared base, and a content-equality skip cannot distinguish the designed alpha.1-to-rc.1 version alignment from a real divergence. Retiring the residual patches was rejected because pure-official consumers still need them to receive the plus-only packages. Changing `apply` to skip already-existing files was rejected because it masks a genuine double-application conflict.

## Consequences

The sourceBase is the official release tag the patchSet is generated against, never a fork commit that already contains the patch delta. A re-fork that aligns the official layer to a new release must point the sourceBase at that release's pure official tag, and the residual patches keep their original captured versions while the build aligns them. The workspace image source tarball is cut at the pure official tag, so the residual plus-only packages land cleanly and the build aligns their versions to the release.