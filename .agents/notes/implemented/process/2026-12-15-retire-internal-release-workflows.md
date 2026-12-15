# Agent Note: Retire the internal-release workflows and their helper script

Status: implemented

English | [中文](2026-12-15-retire-internal-release-workflows.zh.md)

## Problem

`.github/workflows/dsh-internal-release.yml` is a manual workflow written for a separate internal build service. Its two helper jobs call `./.github/workflows/cua-helper-package-macos.yml` and `./.github/workflows/cua-helper-package-windows.yml`, and neither file exists in this repository, so any dispatch would fail before the build runs. The workflow's `wait-arm` job polls `.github/workflows/dsh-linux-arm-runtime.yml`, which in turn runs `scripts/internal-linux-arm-runtime.py`; those two files have no other callers, documentation, tests, or skill references. GitHub Actions shows zero runs for both workflows over their entire history. The repository keeps 17 manual and pull-request workflows, and these three files are a leftover self-referential chain with a broken entry point.

## Decision

Delete `.github/workflows/dsh-internal-release.yml`, `.github/workflows/dsh-linux-arm-runtime.yml`, and `scripts/internal-linux-arm-runtime.py`. The internal-release chain has no working entry point, no recorded runs, and no references outside its own three files, so no documentation or test needs a replacement. The other manual release and packaging workflows stay unchanged.

## Alternatives considered

**Restore the missing CUA helper workflows so the internal release works again.** Rejected: no owner or recorded dispatch exists for this chain in this repository, and restoring two cross-platform signing workflows would add maintenance surface for a process nothing uses.

**Keep the files as a dormant manual entry.** Rejected: a dispatch fails on the missing reusable workflows, so the entry misleads operators; a clean tree is cheaper than preserving a broken chain.

## Consequences

The deletion removes two manual workflow files from the repository and drops the untested internal-release entry point. No pull-request checks change, and the two checks required by the master ruleset still come from `ci.yml`.
