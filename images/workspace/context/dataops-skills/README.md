# dataops-skills (translation directory)

English | [中文](README.zh.md)

This directory is copied with the image to `/opt/dataops-skills` and read by the profile's `translationRoot`. The skill center reads only three fields from `<skill>/i18n/zh.json`: `title`, `description`, `summary`; skill bodies come from the resources installed plugins provide beside `SKILL.md`, not from here.

- A skill directory with only `i18n/zh.json` is normal; do not hand-copy another `SKILL.md` just to "look complete".
- The merged canonical skills: `browser`, `knowledge-base`, `memory`; their bodies live in `dsh-plugins-plus/packages/dataops-managed/skills/browser/` and `dsh-plugins-plus/packages/knowledge-base/{SKILL.md,references/,skills/memory/}`.
- `dataops-collect/` still keeps a full `SKILL.md` because other changes protect it; do not delete before migration.
- When adding translations, add only `<skill>/i18n/zh.json` and update `total`/`done` in `i18n/.progress.json` together.
