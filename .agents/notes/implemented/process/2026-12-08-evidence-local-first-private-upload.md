# Agent Note: Local-first acceptance evidence and private-only screenshot upload

Status: implemented

English | [中文](2026-12-08-evidence-local-first-private-upload.zh.md)

## Problem

Acceptance screenshots defaulted to pushing onto GitHub asset branches, and master carried internal-screen images: personal session titles and workspace names, internal repository and business commit names, and internal review/diagnostic boards. After the repository turned private the user ordered the leak stopped, so internal screens must neither remain in master nor be uploadable to a public repository.

## Decision

1. Master keeps only official icons/artwork, upstream guide screenshots with placeholder data, public-fork component renders and synthetic test fixtures (62 images). The 22 internal-screen images (ui-design-review comparisons, better-sidebar session and multi-repository screenshots, genui demo-thumb/achievements/template-center/image-zoom/issue-159 captures) are removed; their bytes are archived under `/root/.dsh/backups/evidence-archive-20261208/master-tree/` with sha256 proof, and Markdown references point at that archive path.
2. [shot.mjs](../../../../scripts/deploy/verify-kit/shot.mjs) adds `EVIDENCE_ROOT` (default `/root/.dsh/evidence/`) and `archiveShots`; [run-ego.mjs](../../../../scripts/deploy/verify-kit/run-ego.mjs) `--collect` archives locally by default. `uploadShots` and [dsh-upload-screenshot](../../../../scripts/deploy/dsh-upload-screenshot) require explicit `publicOk:true` / `--public-ok` AND a private repository, failing closed when visibility cannot be proven.
3. [verify-evidence-upload-policy.ts](../../../../scripts/verify-evidence-upload-policy.ts) and the root AGENTS hard rule pin those guards; the spec proves each guard's removal is rejected.

## Alternatives considered

- **Rely on repository privacy alone and keep the images.** Rejected: visibility is a setting that can flip back to public; the user ordered internal screens out of master and uploads gated regardless of current visibility.
- **Delete the public-fork marketing artwork and component renders too.** Rejected: they carry no internal or personal data, and removing them breaks fork README/site surfaces without reducing the leak surface.

## Consequences

- Default acceptance runs leave evidence on the host; GitHub asset-branch upload becomes an explicit, private-only opt-in, so a public repository can never receive internal screens through the kit or the shared uploader.
- Markdown that referenced a purged capture now points at a host-local archive path that exists only on this machine; other readers get the prose without the internal image.