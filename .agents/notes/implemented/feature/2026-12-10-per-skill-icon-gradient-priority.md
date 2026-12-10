# Agent Note: Per-skill icon and gradient priority

Status: implemented

English | [中文](2026-12-10-per-skill-icon-gradient-priority.zh.md)

## Problem

The package-artwork priority ([skill row package artwork priority](2026-12-10-skill-row-package-artwork-priority.md)) gave every skill in a package the same package icon: officecli's four-color square dressed excel, word, and pptx alike, and knowledge-base's schoolbag dressed memory. The user ruled on 2026-12-10 that each skill should wear its own mark, and that filled colorful rounded gradient marks are preferred over restrained line-art. Separately, the shared `semanticFileKind` needle table routes git-workflow skills such as `dataops-push` and `dsh-repo-release-pr` to a code or markdown file badge, because their routing description mentions code or prose before any git token, so they lose the gradient git logo.

## Decision

The list route reads the skill's own `icon.svg` beside its instruction file through `readSkillIcon`: `skills/<name>/icon.svg` inside a plugin package, the package-root `icon.svg` for a root-level plugin skill such as knowledge-base, or the file beside a user or project SKILL.md. It serves it as a `data:image/svg+xml;base64` URL bounded by the same 256 KiB cap the boot resolver uses; a missing, non-regular, or oversized file yields undefined. The skill-level icon takes priority over the package-level icon, which remains the fallback for bundled skills. Scanned user and project skills now resolve their own icon; package artwork still belongs to bundled rows only, so a project skill never inherits the viewing repository's package icon. `SkillEntry.icon` carries whichever answers. `SkillFileIcon` renders the served icon as an `img` over the semantic mark, and the detail head now passes it too, reversing the earlier detail-head exception.

The skill center keeps its own `SKILL_KIND_OVERRIDES` needle table ahead of the shared resolver, mapping the git-workflow names `dataops-push`, `release-pr`, `stacked-pr`, `pre-push`, and `pull-request` to the gradient git kind. The shared primitives table the bot scope selector reads is unchanged.

Dedicated gradient icons ship for excel (green sheet), word (blue W), pptx (orange P), memory (brain), and data-insight-analysis (gradient chart); the pdf skill is user-level, so its red icon sits beside `~/.dsh/skills/pdf/SKILL.md` as a local asset. The officecli four-square and knowledge-base schoolbag package icons are kept for the package row and the kb skill respectively, and the DolphinScheduler dolphin is unchanged. The data-insight package icon, declared but missing, is restored as the same gradient chart.

## Consequences

Each skill wears its own mark, and a plugin shipping several skills no longer shares one icon. The per-skill read is one stat and read beside the instruction file, bounded by 256 KiB, and falls back silently to the package icon or the semantic mark. The override is plus-owned, so base consumers keep the shared resolver. The aesthetic ruling — filled colorful rounded gradient over restrained line-art, and skill-level icon over package-level — is recorded for future icon drawing. Each icon-bearing plugin package whitelists its `icon.svg` in `files` so the published tarball carries it.

## Alternatives considered

A separate client `skillIcon` prop alongside `artwork` was rejected: the host collapses skill-over-package into one `icon` field, so the client chain stays artwork-over-semantic with a single prop. Editing the shared base needle table was rejected: the bot scope selector and other base consumers read it, so the git-workflow override belongs to the skill center alone.
